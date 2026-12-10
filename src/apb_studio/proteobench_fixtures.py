"""Manage ProteoBench and Zenodo fixtures.

``download NAME`` refreshes the remote submission catalog, downloads the datasets one
hand-curated corpus file in ``corpuses/`` lists, or ``all`` of them, with every reference
FASTA, and rebuilds the fixture manifest ``downloads.csv`` from what is on disk. It reads
corpus files and never writes one. ``clean`` deletes fixture-store contents. ``view`` serves
the fixture-store browser. The store root is Studio's configured ``test_data_root``.
"""

import csv
import io
import json
import math
import shutil
import subprocess
import sys
import tempfile
import zipfile
from collections.abc import Callable
from contextlib import chdir
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from typing import Annotated, Any, TypedDict

import pandas as pd
import pyarrow.parquet as pq
import requests
from bs4 import BeautifulSoup
from cyclopts import App, Parameter
from loguru import logger
from pydantic import BaseModel, ConfigDict, field_validator

from apb_studio import fixture_index, zenodo_fixtures
from apb_studio.corpus.config import ALL, corpus_dir, corpus_files
from apb_studio.corpus.tables import load_corpus
from apb_studio.disk import atomic_write_text
from apb_studio.fetch import DOWNLOAD_ATTEMPTS, REQUEST_TIMEOUT, fetch_file
from apb_studio.fixture_store import (
    DOWNLOAD_COLUMNS,
    DOWNLOADED,
    INDEX_NAME,
    TABLE_NAMES,
    Store,
    dataset_key,
)
from apb_studio.fixture_viewer.server import run as serve_store
from apb_studio.proteobench_config import packaged_config
from apb_studio.settings import load_settings
from apb_studio.table_storage import TableStorage, stored_table, tables_for

# The modules, their results repositories, their settings URLs and the reference FASTAs are
# ProteoBench's facts and live in config/proteobench.toml; see proteobench_config.py.
CONFIG = packaged_config()
# The published Zenodo records live in config/zenodo.toml; see zenodo_fixtures.py.
ZENODO = zenodo_fixtures.packaged_config()

_DELIMITER_NAMES = {"\t": "tab", ",": "comma", ";": "semicolon"}


class _SubmissionMetadata(BaseModel):
    """Validated subset of one ProteoBench submission metadata document."""

    model_config = ConfigDict(extra="ignore")

    intermediate_hash: str | None = None
    software_name: str | None = None
    software_version: str | None = None
    nr_feature: int | float | None = None
    nr_prec: int | float | None = None
    is_temporary: bool | None = None
    old_new: str | None = None

    @field_validator(
        "intermediate_hash", "software_name", "software_version", "old_new", mode="before"
    )
    @classmethod
    def nan_is_missing(cls, value: object) -> object:
        """Read a pandas-style ``NaN`` in a text field as no value.

        ProteoBench writes some submission documents with ``NaN`` where a string belongs,
        which is not JSON but is what pydantic's parser hands us as a float, and others
        with the string ``"nan"``, the same missing value after ``str()``.
        """
        if isinstance(value, float) and math.isnan(value):
            return None
        if value == "nan":
            return None
        return value


class _CatalogRow(TypedDict):
    """One concrete row written to the submission catalog."""

    module: str
    repo_name: str
    intermediate_hash: str
    software_name: str | None
    software_version: str | None
    nr_feature: int | float | None
    is_temporary: bool | None
    old_new: str | None


app = App(name="fixture", help=__doc__, help_on_error=True)


def _store(root: Path | None) -> Store:
    """Return the store at ``root``, or at Studio's configured test-data root."""
    return Store(root=(root if root is not None else load_settings().test_data_root).resolve())


def _feature_count(metadata: _SubmissionMetadata) -> int | float | None:
    """Return the current feature count, falling back to the named legacy field."""
    return metadata.nr_feature if metadata.nr_feature is not None else metadata.nr_prec


# --- ProteoBench download primitives -----------------------------------------


