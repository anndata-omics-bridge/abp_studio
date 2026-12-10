"""Copy the catalog viewer, an apb-catalog bundle and its results into a file server's folder."""

from __future__ import annotations

import json
import shutil
import tarfile
from pathlib import Path, PurePosixPath

MANIFEST_NAME = "manifest.json"
"""The file that makes a folder an apb-catalog bundle; the viewer loads it first."""

RESULTS_ARCHIVE = "results.tar.gz"
"""The synthetic APB results of apb-catalog's test bundle, which the API console reads."""

RESULTS_FOLDER = "results"
"""Where the viewer reads the results: beside it, each named in ``index.json``."""


def require_bundle(bundle: Path) -> Path:
    """Return ``bundle`` when it holds an apb-catalog bundle.

    Raises:
        ValueError: The folder holds no ``manifest.json``.
    """
    if not (bundle / MANIFEST_NAME).is_file():
        raise ValueError(f"No apb-catalog bundle in {bundle}: run `make bundle` in apb-catalog")
    return bundle


def require_results(test_bundle: Path) -> Path:
    """Return the results archive of ``test_bundle``, apb-catalog's test bundle.

    Raises:
        ValueError: The folder holds no ``results.tar.gz``.
    """
    archive = test_bundle / RESULTS_ARCHIVE
    if not archive.is_file():
        raise ValueError(f"No {RESULTS_ARCHIVE} in {test_bundle}: run `make bundle` in apb-catalog")
    return archive


def publish_results(archive: Path, folder: Path) -> list[str]:
    """Unpack the Parquet results of ``archive`` into ``folder`` and name them in ``index.json``.

    The console reads a result by its name, ``<name>.parquet/manifest.json``; the archive's
    H5AD and DuckDB copies of the same results are left out.

    Returns:
        The results' names, sorted, as ``index.json`` lists them.
    """
    folder.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive) as tar:
        members = [
            member
            for member in tar.getmembers()
            if PurePosixPath(member.name).parts[0].endswith(".parquet")
        ]
        tar.extractall(folder, members=members, filter="data")
    names = sorted({
        PurePosixPath(member.name).parts[0].removesuffix(".parquet") for member in members
    })
    (folder / "index.json").write_text(json.dumps(names, indent=1) + "\n", encoding="utf-8")
    return names


def publish_site(bundle: Path, test_bundle: Path, web_root: Path, site: Path) -> None:
    """Copy the viewer into ``site``, the bundle into ``site/data`` and the results into
    ``site/results``, where the viewer reads them.

    Raises:
        ValueError: ``site`` is not empty, ``bundle`` holds no bundle, or ``test_bundle`` no
            results.
    """
    if site.exists() and any(site.iterdir()):
        raise ValueError(f"Publish into an empty folder: {site}")
    require_bundle(bundle)
    archive = require_results(test_bundle)
    shutil.copytree(web_root, site, dirs_exist_ok=True)
    shutil.copytree(bundle, site / "data")
    publish_results(archive, site / RESULTS_FOLDER)
