"""studio-host: the shell line run on the Docker host and the host folder ``install`` writes."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

from apb_studio.host import cli


def test_docker_run_mounts_the_host_folder_and_quotes_arguments(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("STUDIO_HOST", "user@docker-host")
    monkeypatch.setenv("STUDIO_HOST_ROOT", "/srv/studio")

    line = cli._docker_run("apb-studio:current", ["corpus", "run", "routine", "a b"])

    assert line == (
        'docker run --rm --init --user "$(id -u):$(id -g)" '
        "-v /srv/studio:/data apb-studio:current corpus run routine 'a b'"
    )
    assert cli._ssh("docker load") == ["ssh", "user@docker-host", "docker load"]


def test_host_commands_need_the_host_from_the_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("STUDIO_HOST", raising=False)

    with pytest.raises(SystemExit, match="Set STUDIO_HOST"):
        cli._ssh("docker load")


def test_install_replaces_deployed_files_and_keeps_runs_and_fixtures(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source = tmp_path / "source"
    for name in ("corpuses", "workflow_tables"):
        (source / name).mkdir(parents=True)
        (source / name / "new.csv").write_text("dataset,note\n")
    viewer = tmp_path / "web"
    viewer.mkdir()
    (viewer / "index.html").write_text("<html></html>")
    fixture_viewer = tmp_path / "fixture_web"
    fixture_viewer.mkdir()
    (fixture_viewer / "index.html").write_text("<html></html>")
    root = tmp_path / "data"
    for name in ("viewer", "fixture_viewer"):
        (root / name).mkdir(parents=True)
        (root / name / "stale.js").write_text("")
    (root / "apb_outputs").mkdir()
    (root / "apb_outputs" / "index.json").write_text("{}")
    monkeypatch.setattr(cli, "CONTAINER_ROOT", root)
    monkeypatch.setattr(cli, "SOURCE", source)
    monkeypatch.setattr(cli, "VIEWER_WEB_ROOT", viewer)
    monkeypatch.setattr(cli, "FIXTURE_VIEWER_WEB_ROOT", fixture_viewer)

    cli.install()

    assert sorted(path.name for path in (root / "viewer").iterdir()) == ["index.html"]
    assert sorted(path.name for path in (root / "fixture_viewer").iterdir()) == [
        "config",
        "index.html",
    ]
    assert sorted(path.name for path in (root / "fixture_viewer" / "config").iterdir()) == [
        "proteobench.toml",
        "zenodo.toml",
    ]
    assert (root / "corpuses" / "new.csv").is_file()
    assert (root / "workflow_tables" / "new.csv").is_file()
    assert (root / "apb_outputs" / "index.json").read_text() == "{}"
    assert (root / "test_data_download").is_dir()
    settings = json.loads((root / "config" / "apb-studio" / "settings.json").read_text())
    assert settings["test_data_root"] == str(root / "test_data_download")
    assert settings["output_root"] == str(root / "apb_outputs")


def test_stage_downloads_each_corpus_once_then_runs_every_site_run_strictly(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[list[str]] = []
    monkeypatch.setattr(cli, "exec_", calls.append)

    cli.stage()

    corpora = list(dict.fromkeys(run[0] for run in cli.SITE_RUNS))
    assert calls[: len(corpora)] == [["fixture", "download", corpus] for corpus in corpora]
    assert sorted(calls[len(corpora) :]) == sorted(
        ["corpus", "run", *run, "--cores", cli.STAGE_CORES, "--strict"] for run in cli.SITE_RUNS
    )


def test_stage_runs_every_site_run_even_when_one_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[list[str]] = []

    def exec_(arguments: list[str]) -> None:
        calls.append(arguments)
        if arguments[:4] == ["corpus", "run", "routine", "convert"]:
            raise subprocess.CalledProcessError(1, arguments)

    monkeypatch.setattr(cli, "exec_", exec_)

    with pytest.raises(SystemExit, match="routine convert"):
        cli.stage()

    assert sum(call[:2] == ["corpus", "run"] for call in calls) == len(cli.SITE_RUNS)


def test_publish_replaces_each_viewer_bundle_and_adds_its_other_files(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The bundle folders are synchronised with deletion, the rest of the site without."""
    monkeypatch.setenv("STUDIO_HOST", "user@docker-host")
    monkeypatch.setenv("STUDIO_HOST_ROOT", "/srv/studio")
    calls: list[list[str]] = []

    def run(command: list[str]) -> None:
        calls.append(command)
        if command[1:2] == ["publish"]:
            site = Path(command[2])
            (site / "data").mkdir(parents=True)
            if command[0] == "catalog":
                (site / "results").mkdir()

    monkeypatch.setattr(cli, "_run", run)

    cli.publish()

    scratch = str(Path(calls[1][2]).parent)
    commands = [[part.replace(scratch, "<tmp>") for part in call] for call in calls]
    host = "user@docker-host:/srv/studio"
    assert commands == [
        ["ssh", "user@docker-host", "mkdir -p /srv/studio/catalog /srv/studio/rules"],
        ["catalog", "publish", "<tmp>/catalog"],
        ["rsync", "-a", "--delete", "<tmp>/catalog/data/", f"{host}/catalog/data/"],
        ["rsync", "-a", "--delete", "<tmp>/catalog/results/", f"{host}/catalog/results/"],
        ["rsync", "-a", "<tmp>/catalog/", f"{host}/catalog/"],
        ["rules", "publish", "<tmp>/rules"],
        ["rsync", "-a", "--delete", "<tmp>/rules/data/", f"{host}/rules/data/"],
        ["rsync", "-a", "<tmp>/rules/", f"{host}/rules/"],
        ["ssh", "user@docker-host", "chmod -R u=rwX,go=rX /srv/studio/catalog /srv/studio/rules"],
    ]