def _extract_zip(zip_file: zipfile.ZipFile, output_directory: Path) -> None:
    """Extract an archive after rejecting members outside the destination."""
    destination = output_directory.resolve()
    for member in zip_file.infolist():
        target = (destination / member.filename).resolve()
        if target != destination and destination not in target.parents:
            raise RuntimeError(f"Unsafe ZIP member outside destination: {member.filename}")
    zip_file.extractall(destination)


def get_merged_json(repo_url: str) -> Path:
    """Download a results-repo ZIP from GitHub and extract it into the cwd.

    Returns the archive's actual extracted root. GitHub can redirect a historical repository
    URL to a renamed repository, so the ZIP root is discovered from its members instead of
    being derived from the request URL.
    """
    response = requests.get(repo_url, timeout=REQUEST_TIMEOUT)
    response.raise_for_status()
    output_directory = Path(repo_url.split("/")[-5])
    with zipfile.ZipFile(io.BytesIO(response.content)) as zip_ref:
        archive_roots = {
            Path(member.filename).parts[0]
            for member in zip_ref.infolist()
            if member.filename and Path(member.filename).parts
        }
        if len(archive_roots) != 1:
            raise RuntimeError(
                f"Expected one root folder in {repo_url}, found {sorted(archive_roots)}"
            )
        _extract_zip(zip_ref, output_directory)
    return output_directory / archive_roots.pop()


def _hrefs_ending_with(soup: BeautifulSoup, suffix: str) -> list[str]:
    """Return string href targets from one directory listing by suffix."""
    hrefs: list[str] = []
    for link in soup.find_all("a"):
        href = link.get("href")
        if isinstance(href, str) and href.endswith(suffix):
            hrefs.append(href)
    return hrefs


def _check_zip(part: Path) -> None:
    """Refuse finished bytes that are not a ZIP archive."""
    if not zipfile.is_zipfile(part):
        part.unlink()
        raise OSError(f"not a ZIP archive: {part.name}")


def fetch_zip(url: str, destination: Path, attempts: int = DOWNLOAD_ATTEMPTS) -> Path:
    """Download one archive, resuming and retrying as :func:`apb_studio.fetch.fetch_file` does.

    The archive moves into place only once it reads as a ZIP.
    """
    return fetch_file(url, destination, _check_zip, attempts)


def get_raw_data(
    df: pd.DataFrame,
    base_url: str | None = None,
    output_directory: Path = Path("extracted_files"),
    on_extracted: Callable[[str], object] | None = None,
) -> dict[str, Path]:
    """Download raw quantification files for the submissions listed in `df`.

    Scrapes the datasets-server directory listing, matches folder names to
    `df["intermediate_hash"]`, downloads each matching folder's ZIP(s), and extracts them to
    `output_directory/<hash>/`. Returns `{intermediate_hash: extract_dir}` for the folders
    found. Folders already present and non-empty are skipped (idempotent re-runs).

    `on_extracted` is called with each submission's hash as it lands, so a long run can
    describe each one on the spot instead of only when the whole run ends.
    """
    found: dict[str, Path] = {}
    hash_list = set(df["intermediate_hash"].tolist())
    base_url = base_url if base_url is not None else CONFIG.datasets_base_url

    response = requests.get(base_url, timeout=REQUEST_TIMEOUT)
    response.raise_for_status()
    soup = BeautifulSoup(response.text, "html.parser")
    folder_links = [href.strip("/") for href in _hrefs_ending_with(soup, "/")]
    matching_folders = [folder for folder in folder_links if folder in hash_list]

    output_directory.mkdir(parents=True, exist_ok=True)
    for folder in matching_folders:
        extract_dir = output_directory / folder
        # The same rule as `get_datasets_to_download`: a vendor table, not merely a
        # non-empty folder. A folder left half-extracted by an interrupted run must be
        # fetched again, and the two gates disagreeing would strand it for good.
        if extract_dir.is_dir() and any(extract_dir.glob("input_file.*")):
            logger.info("already present, skipping: {}", extract_dir)
            found[folder] = extract_dir
            continue

        folder_url = f"{base_url}{folder}/"
        logger.info("processing folder: {}", folder_url)
        folder_response = requests.get(folder_url, timeout=REQUEST_TIMEOUT)
        folder_response.raise_for_status()
        folder_soup = BeautifulSoup(folder_response.text, "html.parser")

        for zip_file in _hrefs_ending_with(folder_soup, ".zip"):
            zip_url = f"{folder_url}{zip_file}"
            zip_path = fetch_zip(zip_url, output_directory / Path(zip_file).name)
            extract_dir.mkdir(parents=True, exist_ok=True)
            with zipfile.ZipFile(zip_path, "r") as zip_ref:
                _extract_zip(zip_ref, extract_dir)
                logger.info("extracted contents to: {}", extract_dir)
            zip_path.unlink()
            found[folder] = extract_dir
        if folder in found and on_extracted is not None:
            on_extracted(folder)

    return found


