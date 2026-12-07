"""ProteoPy's AnnData: one apb-export call writes ``proteopy.h5ads``, one ``.h5ad`` per level
the input has, ``protein.h5ad`` and ``peptide.h5ad`` (APB2's peptidoform_ion level); an ion-only
input gets the peptide file alone.
"""

from __future__ import annotations

from apb_studio.corpus.models import StepSpec
from apb_studio.corpus.parameters import optional_parameter_inputs
from apb_studio.corpus.workflow_cli import WorkflowContext, main
from apb_studio.workflows.export import TOOL, export_step

TOOLS = (TOOL,)
PARAMETER_INPUTS = optional_parameter_inputs


def steps(context: WorkflowContext) -> list[StepSpec]:
    """One export of the dataset for ProteoPy, every level it has."""
    return [export_step(context, "proteopy")]


if __name__ == "__main__":
    main("export_proteopy", steps)
