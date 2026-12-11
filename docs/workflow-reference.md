# Workflow reference

## Selected combinations

The `routine` inventory covers representative vendor formats, including directory inputs and datasets with multiple input files. The `routine_pb` inventory selects the regular ProteoBench inputs for the single-call `proteobench_run`. The `proteobench_run_vendor` workflow uses `--proteins vendor` to classify species and contaminants from vendor protein assignments. Both scoring workflows also write ProteoBench's intermediate, `proteobench-export/result_performance.csv`, for an ion-level module, and a `compare-intermediate` step compares it with ProteoBench's own copy beside the input, writing `intermediate_comparison.json`; the viewer's Intermediate comparison tab shows one line per dataset.

The staging script runs the following combinations. Its pMultiQC run uses the regular `proteobench` inventory. The five additional datasets in the manuscript's `proteobench_f3` conversion corpus lack scoring entries in `workflow_proteobench.csv`. See [Publish viewers and runs](publishing.md#fgcz-corpus-viewer) for the upload procedure.

| Section | Corpus | Workflow | Format | Output |
| --- | --- | --- | --- | --- |
| conversion | routine | convert | hdf5, duckdb, parquet | `.h5mu`, `.duckdb`, `.parquet` |
| conversion | problems | convert | hdf5 | `.h5mu` |
| manuscript F3 | proteobench_f3 | convert_peptidoform_ion, convert (`--cores 1`) | hdf5 | `.h5ad`, `.h5mu` |
| manuscript F3 | large_inputs | convert_no_param (`--cores 1`) | hdf5, duckdb, parquet | `.h5mu`, `.duckdb`, `.parquet` |
| scoring | proteobench | proteobench_pmultiqc | hdf5 | `.h5ad` |

`scripts/collected_other_options.fish` lists the other saved combinations under `apb_outputs`.

| Section | Corpus | Workflow | Format | Output |
| --- | --- | --- | --- | --- |
| routine | routine | convert | hdf5, duckdb, parquet | `.h5mu`, `.duckdb`, `.parquet` |
| routine | routine, problems | aggregate_medpolish | hdf5 | `.h5mu` |
| routine | routine_pb, problems | proteobench_run | hdf5 | `.h5mu` |
| routine | problems | convert | hdf5 | `.h5mu` |
| exports | routine, problems | export_msmu, export_alphapepttools | hdf5 | `.h5mu` |
| exports | routine, problems | export_prolfqua, export_proteopy | hdf5 | `.h5ad`; `.h5ads` folder (export_proteopy) |
| conversion | directlfq | convert_no_param | hdf5 | `.h5mu` |
| conversion | proteobench | convert_peptidoform_ion | hdf5 | `.h5ad` |
| scoring | proteobench | proteobench_pmultiqc | hdf5 | `.h5ad` |
| scoring | proteobench_plasma | proteobench_plasma | hdf5 | `.h5ad` |
| scoring | proteobench_entrapment | proteobench_entrapment | hdf5 | `.h5ad` |
| deciding proteins | proteobench | proteobench_run, proteobench_run_vendor | hdf5 | `.h5mu` |
| manuscript F3 | proteobench_f3 | convert_peptidoform_ion, convert (`--cores 1`) | hdf5 | `.h5ad`, `.h5mu` |
| manuscript F3 | large_inputs | convert_no_param (`--cores 1`) | hdf5, duckdb, parquet | `.h5mu`, `.duckdb`, `.parquet` |

Run `uv run corpus workflows` for the full list of packaged workflows. It includes the three-call `proteobench` and general `aggregate` workflows.

The `problems` corpus collects submissions with known failures or questionable conversions. See the [dataset notes](https://github.com/anndata-omics-bridge/apb-studio/blob/main/corpuses/problems.md).

APB Parquet outputs are directories. Export workflows choose H5AD or H5MU to suit the target tool. `export_msmu` uses the module FASTA from the ProteoBench resource table so the export includes its contaminant flags. For a module absent from the table, the export carries the vendor's flags.

## ProteoBench references and scoring

FASTA checks use the module reference. File details shows the saved reference, match counts, and I/L-equivalence setting. A mismatch can come from a sequence variant, a missing reference accession, or strict I/L matching. For the reference FASTA, see the ProteoBench [plasma](https://proteobench.readthedocs.io/en/latest/modules/dia/dia-ion-plasma/) and [ZenoTOF](https://proteobench.readthedocs.io/en/latest/modules/dia/dia-ion-zenotof/) modules.

Use `fixture download proteobench_plasma` to fetch plasma fixtures. The `proteobench_plasma` workflow adds the pMultiQC report and `proteobench_plasma_run` writes the scores. The `dia_plasma` module scores the unnormalised `Precursor_Quantity` layer for DIA-NN and FragPipe (DIA-NN quant). For AlphaDIA and PEAKS it scores the primary layer and records the fallback as an `abundance_normalization` entry. Plasma has its own FASTA and level table keyed by module and software.

## Aggregation

`aggregate_medpolish` converts every compatible level and rolls the source level's primary X up to the coarsest reachable identity with `medpolish --layers primary`. It writes the derived abundance as X for a new target or adds it as a layer on an existing target. The general `aggregate` workflow reads a per-software method table and aggregates every quantitative layer with `--layers all`.

## Tool timing files

Declare a `tool_timings` artifact for each timing file the command promises to write. For `apb2 convert`, pass `--timings-output` in the command and include `Artifact(role="tool_timings", path=timing_file)` in the step's outputs.

```json
{
  "format": "apb-tool-timings",
  "format_version": 1,
  "tool": "apb2",
  "operation": "convert",
  "phases": [{"name": "read", "seconds": 1.25}]
}
```

Phase names must be unique and durations finite and nonnegative. Tool-specific fields can accompany `phases`. The integrated ProteoBench workflows use `--timings-dir` to write separate conversion, FASTA verification, and scoring timing files. A declared timing file is a required step output.

The viewer shows these phases beside Studio's process timings. Its x-axis can use input size or the ion count from the same step's scientific representation. The ion-count plot shows points with a recorded peptidoform-ion level. Runtime, peak memory, and scientific output size in the workflow summary come from Studio's step reports.