def _download_module_jsons(repo_url: str, metadata_dir: Path) -> Path:
    """Replace ``metadata/<repo>/`` with the repository's current submission JSONs.

    Only the metadata snapshot is replaced; a failed replacement restores the previous one.
    Returns the folder containing the ``*.json`` files.
    """
    repo_name = repo_url.split("/")[-5]
    metadata_dir = metadata_dir.resolve()
    target = metadata_dir / repo_name

    metadata_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=f".{repo_name}-", dir=metadata_dir) as temporary:
        staging_root = Path(temporary)
        with chdir(staging_root):
            extracted_dir = staging_root / get_merged_json(repo_url=repo_url)
        if not extracted_dir.is_dir():
            raise RuntimeError(f"Expected extracted folder not found: {extracted_dir}")

        previous = staging_root / "previous"
        if target.exists():
            target.replace(previous)
        try:
            extracted_dir.replace(target)
        finally:
            if previous.exists() and not target.exists():
                previous.replace(target)

    if not target.is_dir():
        raise RuntimeError(f"Expected extracted folder not found: {target}")
    return target


# --- commands ------------------------------------------------------------------


def catalog(*, store: Path | None = None) -> None:
    """Refresh the submission catalog for every ProteoBench module.

    Args:
        store: The store root; defaults to Studio's configured test-data root.
    """
    target = _store(store)
    rows: list[_CatalogRow] = []
    for module in CONFIG.modules:
        module_key, repo_url, repo_name = module.name, module.repo_url, module.repo_name
        logger.info("[{}] downloading {}", module_key, repo_url)
        metadata_dir = _download_module_jsons(repo_url, target.metadata_dir)
        json_files = sorted(metadata_dir.glob("*.json"))
        logger.info("[{}] read {} JSON file(s)", module_key, len(json_files))
        for jf in json_files:
            metadata = _SubmissionMetadata.model_validate_json(jf.read_text(encoding="utf-8"))
            rows.append({
                "module": module_key,
                "repo_name": repo_name,
                "intermediate_hash": (
                    metadata.intermediate_hash
                    if metadata.intermediate_hash is not None
                    else jf.stem
                ),
                "software_name": metadata.software_name,
                "software_version": metadata.software_version,
                "nr_feature": _feature_count(metadata),
                "is_temporary": metadata.is_temporary,
                "old_new": metadata.old_new,
            })

    df = pd.DataFrame(rows)
    target.root.mkdir(parents=True, exist_ok=True)
    df.to_csv(target.catalog_csv, index=False)
    logger.info("total rows: {}", len(df))
    logger.info("rows per module:\n{}", df["module"].value_counts().to_string())
    logger.info("written to {}", target.catalog_csv)
    fixture_index.write(target)


