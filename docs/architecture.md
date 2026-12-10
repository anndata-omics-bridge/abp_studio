# Architecture

The Fixture Manager downloads vendor files. The Corpus Runner resolves each dataset, schedules a workflow with Snakemake, and writes reports. The browser reads those saved files and can also open a run after execution ends.

## Components

![APB Studio component diagram. The Fixture Manager downloads inputs from ProteoBench and Zenodo. The Corpus Runner joins dataset selections to the fixture store and schedules workflows. The browser reads run artifacts and fixture files.](diagrams/studio-components.svg)

[Open diagram](diagrams/studio-components.svg) · [PlantUML source](diagrams/studio-components.puml)

Studio calls APB2 and the other APB tools as subprocesses. Those tools own conversion, verification, and scoring. A workflow declares the commands and what each one reads and writes. The Corpus Runner records their execution.

The fixture viewer reads the acquisition store. The catalog and rules viewers read bundles produced by apb-catalog and APB2. The corpus viewer reads `/data/` for runs and `/fixtures/` for inputs. The same layout works with Studio's local server or a static host. See [Publish viewers and runs](publishing.md).

## A corpus run

![Sequence diagram of a corpus run. The CLI writes its manifest and snapshots before starting Snakemake. Each workflow runs a sequence of tool commands and records progress and a final report. Snakemake validates the reports and writes the run index.](diagrams/corpus-run.svg)

[Open diagram](diagrams/corpus-run.svg) · [PlantUML source](diagrams/corpus-run.puml)

`corpus run` resolves the corpus, tools, and optional workflow table before starting Snakemake. It writes `run.json`, a copy of the source inventory, and the resolved rows. A corpus file lists dataset keys and notes. The Fixture Manager records locations and sizes in `downloads.csv`. Paths in resolved rows and workflow tables are relative to the data root, which `uv run corpus configure` shows.

