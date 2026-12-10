# APB Studio

Studio acquires fixtures, executes concrete Python workflows over `corpus.csv`, and serves bundled TypeScript viewers.

## Boundaries

- The Fixture Manager downloads and manages; corpora decide what to run. Acquisition owns the store, `resources.csv` and the fixture manifest `downloads.csv`: one row per catalogued ProteoBench submission and configured Zenodo dataset, keyed by `dataset` (`<repo_name>/<intermediate_hash>`), with the stored `input_file_path` and `vendor_parameter_file_paths` exactly, `.gz` included; the latter is `;`-separated, as quantms ships two parameter files. A Zenodo row may name a dataset folder as its input and have no parameter file. `fixture download NAME` reads `corpuses/NAME.csv` and never writes a corpus file.
- Every corpus file in `corpuses/` is hand-curated with exactly `dataset,note`; `note` is for readers only. Its name is its file stem; `all` is reserved for every downloaded dataset. Never generate or overwrite a corpus file from acquisition.
- Execution settings explicitly name an inventory in `corpuses/`, an optional `workflow_<name>.csv`, and an independent data root. CSV row paths are relative to that data root, never the CSV directory. Download status never enters execution.
- The viewer selects one stable corpus/workflow/format combination. `configure` groups effective values under their exact source files, lists the corpus files and the workflow-table directory without expanding their rows, and never writes configuration or creates a run. Current snapshots preserve both the full inventory and selected rows; do not infer unrecorded provenance for older runs.
- Each concrete `workflows/workflow_<name>.py` uses the common CLI and shared `corpus/runner.py`. Scripts own their linear APB commands and explicit CSV joins.
- Each workflow declares the executables it needs in a module-level `TOOLS` tuple, and `corpus/discovery.py` reads it. Generic code never names a workflow or its tools, except the CLI's executable-path override table `_EXECUTABLE_OPTIONS` in `corpus/cli.py`, which maps each tool name to its option: settings, manifests and the workflow CLI carry `tools`/`tool_versions` maps keyed by declared names, and the public runner resolves each declared tool from `PATH`. A convert run therefore never looks for `apb-aggregate`.
- A workflow reaches an executable through `context.tool("<name>")`, which refuses any tool absent from its own `TOOLS`. A tool name is also its distribution name; distribution metadata and editable sources are rule dependencies.
- A workflow reads `workflow_tables/workflow_<name>.csv` by default and may declare `WORKFLOW_TABLE` to share a sibling workflow's table. Adding a workflow means adding one `workflows/workflow_<name>.py`; see [docs/workflows.md](docs/workflows.md).
- Studio drives APB through subprocesses; proteomics work and supported-level detection belong to APB.
- Corpus scheduling belongs to Snakemake. Its dataset output is one JSON report. APB failures are recorded results; framework failures fail jobs.
- `run.json` and copied CSV/source files expose settings before execution. Progress snapshots expose running steps. The final `corpus_index.json` links completed reports.
- The corpus viewer is a TypeScript application built with Vite and served by a small read server. The Runs Output column and Run overview Output summary display actual extensions from observed scientific artifacts; the storage-format label does not imply `.h5ad` or `.h5mu`. The viewer reads only files: runs write the catalog `index.json`, `input_kinds.json` and `proteobench_references.json`, and the read server serves `/` (viewer), `/data/` (runs) and `/fixtures/` (fixture store) as files, so `corpus publish` output runs on any plain file server. All run evidence remains static JSON, CSV and text, and the viewer computes no proteomics metrics.
- The catalog viewer shows apb-catalog's bundle through apb-catalog-ts, imported from the sibling `../apb-catalog-ts` by an alias in `viewer/vite.config.ts` and `viewer/tsconfig.json`; it reads the bundle only through apb-catalog-ts and computes projections, never answers of its own. `catalog view` serves it with the bundle under `/data/` as files, and `catalog publish SITE` writes the same layout plus the console's example results under `/results/`, unpacked from the test bundle beside the main bundle (`--test-bundle`).
- The rules viewer shows apb2's rules bundle, which `make rules-bundle` in apb2 writes: each packaged rules.json verbatim, and each level's effective declarations as conversion stores them, with the search-parameter evidence that selects each. It composes nothing; base-level merging and overrides stay apb2's. `rules view` serves it on port 8768 with the bundle under `/data/`, and `rules publish SITE` writes the same layout.
- The viewers use one strict TypeScript/Vite project in `viewer/`: Lit light-DOM shells, shared npm dependency adapters, pure model/panel projections, renderer adapters, and small `app.ts` composition roots. Keep shared modules independent of every viewer. Edit TypeScript sources, then run `make build-web`; the Python web roots contain generated bundles. Do not introduce a second UI stack or edit generated assets directly.
- Keep module dependencies acyclic. Keep `__init__.py` empty. Use annotated Python, Ruff and strict Pyright.
- Never remove fixture inputs during run cleanup. Every ordinary run defaults to force. Explicit clean deletes both stable and legacy hashed run directories; force deletes the selected combination's previous generated results and any legacy history before rerunning, without archiving.