def get_datasets_to_download(
    df: pd.DataFrame,
    output_directory: Path,
) -> tuple[pd.DataFrame, dict[str, Path]]:
    """Split catalog rows into those still to fetch and those already on disk.

    A folder holding no ``input_file.*`` is not a download: a run interrupted while
    extracting leaves one behind, and counting it as present would strand it forever.
    """
    hash_list = set(df["intermediate_hash"].tolist())
    present: dict[str, Path] = {}
    if output_directory.exists():
        for folder in output_directory.iterdir():
            if folder.name in hash_list and folder.is_dir() and any(folder.glob("input_file.*")):
                present[folder.name] = folder
    if not present:
        return df, present
    return df[~df["intermediate_hash"].isin(set(present))], present


def _write_downloads(target: Store, catalog_df: pd.DataFrame, requested: pd.DataFrame) -> None:
    """Describe every catalog row while distinguishing unrequested missing fixtures."""
    requested_keys = {
        (row["repo_name"], row["intermediate_hash"]) for row in requested.to_dict(orient="records")
    }
    out_rows: list[dict[str, Any]] = []
    for row in catalog_df.to_dict(orient="records"):
        repo_name = row["repo_name"]
        intermediate_hash = row["intermediate_hash"]
        if not isinstance(repo_name, str) or not isinstance(intermediate_hash, str):
            raise TypeError("repo_name and intermediate_hash values must be strings")
        extract_dir = target.submission_dir(repo_name, intermediate_hash)
        record: dict[str, Any] = {
            "dataset": dataset_key(repo_name, intermediate_hash),
            **{
                key: row[key]
                for key in (
                    "module",
                    "repo_name",
                    "intermediate_hash",
                    "software_name",
                    "software_version",
                )
            },
            "dataset_dir": extract_dir.relative_to(target.root).as_posix(),
        }
        inputs = sorted(extract_dir.glob("input_file.*")) if extract_dir.is_dir() else []
        parameters = sorted(extract_dir.glob("param_*")) if extract_dir.is_dir() else []
        if inputs:
            record |= {
                "input_file_path": inputs[0].relative_to(target.root).as_posix(),
                "vendor_parameter_file_paths": ";".join(
                    path.relative_to(target.root).as_posix() for path in parameters
                ),
                "input_file_size_bytes": inputs[0].stat().st_size,
                "status": DOWNLOADED,
            }
        elif extract_dir.is_dir():
            record |= {
                "input_file_path": "",
                "vendor_parameter_file_paths": "",
                "input_file_size_bytes": None,
                "status": "input_file_missing",
            }
        else:
            record |= {
                "input_file_path": "",
                "vendor_parameter_file_paths": "",
                "input_file_size_bytes": None,
                "status": (
                    "not_on_server"
                    if (repo_name, intermediate_hash) in requested_keys
                    else "not_selected"
                ),
            }
        out_rows.append(record)
    out_rows.extend(zenodo_fixtures.download_rows(target, ZENODO))

    out_df = pd.DataFrame(out_rows, columns=list(DOWNLOAD_COLUMNS))
    atomic_write_text(target.downloads_csv, out_df.to_csv(index=False))
    logger.info("total rows: {}", len(out_df))
    logger.info("status breakdown:\n{}", out_df["status"].value_counts().to_string())
    logger.info("written to {}", target.downloads_csv)


def _download(target: Store, selected: pd.DataFrame, tables: TableStorage) -> None:
    """Fetch the selected catalog rows that are not yet stored."""
    for repo_name, group in selected.groupby("repo_name"):
        if not isinstance(repo_name, str):
            raise TypeError("repo_name values must be strings")
        repo_dir = target.submissions_dir / repo_name
        to_download, present = get_datasets_to_download(group, repo_dir)
        if len(to_download) > 0:
            logger.info(
                "[{}] downloading {} dataset(s) (already present: {})",
                repo_name,
                len(to_download),
                len(present),
            )
            present |= get_raw_data(
                to_download,
                output_directory=repo_dir,
                on_extracted=partial(_store_submission, target, repo_name, tables),
            )
        else:
            logger.info("[{}] all {} dataset(s) already present", repo_name, len(group))
        # A summary already written is left alone; one missing because the run that fetched
        # it predates summaries, or was interrupted, is written now.
        for intermediate_hash in sorted(present):
            if not target.submission_summary(repo_name, intermediate_hash).is_file():
                write_submission_summary(target, repo_name, intermediate_hash)