Snakemake gives each job its resolved dataset row and the matching workflow resource table if present. It tracks changes to those inputs, the workflow and shared execution code, and the declared tools and their versions. The workflow chooses its join keys and validates its table. See the [resource table example](workflows.md#resource-tables).

An APB command failure produces a failed dataset report and skips later steps. A framework failure fails the Snakemake job. Known missing fixtures get a `not_downloaded` report unless `--strict` stops the run at preparation. The index job validates the final dataset reports and writes `corpus_index.json`, `oddities.json`, and `search_settings.json`.

## Reporting and progress

Each dataset report records the ordered commands, inputs, outputs, timestamps, runtime, peak process-tree memory, exit codes, stdout, and stderr. File sizes come from observed files or directory contents, including any partial artifacts left by failures. Memory is sampled every 100 ms as summed RSS across the process tree, so short spikes can be missed. Atomic progress snapshots carry the last 16,384 characters of each log stream. Final reports retain full logs.

The index job records producer summary entries in `oddities.json` and recovered search parameters in `search_settings.json`. Both use the last successful scientific output available for each dataset, including intermediates when a later step fails.

## Persisted files

Each current run uses `<output_root>/corpus/<corpus>/<workflow>/<format>/`. The run manifest links the inputs, snapshots, and expected reports before execution starts.

| File | Purpose |
| --- | --- |
| `run.json` | Run settings and expected dataset reports |
| `execution_settings.json` | Effective execution configuration and source paths |
| `corpus.csv`, `selected_corpus.csv` | Full source inventory and the resolved rows selected for this run |
| `datasets/<key>.csv`, `input_metadata.csv` | One input row per Snakemake job and the observed vendor input sizes |
| Workflow table (`.csv` or `.tsv`), `workflow_<name>.py` | Optional resource table snapshot and workflow source |
| `input_kinds.json`, `proteobench_references.json` | Input file or folder kinds and saved ProteoBench submissions for score comparison |
| `operation.json`, `snakemake.log` | Scheduler state and log |
| `reports/<key>.progress.json`, `reports/<key>.json` | Live progress snapshots and final dataset reports |
| `corpus_index.json` | Validated index of final dataset reports |
| `oddities.json`, `search_settings.json` | Recorded producer summary entries and recovered search parameters |
| `artifacts/**/*.apb.json` | APB representations of recorded scientific results |

Execution JSON documents use `schema_version: 2`. Scientific representations have their own `format_version`. Report and index links are relative to the run directory. The root `corpus/index.json` lists visible runs and their observed output extensions. It updates when a run starts, changes operation state, or is cleaned.

## Viewer internals

The corpus viewer uses a Lit shell, typed projections, and separate panel controllers. It reads persisted run files under `/data/` and fixture files under `/fixtures/`. The local read server streams files and uses the canonical run and web roots to identify the managed viewer. The same layout works on a static file server. See [Publish viewers and runs](publishing.md).

The viewer polls every two seconds while the open run's `operation.json` says it is running, and reads once more whenever the window regains focus; a finished run is read once. It loads reports in batches, replaces progress with final reports when available, and uses the last observed scientific output from a successful step for a dataset's summary. Run filters select rows for the table and charts. Settings and the scheduler log remain full-run evidence. The address follows the view, so **Share view**, a reload or a copied address restores the run, tabs, selected dataset and level.

File details matches each input to the most recent preceding output at the same recorded path. It uses the displayed result's representation to expose scientific tables and keep root and level metadata at their stored locations. The structure view traces that ownership for AnnData, MuData, DuckDB, and Parquet. Visualizations aggregate runtime by summing observed steps and peak memory by taking their maximum. Artifact size series stay distinct by step and tool.

Score comparison pairs recorded APB and ProteoBench observations by dataset, metric, and completeness cutoff. The viewer offers a direct comparison and an arithmetic-mean versus signed-difference view using those same pairs. Entrapment comparison uses scalar scores for the selected confidence kind. Missing or non-finite scores appear as unpaired evidence. The browser reads saved scores and computes their displayed differences.

## Modules

| Component | Responsibility |
| --- | --- |
| `proteobench_fixtures.py`, `fixture_store.py` | `fixture` CLI, downloads, the fixture manifest `downloads.csv` |
| `zenodo_fixtures.py`, `fetch.py` | Zenodo records from `config/zenodo.toml`; resumable, verified downloads shared by every source |
| `table_storage.py` | Plain or gzipped vendor-table storage, chosen once per download |
| `corpus/config.py`, `corpus/selection.py` | Corpus files by name; corpus keys resolved through the manifest |
| `corpus/tables.py` | Exact CSV schema and explicit joins |
| `corpus/models.py` | Versioned JSON records |
| `corpus/runner.py` | Linear subprocess execution, telemetry, logs, progress and final reports |
| `workflows/workflow_<name>.py` | Workflow-owned ordered APB commands; see [Adding a workflow](workflows.md) |
| `workflows/artifacts.py`, `workflows/software.py` | Declarations shared by every concrete workflow |
| `corpus/discovery.py` | Packaged workflows and the tools, parameter inputs and resource table each declares |
| `corpus/workflow_cli.py` | The CLI contract and `WorkflowContext` every workflow script shares |
| `corpus/parameters.py` | Required, optional or ignored vendor-parameter dependencies |
| `corpus/runs.py`, `corpus/cli.py` | Snapshot preparation and Snakemake invocation |
| `workflow/Snakefile` | One dataset rule and one index rule |
| `corpus/clean.py` | Delete saved runs or clear previous results before forced reruns |
| `corpus/catalog.py` | Run catalog `index.json`: visible runs and their observed output extensions |
| `corpus/viewer_inputs.py` | `input_kinds.json` and `proteobench_references.json`, recorded when a run starts |
| `corpus/oddities.py` | `oddities.json` from the producers' recorded summary entries |
| `corpus/search_settings.py` | `search_settings.json` from apb2's recorded search parameters |
| `corpus/publish.py` | `corpus publish`: the viewer and every saved run copied for a plain file server |
| `catalog_viewer/cli.py`, `catalog_viewer/publish.py` | `catalog view` and `catalog publish`: the catalog viewer with one apb-catalog bundle under `/data/` |
| `rules_viewer/cli.py`, `rules_viewer/publish.py` | `rules view` and `rules publish`: the rules viewer with apb2's rules bundle under `/data/` |
| `viewer/src/corpus/`, `viewer/src/fixture/`, `viewer/src/catalog/`, `viewer/src/rules/` | Typed browser state, projections and rendering |
| `viewer/src/shared/` | Shared dependency adapters, apb-catalog-ts among them |
| `corpus_viewer/web/`, `fixture_viewer/web/`, `catalog_viewer/web/`, `rules_viewer/web/` | Generated Vite bundles packaged with Python |

## Verification

Unit tests exercise CSV validation, explicit join failures, workflow step construction, subprocess logs, unavailable commands, missing files, skipped steps and failed report publication. Integration checks run the named vendor fixtures through the actual APB2, apb-aggregate, apb-fasta, apb-proteobench and MultiQC CLIs. Frontend tests run the TypeScript projections and controller behavior through tsx; Python route tests verify content-hashed assets are served correctly. Package smoke verifies the viewer entry documents and their referenced bundles are present in the wheel.
