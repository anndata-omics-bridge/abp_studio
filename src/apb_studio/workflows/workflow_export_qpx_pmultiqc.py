"""QPX tables and their pMultiQC report: apb2 converts, then apb-pmultiqc exports and reports.

apb-pmultiqc reads stored APB results only, so apb2 converts the vendor files first. It runs
from its own environment, like apb-export. It writes ``data.qpx``, the report and its
diagnostics into a folder it creates and refuses to reuse, so the step declares only the folder.
"""

from __future__ import annotations

from apb_studio.corpus.models import Artifact, StepSpec
from apb_studio.corpus.parameters import optional_parameter_inputs
from apb_studio.corpus.workflow_cli import WorkflowContext, main
from apb_studio.workflows.conversion import conversion_step

TOOLS = ("apb2", "apb-pmultiqc")
PARAMETER_INPUTS = optional_parameter_inputs


def steps(context: WorkflowContext) -> list[StepSpec]:
    """Convert every compatible level, then write QPX and the pMultiQC report from the result."""
    convert = conversion_step(context)
    result = next(artifact for artifact in convert.outputs if artifact.role == "result")
    report_dir = context.output_dir / "qpx_pmultiqc"
    report = StepSpec(
        name="pmultiqc",
        command=[str(context.tool("apb-pmultiqc")), str(result.path), str(report_dir)],
        inputs=[result.model_copy()],
        outputs=[Artifact(role="qpx_pmultiqc", path=report_dir)],
    )
    return [convert, report]


if __name__ == "__main__":
    main("export_qpx_pmultiqc", steps)
