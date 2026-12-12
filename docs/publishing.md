# Publish viewers and runs

The corpus viewer and its runs can be hosted on a static file server. From the Studio checkout, publish the saved runs into a new or empty directory. This example copies fixtures from the default data root. Use `uv run corpus configure` to find your data root if it differs.

```bash
uv run corpus publish apb_publish_site
rsync -a test_data_download/ apb_publish_site/fixtures/
python3 -m http.server --bind 127.0.0.1 --directory apb_publish_site
```

Preview the site locally at `http://127.0.0.1:8000/`. To publish runs from another output root, pass `--output-root` to `corpus publish`.

| Site path | Content |
| --- | --- |
| `/` | Viewer entry page and bundled assets |
| `/data/` | Saved runs and their index, excluding scheduler state and locks |
| `/fixtures/` | Vendor tables, parameter files, FASTAs, and downloaded ProteoBench records |

Enable directory listings so Parquet results and folder inputs can be browsed. Serve JSON as `application/json` and text files as `text/plain` for inline display. Serve binary results such as H5AD, H5MU, and DuckDB as downloads.

`uv run catalog publish SITE` and `uv run rules publish SITE` each copy the corresponding viewer and its bundle into a standalone site; the catalog site also gets the console's example results under `results/`. The fixture viewer is published by `studio-host deploy`, the catalog and rules viewers to a Docker host by `studio-host publish` ([Run Studio on a Docker host](docker-host.md)). Any viewer shows the links of an optional `site.json` beside its `index.html`, `{"links": [{"label": "…", "href": "…"}]}`, which the site may add.

## FGCZ corpus viewer

For a full refresh, `caffeinate -dimsu fish scripts/staging_35.fish` runs the staging combinations from the Studio checkout, publishes them, and uploads the viewer, runs and fixtures. The script requires `apb_publish_output` and `apb_publish_site` to be absent. The upload replaces the previous site and sets file permissions for Apache. See the [full staging script](https://github.com/anndata-omics-bridge/apb-studio/blob/main/scripts/staging_35.fish).

For a viewer update compatible with the existing run files, `fish scripts/staging_35_viewer.fish` rebuilds and replaces the viewer assets. See the [viewer staging script](https://github.com/anndata-omics-bridge/apb-studio/blob/main/scripts/staging_35_viewer.fish).

After an upload, verify that the viewer opens a run and its linked files at the [public FGCZ site](https://fgcz-ms.uzh.ch/public/apb-studio/).