type GzipOption = Annotated[
    bool,
    Parameter(
        name="--gzip",
        help="Store text vendor tables gzipped (default); parameter files stay plain",
    ),
]


def resources(*, store: Path | None = None) -> None:
    """Download every reference FASTA, write its protein-fasta database, and fetch each SDRF.

    Module definitions are not fixtures: workflows name apb-proteobench's packaged modules.
    Only each module's SDRF is stored, for exports that carry the sample design.

    Args:
        store: The store root; defaults to Studio's configured test-data root.
    """
    target = _store(store)
    target.fasta_dir.mkdir(parents=True, exist_ok=True)
    for url in CONFIG.fasta_urls:
        logger.info("downloading {}", url)
        response = requests.get(url, timeout=REQUEST_TIMEOUT)
        response.raise_for_status()
        with zipfile.ZipFile(io.BytesIO(response.content)) as zip_file:
            _extract_zip(zip_file, target.fasta_dir)
    macos_metadata = target.fasta_dir / "__MACOSX"
    if macos_metadata.exists():
        shutil.rmtree(macos_metadata)
    logger.info("extracted FASTAs to {}", target.fasta_dir)
    _write_protein_databases(target)
    target.sdrf_dir.mkdir(parents=True, exist_ok=True)
    for module in CONFIG.module_names:
        url = CONFIG.sdrf_url(module)
        logger.info("downloading {}", url)
        response = requests.get(url, timeout=REQUEST_TIMEOUT)
        response.raise_for_status()
        (target.sdrf_dir / CONFIG.sdrf_for_module(module)).write_bytes(response.content)
    logger.info("stored SDRFs in {}", target.sdrf_dir)

    _write_resource_summary(target)
    fixture_index.write(target)


def _delimiter(header: str) -> str:
    """Sniff the delimiter of one header line, defaulting to tab."""
    try:
        return csv.Sniffer().sniff(header, delimiters="\t,;").delimiter
    except csv.Error:
        return "\t"


def summarize_table(path: Path) -> dict[str, Any]:
    """Describe one vendor table: format, size, rows, and column names.

    Delimited row counts are line counts after the header, so a quoted field containing a
    newline counts twice; this is a summary, not a parse.
    """
    size = path.stat().st_size
    if path.suffix.lower() == ".parquet":
        parquet = pq.ParquetFile(path)
        names = list(parquet.schema_arrow.names)
        return {
            "format": "parquet",
            "delimiter": "",
            "size_bytes": size,
            "rows": parquet.metadata.num_rows,
            "columns": len(names),
            "column_names": "|".join(names),
        }
    with stored_table(path).open_text() as stream:
        header = stream.readline().rstrip("\r\n")
        rows = sum(1 for _ in stream)
    delimiter = _delimiter(header)
    names = next(csv.reader([header], delimiter=delimiter)) if header else []
    return {
        "format": "delimited",
        "delimiter": _DELIMITER_NAMES.get(delimiter, delimiter),
        "size_bytes": size,
        "rows": rows,
        "columns": len(names),
        "column_names": "|".join(names),
    }


def _store_submission(
    target: Store, repo_name: str, tables: TableStorage, intermediate_hash: str
) -> None:
    """Keep one landed submission's tables as ``tables`` stores them, then describe it."""
    tables.keep_extracted(target.submission_dir(repo_name, intermediate_hash))
    write_submission_summary(target, repo_name, intermediate_hash)