## Commands

| Task | Command |
| --- | --- |
| Install | `uv sync --frozen --extra dev --group docs` |
| Download every ProteoBench module and Zenodo record | `uv run fixture download all` |
| Download one corpus's datasets | `uv run fixture download routine` |
| Store text vendor tables plain instead of gzipped | add `--no-gzip` to `fixture download` |
| List downloadable corpus names | `uv run fixture download --help` |
| Rebuild FASTA protein databases | `uv run fixture databases` |
| List packaged workflows | `uv run corpus workflows` |
| Inspect configuration | `uv run corpus configure` |
| Run named integration fixtures | `uv run corpus run routine <name>` |
| Run full regular benchmark corpus | `uv run corpus run proteobench proteobench_pmultiqc` |
| Confirm settled | `uv run corpus run routine <name> --no-force --dry-run` |
| Delete every saved run | `uv run corpus clean` |
| Start/restart corpus viewer | `uv run corpus view` |
| Build the fgcz-r-035 staging site: its runs, `corpus publish`, upload | [scripts/staging_35.fish](scripts/staging_35.fish) |
| Replace only the staging site's viewer, without runs | [scripts/staging_35_viewer.fish](scripts/staging_35_viewer.fish) |
| Every other run: routine checks, exports, larger corpora, manuscript runs | [scripts/collected_other_options.fish](scripts/collected_other_options.fish) |
| Copy viewer and runs for a file server | `uv run corpus publish SITE` |
| Build the image, load it on the Docker host (`STUDIO_HOST`, `STUDIO_HOST_ROOT`), install viewer and settings, drop old images | `uv run studio-host deploy` |
| Run a Studio command on the Docker host in the deployed image | `uv run studio-host exec corpus run routine <name>` |
| Download the site's corpora and run every site run on the Docker host; see [docs/docker-host.md](docs/docker-host.md) | `caffeinate -dimsu uv run studio-host stage` |
| Stop corpus viewer | `uv run corpus view stop` |
| Fixture viewer | `uv run fixture view` |
| Catalog viewer on apb-catalog's `make bundle` output | `uv run catalog view` |
| Copy catalog viewer and bundle for a file server | `uv run catalog publish SITE` |
| Rules viewer on apb2's `make rules-bundle` output | `uv run rules view` |
| Copy rules viewer and bundle for a file server | `uv run rules publish SITE` |
| Fast gate | `make check` |
| Unit tests | `make test` |
| Install viewer dependencies | `make sync-web` |
| TypeScript check | `make check-web` |
| Viewer tests | `make test-web` |
| Build packaged viewers | `make build-web` |
| Bundle freshness | `make check-web-assets` |
| Package smoke | `make package` |
| Before push | `make check-full` |

