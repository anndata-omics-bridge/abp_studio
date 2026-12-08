"""One in-memory ``apb-proteobench run quant`` call: the scored result and its scores JSON."""

from __future__ import annotations

from apb_studio.corpus.models import Artifact, StepSpec
from apb_studio.corpus.parameters import required_parameter_inputs
from apb_studio.corpus.tables import resolve_file, resolve_secondary_inputs
from apb_studio.corpus.workflow_cli import WorkflowContext
from apb_studio.workflows.artifacts import representation, result_path, single_level_result_path
from apb_studio.workflows.intermediate_comparison import (
    RESULT_PERFORMANCE_NAME,
    comparison_step,
    proteobench_intermediate,
)
from apb_studio.workflows.software import parameter_software

SCORES_NAME = "scores.json"
"""The ProteoBench datapoint JSON each scoring workflow writes beside its result."""
EXPORT_DIR = "proteobench-export"
"""The folder ``--result-performance`` writes ProteoBench's intermediate and datapoint into."""


def run_quant_step(
    context: WorkflowContext,
    fasta: str,
    level: str | None = None,
    layer: str | None = None,
    proteins: str | None = None,
    result_performance: bool = False,
) -> StepSpec:
    """Score one module in memory; persist the selected APB2 format and the scores JSON.

    ``level`` and ``layer`` default to every compatible level and the APB primary layer;
    ``proteins`` to apb-proteobench's default, the FASTA proteins matching the peptide.
    ``result_performance`` also writes ProteoBench's intermediate into ``EXPORT_DIR``.
    """
    dataset = context.dataset
    source = resolve_file(context.data_root, dataset.input_file)
    secondary_inputs = resolve_secondary_inputs(context.data_root, dataset.input_file)
    vendor_source = source.parent if secondary_inputs else source
    parameters = required_parameter_inputs(context.data_root, dataset)
    fasta_path = resolve_file(context.data_root, fasta)
    output = single_level_result_path if level is not None else result_path
    scored = output(context.output_dir, "scored", context.format)
    scores = context.output_dir / SCORES_NAME
    timings_dir = context.output_dir / "timings"
    export = context.output_dir / EXPORT_DIR
    intermediate = (
        ["--result-performance", str(export / RESULT_PERFORMANCE_NAME)]
        if result_performance
        else []
    )
    selection = [
        *(["--level", level] if level is not None else []),
        *(["--layer", layer] if layer is not None else []),
        *(["--proteins", proteins] if proteins is not None else []),
    ]
    return StepSpec(
        name="run",
        command=[
            str(context.tool("apb-proteobench")),
            "run",
            "quant",
            str(vendor_source),
            str(fasta_path),
            *[argument for path in parameters for argument in ("--params", str(path))],
            "--software",
            parameter_software(dataset.software_name),
            "--module",
            dataset.module,
            *selection,
            "--output",
            str(scored),
            "--scores",
            str(scores),
            *intermediate,
            "--timings-dir",
            str(timings_dir),
        ],
        inputs=[
            Artifact(role="vendor_table", path=source),
            *[Artifact(role="vendor_secondary", path=secondary) for secondary in secondary_inputs],
            *[Artifact(role="vendor_parameter_file", path=path) for path in parameters],
            Artifact(role="fasta", path=fasta_path),
        ],
        outputs=[
            Artifact(role="result", path=scored, format=context.format),
            representation(scored),
            Artifact(role="proteobench_scores", path=scores),
            *([Artifact(role="proteobench_export", path=export)] if result_performance else []),
            Artifact(role="tool_timings", path=timings_dir / "apb2.convert.timings.json"),
            Artifact(
                role="tool_timings",
                path=timings_dir / "apb-fasta.verify-peptides.timings.json",
            ),
            Artifact(
                role="tool_timings",
                path=timings_dir / "apb-proteobench.benchmark.timings.json",
            ),
        ],
    )


def scoring_steps(
    context: WorkflowContext, workflow: dict[str, str], proteins: str | None = None
) -> list[StepSpec]:
    """Score one dataset; where the module's table row asks, compare the intermediates too.

    The row's ``result_performance`` is ``true`` for a module apb-proteobench writes
    ProteoBench's intermediate for, its ion-level modules. The comparison runs when the fixture
    store also holds ProteoBench's intermediate beside the input.
    """
    flag = workflow["result_performance"]
    if flag not in ("true", "false"):
        raise ValueError(f"result_performance must be true or false, not {flag!r}")
    writes = flag == "true"
    run = run_quant_step(context, workflow["fasta"], proteins=proteins, result_performance=writes)
    reference = proteobench_intermediate(context) if writes else None
    if reference is None:
        return [run]
    sidecar = next(artifact.path for artifact in run.outputs if artifact.role == "representation")
    apb = context.output_dir / EXPORT_DIR / RESULT_PERFORMANCE_NAME
    return [run, comparison_step(context, apb, reference, sidecar)]