def write_submission_summary(target: Store, repo_name: str, intermediate_hash: str) -> Path | None:
    """Describe one downloaded submission beside its files, returning the path written.

    The viewer asks for this file by name: present means downloaded, absent means not. So
    it is written the moment a submission lands, and nothing has to be aggregated, refreshed
    or recomputed for a page reload to show the truth. ``None`` when the folder holds no
    vendor table.
    """
    folder = target.submission_dir(repo_name, intermediate_hash)
    tables = sorted(folder.glob("input_file.*"))
    if not tables:
        return None
    parameters = sorted(folder.glob("param_*"))
    document: dict[str, Any] = {
        "repo_name": repo_name,
        "intermediate_hash": intermediate_hash,
        "input_file": tables[0].relative_to(target.root).as_posix(),
        # The vendor table's own mtime, set when the archive was extracted, rather than
        # the clock now: a summary rewritten later must not claim a later download.
        "downloaded_at": datetime.fromtimestamp(tables[0].stat().st_mtime, UTC).isoformat(
            timespec="seconds"
        ),
        **summarize_table(tables[0]),
        "parameter_files": [path.relative_to(target.root).as_posix() for path in parameters],
        "parameter_size_bytes": sum(path.stat().st_size for path in parameters)
        if parameters
        else None,
    }
    summary = target.submission_summary(repo_name, intermediate_hash)
    summary.write_text(json.dumps(document, indent=1), encoding="utf-8")
    return summary


def _write_protein_databases(target: Store) -> None:
    """Parse each FASTA once into the Parquet protein database tools read in its place."""
    tool = Path(sys.executable).with_name("protein-fasta")
    for fasta in sorted(target.fasta_dir.glob("*.fasta")):
        subprocess.run([tool, "database", fasta.with_suffix(".parquet"), fasta], check=True)
    logger.info("wrote protein databases to {}", target.fasta_dir)


@app.command
def databases(*, store: Path | None = None) -> None:
    """Rebuild the Parquet protein database beside every FASTA, as after protein_fasta changes.

    Args:
        store: The store root; defaults to Studio's configured test-data root.
    """
    _write_protein_databases(_store(store))


def _write_resource_summary(target: Store) -> None:
    """Say which FASTA and SDRF each module uses, and whether each is there."""
    resource_rows = []
    for module in CONFIG.module_names:
        fasta = target.fasta_dir / CONFIG.fasta_for_module(module)
        sdrf = target.sdrf_dir / CONFIG.sdrf_for_module(module)
        resource_rows.append({
            "module": module,
            "fasta": fasta.relative_to(target.root).as_posix(),
            "fasta_present": fasta.is_file(),
            "sdrf": sdrf.relative_to(target.root).as_posix(),
            "sdrf_present": sdrf.is_file(),
        })
    pd.DataFrame(resource_rows).to_csv(target.resources_csv, index=False)
    logger.info("written to {}", target.resources_csv)


@app.command
def clean(
    *,
    store: Path | None = None,
    tables_only: bool = False,
) -> None:
    """Delete downloaded fixtures and generated metadata from the fixture store.

    By default, delete every file and directory inside the store root. With
    ``--tables-only``, delete only ``catalog.csv``, ``downloads.csv``, ``resources.csv``,
    and ``index.json`` while preserving downloaded submission files, FASTAs, and any other
    store contents.

    Args:
        store: The store root; defaults to Studio's configured test-data root.
        tables_only: Delete only catalog.csv, downloads.csv, resources.csv, and index.json.
    """
    target = _store(store)
    if target.root in {Path(target.root.anchor), Path.home().resolve()}:
        raise ValueError("Refusing to clean the filesystem or home root.")
    if not target.root.is_dir():
        raise SystemExit(f"No store to clean: {target.root}")
    entries = (
        [target.root / name for name in (*TABLE_NAMES, INDEX_NAME)]
        if tables_only
        else sorted(target.root.iterdir())
    )
    removed: list[Path] = []
    for path in entries:
        if path.is_dir():
            shutil.rmtree(path)
        elif path.is_file():
            path.unlink()
        else:
            continue
        removed.append(path)
    logger.info("removed {} path(s)", len(removed))
    for path in removed:
        logger.info("removed {}", path)


