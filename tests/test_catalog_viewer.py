"""The catalog viewer's commands: the bundle served at /data/, the published site, its default."""

from __future__ import annotations

import io
import json
import tarfile
import threading
from pathlib import Path
from types import SimpleNamespace
from urllib.request import urlopen

import pytest

from apb_studio.catalog_viewer import cli
from apb_studio.catalog_viewer.publish import publish_site, require_bundle, require_results
from apb_studio.fixture_store import Store
from apb_studio.fixture_viewer import server

MANIFEST = '{"bundle_format": 2, "files": ["data/entries.csv"]}'


def _bundle(tmp_path: Path) -> Path:
    bundle = tmp_path / "bundle"
    (bundle / "data").mkdir(parents=True)
    (bundle / "manifest.json").write_text(MANIFEST, encoding="utf-8")
    (bundle / "data" / "entries.csv").write_text("set,entry_id\napb,a\n", encoding="utf-8")
    return bundle


def _test_bundle(tmp_path: Path) -> Path:
    """A test bundle whose results archive holds results in each format, as apb-catalog packs it."""
    test_bundle = tmp_path / "apb-catalog-test-bundle"
    test_bundle.mkdir(parents=True)
    files = {
        "wombat-protein.parquet/manifest.json": b"{}",
        "wombat-protein.parquet/levels/protein/X.parquet": b"PAR1",
        "wombat-protein.parquet.apb.json": b"{}",
        "wombat-protein.h5ad": b"HDF",
        "diann_v2-peptidoform_ion.parquet/manifest.json": b"{}",
        "diann_v2-peptidoform_ion.duckdb": b"DUCK",
    }
    with tarfile.open(test_bundle / "results.tar.gz", "w:gz") as tar:
        for name, data in files.items():
            member = tarfile.TarInfo(name)
            member.size = len(data)
            tar.addfile(member, io.BytesIO(data))
    return test_bundle


def _web_root(tmp_path: Path) -> Path:
    web = tmp_path / "web"
    (web / "assets").mkdir(parents=True)
    (web / "index.html").write_text("<!doctype html><catalog-app></catalog-app>", encoding="utf-8")
    (web / "assets" / "catalog-a1.js").write_text("export {}", encoding="utf-8")
    return web


def test_the_server_serves_the_viewer_at_root_and_the_bundle_under_data(tmp_path: Path) -> None:
    httpd = server.build_server(
        Store(_bundle(tmp_path)), "127.0.0.1", 0, web_root=_web_root(tmp_path)
    )
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{httpd.server_address[1]}"
        with urlopen(f"{base}/") as response:
            assert b"<catalog-app>" in response.read()
        with urlopen(f"{base}/data/manifest.json") as response:
            assert response.read().decode() == MANIFEST
        with urlopen(f"{base}/data/data/entries.csv") as response:
            assert response.read() == b"set,entry_id\napb,a\n"
    finally:
        httpd.shutdown()
        httpd.server_close()


def test_publish_copies_the_viewer_the_bundle_and_the_parquet_results(tmp_path: Path) -> None:
    site = tmp_path / "site"

    publish_site(_bundle(tmp_path), _test_bundle(tmp_path), _web_root(tmp_path), site)

    assert (site / "index.html").is_file()
    assert (site / "assets" / "catalog-a1.js").is_file()
    assert (site / "data" / "manifest.json").read_text(encoding="utf-8") == MANIFEST
    assert (site / "data" / "data" / "entries.csv").is_file()
    results = site / "results"
    index = json.loads((results / "index.json").read_text(encoding="utf-8"))
    assert index == ["diann_v2-peptidoform_ion", "wombat-protein"], "the console reads them by name"
    assert (
        results / "wombat-protein.parquet" / "levels" / "protein" / "X.parquet"
    ).read_bytes() == b"PAR1"
    assert sorted(path.name for path in results.iterdir()) == [
        "diann_v2-peptidoform_ion.parquet",
        "index.json",
        "wombat-protein.parquet",
    ], "the H5AD and DuckDB copies stay out"
    again = tmp_path / "again"
    with pytest.raises(ValueError, match="empty folder"):
        publish_site(_bundle(again), _test_bundle(again), _web_root(again), site)


def test_a_folder_without_a_manifest_is_refused_before_anything_is_written(tmp_path: Path) -> None:
    empty = tmp_path / "build"
    empty.mkdir()
    site = tmp_path / "site"

    with pytest.raises(ValueError, match="make bundle"):
        require_bundle(empty)
    with pytest.raises(ValueError, match="make bundle"):
        publish_site(empty, _test_bundle(tmp_path), _web_root(tmp_path), site)
    assert not site.exists()


def test_a_test_bundle_without_results_is_refused_before_anything_is_written(
    tmp_path: Path,
) -> None:
    empty = tmp_path / "apb-catalog-test-bundle"
    empty.mkdir()
    site = tmp_path / "site"

    with pytest.raises(ValueError, match=r"results\.tar\.gz.*make bundle"):
        require_results(empty)
    with pytest.raises(ValueError, match="make bundle"):
        publish_site(_bundle(tmp_path), empty, _web_root(tmp_path), site)
    assert not site.exists()


def test_publish_reads_the_results_of_the_test_bundle_beside_the_bundle(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    build = tmp_path / "build"
    bundle = _bundle(build)
    _test_bundle(build)
    monkeypatch.setattr(cli, "WEB_ROOT", _web_root(tmp_path))

    cli.publish(tmp_path / "site", bundle=bundle)

    assert (tmp_path / "site" / "results" / "index.json").is_file()


def test_the_default_bundle_is_apb_catalogs_build_beside_studio(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    test_data = tmp_path / "apb_studio" / "test_data_download"
    monkeypatch.setattr(cli, "load_settings", lambda: SimpleNamespace(test_data_root=test_data))

    assert cli.default_bundle() == tmp_path / "apb-catalog" / "build" / "apb-catalog-bundle"
    with pytest.raises(SystemExit, match="make bundle"):
        cli.publish(tmp_path / "site")
