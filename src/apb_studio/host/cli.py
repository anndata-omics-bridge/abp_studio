"""Studio on a Docker host: build the image here, load it there, run Studio commands inside it.

The host is configured outside Studio: ``STUDIO_HOST`` is its SSH destination (``user@host``
or an SSH alias) and ``STUDIO_HOST_ROOT`` the folder there that holds everything, in the
workspace's layout: ``test_data_download/`` (the fixture store), ``apb_outputs/`` (runs),
``corpuses/``, ``workflow_tables/``, ``viewer/``, ``fixture_viewer/`` and ``config/``. A file
server serves ``viewer/``, ``fixture_viewer/``, ``apb_outputs/``, ``corpuses/`` and the store
where they are written. Each deploy replaces both viewers, corpus files and workflow tables and
removes the previous image, here and on the host. ``publish`` writes the catalog and rules
viewers, published here from this workspace's bundles, to ``catalog/`` and ``rules/``.
"""

from __future__ import annotations

import os
import shlex
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated

from cyclopts import App, Parameter
from loguru import logger

from apb_studio.corpus.cli import VIEWER_WEB_ROOT
from apb_studio.fixture_viewer.server import WEB_ROOT as FIXTURE_VIEWER_WEB_ROOT
from apb_studio.proteobench_config import PACKAGED as PROTEOBENCH_CONFIG
from apb_studio.settings import StudioSettings, save_settings
from apb_studio.zenodo_fixtures import PACKAGED as ZENODO_CONFIG

IMAGE = "apb-studio"
CURRENT = f"{IMAGE}:current"
PLATFORM = "linux/arm64"
CONTAINER_ROOT = Path("/data")
"""Where the host folder is mounted: the image's working directory, and ``XDG_CONFIG_HOME``
is its ``config/``, so Studio reads the settings ``install`` writes."""
SOURCE = Path("/src/apb_studio")
"""Studio's checkout inside the image, with the corpus files and workflow tables."""

SITE_RUNS: tuple[tuple[str, ...], ...] = (
    # conversion: routine in three formats, problems
    ("routine", "convert"),
    ("routine", "convert", "--format", "duckdb"),
    ("routine", "convert", "--format", "parquet"),
    ("problems", "convert"),
    # manuscript Figure 5 corpora; its timings come from one-core runs elsewhere
    ("proteobench_f3", "convert_peptidoform_ion"),
    ("proteobench_f3", "convert"),
    # apb-export targets, for their tools' users
    ("routine", "export_qfeatures"),
    ("routine", "export_msmu"),
    ("routine", "export_alphapepttools"),
    ("routine", "export_prolfqua"),
    ("routine", "export_proteopy"),
    ("routine", "export_qpx_pmultiqc"),
    # large inputs: one 11 GB DIA-NN report takes about half an hour per format
    ("large_inputs", "convert_no_param"),
    ("large_inputs", "convert_no_param", "--format", "duckdb"),
    ("large_inputs", "convert_no_param", "--format", "parquet"),
    # ProteoBench scoring and pMultiQC: the ProteoBench submissions of proteobench_f3
    ("proteobench", "proteobench_pmultiqc"),
)
"""Every run the public site shows, as ``corpus run`` arguments, each with ``--strict``."""
STAGE_CORES = "20"
"""Parallel Snakemake jobs per site run; all site runs run at once, and the host has the
cores and memory for it."""

SITES = ("catalog", "rules")
"""The viewers ``publish`` copies to the host: each is published by the Studio command of its
name and lands in the host folder of its name."""
BUNDLE_FOLDERS = ("data", "results")
"""The folders of a published viewer that hold its bundle; the host's copy is replaced."""

app = App(name="studio-host", help="Build, deploy and run APB Studio on a Docker host.")


def _workspace() -> Path:
    """The anndata_bridge workspace this checkout of Studio sits in."""
    return Path(__file__).resolve().parents[4]


def _setting(name: str) -> str:
    """A host setting from the environment; Studio itself names no host."""
    value = os.environ.get(name)
    if not value:
        raise SystemExit(
            f"Set {name}: STUDIO_HOST is the SSH destination, STUDIO_HOST_ROOT its folder"
        )
    return value


def _ssh(command: str) -> list[str]:
    """``command`` as a shell line on the host."""
    return ["ssh", _setting("STUDIO_HOST"), command]


def _docker_run(image: str, arguments: list[str]) -> str:
    """A shell line on the host running ``arguments`` in ``image`` as the logged-in user."""
    return " ".join([
        "docker run --rm --init",
        '--user "$(id -u):$(id -g)"',
        f"-v {shlex.quote(_setting('STUDIO_HOST_ROOT'))}:{CONTAINER_ROOT}",
        image,
        *(shlex.quote(argument) for argument in arguments),
    ])


def _run(command: list[str]) -> None:
    logger.info("{}", shlex.join(command))
    subprocess.run(command, check=True)


def _tags(command: list[str]) -> list[str]:
    """The tags of ``IMAGE`` that ``command`` lists, one per line."""
    output = subprocess.run(command, check=True, capture_output=True, text=True).stdout
    return [tag for tag in output.split() if tag and tag != "<none>"]