def _corpus_keys(target: Store, name: str) -> frozenset[str] | None:
    """Return the dataset keys corpus ``name`` lists, or ``None`` for ``all``."""
    if name == ALL:
        return None
    directory = corpus_dir(target.root)
    files = corpus_files(directory)
    if name not in files:
        raise ValueError(
            f"Unknown corpus {name!r}; available: {', '.join((ALL, *files))}; in {directory}"
        )
    return frozenset(load_corpus(files[name]))


def acquire(name: str, tables: TableStorage, store: Path | None = None) -> None:
    """Download the datasets of corpus ``name``, or ``all``, and rebuild the manifest.

    Already stored datasets are skipped; FASTAs, ``resources.csv``, ``downloads.csv`` and
    ``index.json`` are refreshed every time.

    Raises:
        ValueError: The corpus is unknown, or lists a dataset no catalogued submission or
            configured Zenodo dataset has.
    """
    target = _store(store)
    keys = _corpus_keys(target, name)
    catalog(store=target.root)
    catalog_df = pd.read_csv(target.catalog_csv)
    submission_keys = [
        dataset_key(str(repo_name), str(intermediate_hash))
        for repo_name, intermediate_hash in zip(
            catalog_df["repo_name"], catalog_df["intermediate_hash"], strict=True
        )
    ]
    zenodo = [
        (
            record,
            [
                dataset
                for dataset in record.datasets
                if keys is None or zenodo_fixtures.zenodo_key(record, dataset) in keys
            ],
        )
        for record in ZENODO.records
    ]
    if keys is not None:
        known = set(submission_keys) | {
            zenodo_fixtures.zenodo_key(record, dataset)
            for record in ZENODO.records
            for dataset in record.datasets
        }
        unknown = sorted(keys - known)
        if unknown:
            raise ValueError(f"Corpus {name} lists datasets nothing provides: {unknown}")
    selected = catalog_df if keys is None else catalog_df[[key in keys for key in submission_keys]]
    _download(target, selected, tables)
    for record, datasets in zenodo:
        if datasets:
            zenodo_fixtures.acquire(target, record, tables, datasets)
    resources(store=target.root)
    _write_downloads(target, catalog_df, selected)
    fixture_index.write(target)


@app.command
def download(
    name: Annotated[str, Parameter(help="all, or the name of a corpus file in corpuses/")],
    /,
    *,
    gzip: GzipOption = True,
) -> None:
    """Download one corpus's datasets, or all, and rebuild downloads.csv from the store.

    Reads the corpus file and never writes one. Already stored datasets are skipped.
    """
    try:
        acquire(name, tables_for(gzip))
    except ValueError as error:
        raise SystemExit(str(error)) from None


def _download_help() -> str:
    """List the names ``download`` accepts: ``all`` and every corpus file."""
    directory = corpus_dir(load_settings().test_data_root)
    try:
        files = {name: len(load_corpus(path)) for name, path in corpus_files(directory).items()}
    except (OSError, ValueError) as error:
        return f"Corpus files: {directory}\n\n{error}"
    entries = "\n".join(f"- {name}: {count} datasets" for name, count in files.items())
    return (
        f"NAME, from {directory}:\n\n- {ALL}: every ProteoBench module and Zenodo record\n{entries}"
    )


@app.command
def view(*, store: Path | None = None, host: str = "127.0.0.1", port: int = 8765) -> None:
    """Serve the browser viewer on the store until interrupted.

    Args:
        store: The store root; defaults to Studio's configured test-data root.
        host: The interface to bind.
        port: The port to bind.
    """
    serve_store(_store(store), host=host, port=port)


def _configure_logging(level: str = "INFO") -> None:
    """Reset loguru and install one stderr sink with a plain format."""
    logger.remove()
    logger.add(sys.stderr, format="<level>{level: <7}</level> | {message}", level=level)


def main() -> None:
    """Run the fixture-store command-line application."""
    _configure_logging()
    app["download"].help_epilogue = _download_help()
    app()


if __name__ == "__main__":
    main()
