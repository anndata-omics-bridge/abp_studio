"""ProteoPy's AnnData: APB2's peptidoform_ion level, then its protein level.

apb-export converts and exports in one call, from its own environment. Both files go into the
dataset's output folder. The ion export runs first: ion-only vendors have no protein level, so
their protein export fails, and a failed step skips the steps after it.
"""

from __future__ import annotations

from apb_studio.corpus.models import StepSpec
from apb_studio.corpus.parameters import optional_parameter_inputs
from apb_studio.corpus.workflow_cli import WorkflowContext, main
from apb_studio.workflows.export import TOOL, export_step

TOOLS = (TOOL,)
PARAMETER_INPUTS = optional_parameter_inputs


def steps(context: WorkflowContext) -> list[StepSpec]:
    """Two exports of the dataset for ProteoPy: ions, then proteins."""
    return [export_step(context, "proteopy_ion"), export_step(context, "proteopy")]


if __name__ == "__main__":
    main("export_proteopy", steps)