`corpus run <corpus>` requires a positional name, `all` or a corpus file stem, resolves its keys through the fixture manifest, then runs one workflow, defaulting to `convert` and `hdf5`. The implemented workflows are `convert`, its ion-only `convert_peptidoform_ion`, the parameter-free `convert_no_param`, `aggregate`, its median-polish `aggregate_medpolish`, `proteobench`, `proteobench_run`, `proteobench_run_vendor` for species and contaminants from the vendor's proteins, the ion-only `proteobench_pmultiqc`, its plasma variant `proteobench_plasma`, `proteobench_plasma_run` for the plasma scores without the report, `proteobench_entrapment` for the `proteobench_entrapment` corpus, `export_msmu`, `export_prolfqua`, `export_qfeatures` and `export_alphapepttools`, one `apb-export` call per dataset writing the file that tool opens, `export_proteopy`, one such call writing ProteoPy's `.h5ads` folder, a file per level the input has, and `export_qpx_pmultiqc`, an apb2 conversion followed by apb-pmultiqc writing QPX tables and their pMultiQC report into one folder; `proteobench_run`, `proteobench_plasma_run` and `proteobench_entrapment` also write each dataset's ProteoBench datapoint as `scores.json`; `proteobench_run` and `proteobench_run_vendor` also write ProteoBench's intermediate for an ion-level module and compare it with ProteoBench's own copy in a `compare-intermediate` step; all accept the storage selectors `hdf5`, `duckdb`, and `parquet`. Export workflows write their target tool’s native H5AD/H5MU output regardless of the selector. Ion-only benchmark HDF5 outputs are `.h5ad`; full-level conversion outputs are `.h5mu`. Runs expose corpus, workflow, format, cores, dry-run, force and output root, with force enabled by default; `--output-root` writes one run outside the configured root without changing settings. An inspection with `--no-force --dry-run` can confirm that the current selection schedules zero jobs without executing or deleting results. Corpus names and workflow resources are file-driven, roots live in Studio's settings JSON, and every tool a workflow declares must be on `PATH`; the private apb-aggregate and the public apb-export and apb-pmultiqc run from their own environments, for example after `uv tool install --editable ../apb-export`, never through Studio's lock. `corpus configure` is read-only and reports those locations and effective values.

## Verification

[scripts/staging_35.fish](scripts/staging_35.fish) alone builds the fgcz-r-035 staging site: its runs go into `apb_publish_output`, `corpus publish` copies every run of that root into `apb_publish_site`, and the script uploads the site and the fixture store; it refuses to start while either folder exists. [scripts/staging_35_viewer.fish](scripts/staging_35_viewer.fish) rebuilds and uploads only the viewer, `index.html` and `assets/`, leaving the site's `data/` and `fixtures/` in place; it suits a viewer change that reads the same run files. [scripts/collected_other_options.fish](scripts/collected_other_options.fish) holds every other run, into the configured output root: routine checks, exports, larger corpora, the deciding-proteins comparison and the runs the manuscript figures read. Both list one plain command per line, with no loops or functions. The 14-row routine inventory includes the MaxQuant multifile fixture plus small i2MassChroQ, DIA-NN 2.3 and Sage examples, AlphaDIA 2.1 Parquet, and AlphaDIA 1.12's two-file output (`input_file.tsv` with `input_file_secondary.tsv`). `all` names every downloaded dataset; there is no routine `all` run, so do not add one to the scripts. A dataset a corpus lists but the fixture has not stored gets a `not_downloaded` report; `--strict` refuses such a run, and an unknown key always fails. The independent 12-row `routine_pb` inventory is scored with the single-call `proteobench_run`; the three-call `proteobench` workflow stays available. General all-quantitative-layer aggregation is deferred and omitted from the scripts. The routine `aggregate_medpolish` workflow needs no table and runs only median polish on the source level's primary X; the general `aggregate` workflow retains its per-software method table and processes all quantitative layers. `--force` clears previous results without retaining history.

Run a corpus only when the user asks for one. For execution changes, the configured `routine` corpus is the one to run, and its report states actual APB outcomes; `fixture download routine` fetches exactly its datasets. A run after a change to a workflow's tool contract covers both a single-tool and a multi-tool workflow. Confirm an inspection with `--no-force --dry-run` and the same corpus, cores, workflow, and format schedules zero jobs. For deliberate broader benchmark coverage, use the larger-corpus lines of [scripts/collected_other_options.fish](scripts/collected_other_options.fish). Keep quality gates at their existing strength.

The fixture, corpus, catalog and rules viewers compile strict TypeScript to local ES-module bundles. Dependencies are locked in `viewer/package-lock.json`; no CDN is required. Node is needed for development and CI, while installed viewers need only a file server, such as `corpus view` locally, and a browser. Their servers serve files and do not launch jobs.

## Output style

Every reply must follow the output style that `outputStyle` selects in [settings.json](/Users/wolski/.claude/settings.json), currently [Answer-first](/Users/wolski/.claude/output-styles/answer-first.md). Read that file if your harness does not load it. No exceptions for long, investigative or follow-up replies.
