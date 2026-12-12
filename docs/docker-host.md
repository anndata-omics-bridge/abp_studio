# Run Studio on a Docker host

`studio-host` is Studio's command line for running corpora on a remote Docker host, installed with Studio like `corpus` and `fixture`. It builds a Docker image on your machine, loads it onto the host over SSH and runs Studio commands inside it there. Runs are written into one host folder, which a file server can serve where they are written; nothing is copied. `uv run studio-host --help` lists the commands.

The host and folder below are examples; Studio names no host.

## Before you start

- Docker running on your machine. The image is built for linux/arm64
- The sibling repositories checked out beside `apb_studio`, as in the anndata_bridge workspace. The image is built from your working tree, uncommitted changes included
- SSH access to the host, with your account in its Docker group
- The host's SSH destination and folder in two environment variables, for example in fish:

```fish
set -Ux STUDIO_HOST user@docker-host
set -Ux STUDIO_HOST_ROOT /srv/apb-studio
```

`STUDIO_HOST` may also be an alias from your SSH config.

## 1. Deploy, after every code change

```bash
cd apb_studio
uv run studio-host deploy
```

- Builds the image from the workspace and loads it on the host over SSH: about 5 GB, a few minutes
- Writes the corpus viewer, the fixture viewer, corpus files, workflow tables and settings into `STUDIO_HOST_ROOT`
- Tags the new image `apb-studio:current` and removes older Studio images on both machines
- The image is never pushed to a registry, so private sibling packages stay private

## 2. Run everything the site shows

```bash
caffeinate -dimsu uv run studio-host stage
```

- Downloads each corpus the site uses into the host's fixture store; stored files are skipped and interrupted downloads resume
- Then starts every site run at once, each with `--cores 20 --strict`. The list is `SITE_RUNS` in `apb_studio/host/cli.py`
- Every run replaces its previous results
- Takes hours: `proteobench` scores every ProteoBench submission. The loop runs on your machine, so keep it awake (`caffeinate` on macOS)

## 3. Run one command

`studio-host exec` runs any `corpus` or `fixture` command in `apb-studio:current` on the host:

```bash
uv run studio-host exec corpus run routine export_qfeatures --cores 8
uv run studio-host exec fixture download routine
uv run studio-host exec corpus configure
```

## 4. Publish the catalog and rules viewers

```bash
uv run studio-host publish
```

- Runs `catalog publish` and `rules publish` here, on the bundles of your workspace: build them first with `make bundle` in apb-catalog and `make rules-bundle` in apb2
- Copies each viewer into `catalog/` and `rules/` of `STUDIO_HOST_ROOT`: the bundle folders (`data/`, the catalog's `results/`) are replaced, the viewer's assets only added to, so a page a browser still holds keeps working
- Makes the files readable for everyone, so a file server running as another user reads them
- Not part of `deploy`: the viewers change with the catalog and the rules, not with the image

## The host folder

`STUDIO_HOST_ROOT` holds everything, in the workspace's layout. To publish, serve its folders with directory listings, in the layout of [Publish viewers and runs](publishing.md):

| Folder | Content | Serve at |
| --- | --- | --- |
| `viewer/` | Corpus viewer | `/` |
| `apb_outputs/corpus/` | Runs and their index | `/data/` |
| `test_data_download/` | Fixture store | `/fixtures/` and `/fixture-viewer/data/` |
| `fixture_viewer/` | Fixture viewer, with `proteobench.toml` and `zenodo.toml` in its `config/` | `/fixture-viewer/` |
| `corpuses/` | Copied from the image at deploy | `/fixture-viewer/config/corpuses/` |
| `workflow_tables/` | Copied from the image at deploy | not served |
| `catalog/` | Catalog viewer and its bundle, from `publish` | its own site, `apb-catalog/` beside `apb-rules/` |
| `rules/` | Rules viewer and its bundle, from `publish` | its own site, `apb-rules/`; reads its version labels from `../apb-catalog/data/` |
| `config/` | Studio settings for the container | not served |

Hide `.snakemake` and `run.lock` under `/data/`; they are scheduler state. The fixture viewer reads the same store as `/fixtures/`, under its own `data/`. It shows the links of an optional `/fixture-viewer/site.json`, `{"links": [{"label": "Corpus viewer", "href": "../"}]}`, which the file server may add to point back into its site.

## Check a run

- Reports: `apb_outputs/corpus/<corpus>/<workflow>/<format>/reports/*.json`; a failed dataset has `"status": "failed"`
- Summary of failures: `oddities.json` in the same run folder
- Running containers: `docker ps --filter ancestor=apb-studio:current`

## Stopping

Stopping `stage` or `exec` on your machine ends the loop, but the container already started on the host keeps running. Stop it there with `docker stop <id>`.
