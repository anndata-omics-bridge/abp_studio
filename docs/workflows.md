# Adding a workflow

Add `src/apb_studio/workflows/workflow_<name>.py`. Studio discovers it by filename. The module declares its tools and returns a list of `StepSpec` objects in execution order.

## A complete conversion workflow

Save this as `workflow_convert_example.py`. It uses the same conversion helper as `workflow_convert.py`, which reads vendor parameters when available and writes every compatible level.

```python
"""Convert every compatible level with APB2."""

from apb_studio.corpus.models import StepSpec
from apb_studio.corpus.parameters import optional_parameter_inputs
from apb_studio.corpus.workflow_cli import WorkflowContext, main
from apb_studio.workflows.conversion import conversion_step

TOOLS = ("apb2",)
PARAMETER_INPUTS = optional_parameter_inputs


def steps(context: WorkflowContext) -> list[StepSpec]:
    return [conversion_step(context)]


if __name__ == "__main__":
    main("convert_example", steps)
```

`TOOLS` controls which executables Studio resolves from `PATH`. List only the commands this workflow calls and retrieve their paths with `context.tool(name)`. The name passed to `main()` must match the filename suffix.

## Pass a result between steps

A `StepSpec` has a name, an argument list, and explicit input and output artifacts. The viewer uses those declarations to show which file a step produces and where the next step reads it. The example below is the verification step from the three-call ProteoBench workflow. `converted` is the path declared by the preceding conversion step. `fasta` is a resolved reference path from the resource table.

```python
from pathlib import Path

from apb_studio.corpus.models import Artifact, StepSpec
from apb_studio.corpus.workflow_cli import WorkflowContext
from apb_studio.workflows.artifacts import representation, result_path


def verify_step(context: WorkflowContext, converted: Path, fasta: Path) -> StepSpec:
    verified = result_path(context.output_dir, "fasta-checked", context.format)
    return StepSpec(
        name="verify-peptides",
        command=[
            str(context.tool("apb-fasta")), "verify-peptides",
            str(converted), str(fasta), "--output", str(verified),
        ],
        inputs=[
            Artifact(role="converted", path=converted, format=context.format),
            Artifact(role="fasta", path=fasta),
        ],
        outputs=[
            Artifact(role="fasta_verified", path=verified, format=context.format),
            representation(verified),
        ],
    )
```

The next step consumes `verified` as its input. Include `apb-fasta` in `TOOLS`. Declare `representation(path)` alongside each APB result the viewer should open. Use `result_path()` for a multilevel result and `single_level_result_path()` when the HDF5 output is one AnnData object.

## Resource tables

Studio looks for `workflow_tables/workflow_<name>.csv` and passes its path as `context.workflow_table`. If the table is absent, the context field is `None`. Set `WORKFLOW_TABLE` to a filename of the form `workflow_<name>.csv` or `workflow_<name>.tsv` to select another table.

This TSV excerpt is from `convert_no_param`. The workflow looks up `software_name` and passes the matched `software` value to `apb2 convert --software`.

```tsv
software_name	software
DIA-NN	DIA-NN
FragPipe (DIA-NN quant)	DIA-NN
```

```python
from apb_studio.corpus.tables import join_workflow
from apb_studio.corpus.workflow_cli import WorkflowContext

WORKFLOW_TABLE = "workflow_no_param.tsv"
WORKFLOW_COLUMNS = ("software_name", "software")


def mapped_software(context: WorkflowContext) -> str:
    table = context.workflow_table
    if table is None:
        raise ValueError(f"{WORKFLOW_TABLE} is required")

    row = join_workflow(
        context.dataset.model_dump(),
        table,
        on=("software_name",),
    )
    if tuple(row) != WORKFLOW_COLUMNS or not row["software"]:
        raise ValueError(f"{table} must have exactly {WORKFLOW_COLUMNS}")
    return row["software"]
```

`join_workflow()` requires a unique row for each key and raises on a missing match. The workflow checks its own header and required values. If a cell names a file, call `resolve_file(context.data_root, value)` so it resolves relative to the fixture data root.

For a shared table, set `WORKFLOW_TABLE` to the same filename in each module. The `proteobench_run` and `proteobench_pmultiqc` workflows share `workflow_proteobench.csv` and join by `module`. Its `result_performance` column, `true` or `false`, says whether apb-proteobench writes ProteoBench's intermediate for the module: `true` for the ion-level modules, `false` for `dda_peptidoform`, which scores at the `peptidoform` level.

A step may run Studio's own code: `intermediate_comparison` runs as `[sys.executable, "-m", "apb_studio.workflows.intermediate_comparison", …]`, needs no `TOOLS` entry, and, as a module in `workflows/` without the `workflow_` prefix, is already a Snakemake dependency.

## Choose a parameter-file policy

| Policy | Use when |
| --- | --- |
| `required_parameter_inputs` (default) | A workflow needs vendor parameters for every dataset |
| `optional_parameter_inputs` | The workflow accepts a mixture of datasets with and without parameters |
| `ignored_parameter_inputs` | The workflow uses a producer hint and leaves vendor parameter files out of its dependencies |

With parameters, APB2 receives the parameter-file software and the paths via `--params`. For a FragPipe workflow with DIA-NN quantification, this lets APB2 read the FragPipe settings and consider the declared quantifier. Without parameters, the conversion workflow supplies the result producer. APB2 selects the rule.

## Add a tool

For a tool Studio has never invoked, extend the package-internal `RunOptions` and `_EXECUTABLE_OPTIONS` in `corpus/cli.py`. The executable should have the same name as its installed distribution and support `--version`. Studio records the version and tracks the distribution as a scheduler dependency.

For a tool managed inside Studio's lock, add the distribution to the `samples` extra and update the dependency configuration and lockfile. For a tool kept in its own environment, make the executable available on `PATH`. See the [optional workflow tools](install.md#optional-workflow-tools) for the apb-export example.

## Check the workflow

```bash
uv run corpus workflows
uv run corpus run routine convert_example --no-force --dry-run
make check
```

The workflow list should show `convert_example` and `apb2`. A dry run verifies scheduling with the local fixture manifest. For a workflow going into the package, test its step declarations, file handoffs, and bad inputs. Update the workflow inventory expectations in `tests/test_corpus.py`.

## Selected combinations

See the [workflow reference](workflow-reference.md) for maintained corpus and workflow combinations, output formats, and the optional timing-file schema.