@app.command
def deploy() -> None:
    """Build the image, load it on the host, install viewer and settings, drop old images."""
    tag = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    image = f"{IMAGE}:{tag}"
    workspace = _workspace()
    _run(
        [
            "docker", "buildx", "build", "--platform", PLATFORM, "--load",
            "-f", str(workspace / "apb_studio" / "docker" / "Dockerfile"),
            "-t", image, str(workspace),
        ]
    )  # fmt: skip
    logger.info("Loading {} on {}", image, _setting("STUDIO_HOST"))
    save = subprocess.Popen(
        ["docker", "save", "--platform", PLATFORM, image], stdout=subprocess.PIPE
    )
    load = subprocess.run(_ssh("docker load"), stdin=save.stdout, check=False)
    if save.stdout is not None:
        save.stdout.close()
    if save.wait() != 0 or load.returncode != 0:
        raise SystemExit(f"Loading {image} on {_setting('STUDIO_HOST')} failed")
    root = shlex.quote(_setting("STUDIO_HOST_ROOT"))
    _run(_ssh(f"mkdir -p {root} && {_docker_run(image, ['studio-host', 'install'])}"))
    _run(_ssh(f"docker tag {image} {CURRENT}"))
    listing = ["docker", "images", IMAGE, "--format", "{{.Tag}}"]
    stale = [t for t in _tags(_ssh(shlex.join(listing))) if t not in {tag, "current"}]
    if stale:
        _run(_ssh(shlex.join(["docker", "image", "rm", *(f"{IMAGE}:{t}" for t in stale)])))
    local = [t for t in _tags(listing) if t != tag]
    _run(["docker", "image", "rm", image, *(f"{IMAGE}:{t}" for t in local)])
    logger.info("Deployed {} on {} as {}", image, _setting("STUDIO_HOST"), CURRENT)


@app.command(name="exec")
def exec_(
    arguments: Annotated[
        list[str],
        Parameter(help="A Studio command, e.g. corpus run routine", allow_leading_hyphen=True),
    ],
    /,
) -> None:
    """Run a Studio command on the host, in the deployed image, against the host folder."""
    _run(_ssh(_docker_run(CURRENT, arguments)))


@app.command
def stage() -> None:
    """Download each corpus the site shows on the host, then run every site run there at once.

    The runs are independent, each its own Snakemake process and run folder, so a slow run
    holds up no other. A failed dataset is a report; a failed command fails the stage once
    every run has ended.
    """
    for corpus in dict.fromkeys(run[0] for run in SITE_RUNS):
        exec_(["fixture", "download", corpus])
    with ThreadPoolExecutor(max_workers=len(SITE_RUNS)) as pool:
        futures = {
            pool.submit(exec_, ["corpus", "run", *run, "--cores", STAGE_CORES, "--strict"]): run
            for run in SITE_RUNS
        }
    failed = [" ".join(run) for future, run in futures.items() if future.exception()]
    if failed:
        raise SystemExit(f"Site runs failed: {'; '.join(failed)}")


@app.command
def install() -> None:
    """Inside the image: write viewers, corpus files, workflow tables and settings to the host.

    The fixture viewer gets the acquisition TOMLs it links under its own ``config/``; a file
    server adds the store as its ``data/`` and ``corpuses/`` as its ``config/corpuses/``.
    Replaces what an earlier deploy wrote there; runs and fixtures are left alone.
    """
    for name in ("viewer", "fixture_viewer", "corpuses", "workflow_tables"):
        shutil.rmtree(CONTAINER_ROOT / name, ignore_errors=True)
    shutil.copytree(VIEWER_WEB_ROOT, CONTAINER_ROOT / "viewer")
    shutil.copytree(FIXTURE_VIEWER_WEB_ROOT, CONTAINER_ROOT / "fixture_viewer")
    (CONTAINER_ROOT / "fixture_viewer" / "config").mkdir()
    for path in (PROTEOBENCH_CONFIG, ZENODO_CONFIG):
        shutil.copy2(path, CONTAINER_ROOT / "fixture_viewer" / "config" / path.name)
    shutil.copytree(SOURCE / "corpuses", CONTAINER_ROOT / "corpuses")
    shutil.copytree(SOURCE / "workflow_tables", CONTAINER_ROOT / "workflow_tables")
    for name in ("test_data_download", "apb_outputs"):
        (CONTAINER_ROOT / name).mkdir(exist_ok=True)
    save_settings(
        StudioSettings(
            test_data_root=CONTAINER_ROOT / "test_data_download",
            output_root=CONTAINER_ROOT / "apb_outputs",
        ),
        CONTAINER_ROOT / "config" / "apb-studio" / "settings.json",
    )
    logger.info(
        "Installed viewers, corpus files, workflow tables and settings in {}", CONTAINER_ROOT
    )


@app.command
def publish() -> None:
    """Publish the catalog and rules viewers here and copy each to its folder on the host.

    Each viewer is published from this workspace's bundles: apb-catalog's ``make bundle`` and
    apb2's ``make rules-bundle``. On the host its bundle folders are replaced; its other files
    are only added to, so a page a browser still holds finds the assets it names. The file
    server reads the files as another user, so they are made readable for everyone.
    """
    host, root = _setting("STUDIO_HOST"), _setting("STUDIO_HOST_ROOT")
    folders = [f"{root}/{name}" for name in SITES]
    _run(_ssh(shlex.join(["mkdir", "-p", *folders])))
    with TemporaryDirectory() as scratch:
        for name, folder in zip(SITES, folders, strict=True):
            site = Path(scratch) / name
            _run([name, "publish", str(site)])
            for bundle in BUNDLE_FOLDERS:
                if (site / bundle).is_dir():
                    _run([
                        "rsync",
                        "-a",
                        "--delete",
                        f"{site / bundle}/",
                        f"{host}:{folder}/{bundle}/",
                    ])
            _run(["rsync", "-a", f"{site}/", f"{host}:{folder}/"])
    _run(_ssh(shlex.join(["chmod", "-R", "u=rwX,go=rX", *folders])))
    logger.info("Published the catalog and rules viewers to {}:{}", host, root)


def main() -> None:
    """Run the host command-line application."""
    app()


if __name__ == "__main__":
    main()
