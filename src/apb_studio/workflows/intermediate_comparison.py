"""Compare APB's ProteoBench intermediate with ProteoBench's own, one dataset at a time.

apb-proteobench writes ``result_performance.csv``, ProteoBench's intermediate, for a scored
dataset; every ProteoBench submission in the fixture store keeps ProteoBench's own copy beside
its input. The step joins the two on ``precursor ion``, with the dataset's fixed modifications
stripped from both keys, and records what differs in one JSON file the viewer shows. Run as
``python -m apb_studio.workflows.intermediate_comparison``.
"""

from __future__ import annotations

import argparse
import re
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Literal

import pandas as pd

from apb_studio.corpus.models import Artifact, Record, StepSpec
from apb_studio.corpus.search_settings import SearchParameterEvidence
from apb_studio.corpus.tables import resolve_file
from apb_studio.corpus.workflow_cli import WorkflowContext
from apb_studio.disk import atomic_write_text

RESULT_PERFORMANCE_NAME = "result_performance.csv"
"""ProteoBench's intermediate: APB's in the scoring output, ProteoBench's beside the input."""
COMPARISON_NAME = "intermediate_comparison.json"
KEY = "precursor ion"
"""The column both intermediates key their rows by."""
EXAMPLES = 20
"""How many precursors each example list keeps."""
MASS_TOLERANCE = 0.01
"""Daltons within which a mass-written modification is the fixed one."""
RELATIVE_TOLERANCE = 1e-6
ABSOLUTE_TOLERANCE = 1e-9
"""Two values closer than these, as ``numpy.isclose`` reads them, do not differ."""
_SITE = re.compile(r"([A-Z])\[([^\]]+)\]")
_FIXED = re.compile(r"^([A-Z])\[(.+)\]$")


class FixedModification(Record):
    """One residue modification the search fixed, as apb2 recorded it from the parameters."""

    residue: str
    name: str
    accession: str | None = None
    mass_delta: float | None = None


class SpeciesDisagreement(Record):
    precursor: str
    apb: str
    proteobench: str


class ColumnDifference(Record):
    """One numeric column both intermediates carry, over the precursors both hold."""

    column: str
    compared: int
    """Shared precursors with a value in both files."""
    differing: int
    median_abs_difference: float | None
    max_abs_difference: float | None
    precursor_at_max: str | None


class SpeciesDifference(Record):
    """A column whose difference is one value per species, reported once for that species.

    ``log2_empirical_median`` holds one value per species; ``epsilon_precision_median`` subtracts
    it from every row, so its difference is that one value too.
    """

    column: str
    species: str
    compared: int
    """The species' shared precursors with a value in both files."""
    apb: float
    """The column's median over those precursors: its value, where it holds one per species."""
    proteobench: float
    difference: float
    """APB minus ProteoBench, the same on each of those precursors."""


class IntermediateComparison(Record):
    format: Literal["apb-studio-intermediate-comparison"] = "apb-studio-intermediate-comparison"
    format_version: Literal[2] = 2
    apb_rows: int
    proteobench_rows: int
    apb_duplicates: int
    """Rows whose key, fixed modifications stripped, repeats an earlier row's; the first is kept."""
    proteobench_duplicates: int
    columns_only_apb: list[str]
    columns_only_proteobench: list[str]
    fixed_modifications: list[str]
    shared: int
    only_apb: int
    only_proteobench: int
    only_apb_examples: list[str]
    only_proteobench_examples: list[str]
    species_disagreements: int
    species_disagreement_examples: list[SpeciesDisagreement]
    columns: list[ColumnDifference]
    """Numeric columns whose difference varies within a species."""
    species_differences: list[SpeciesDifference]


def proteobench_intermediate(context: WorkflowContext) -> Path | None:
    """ProteoBench's intermediate beside the dataset's input, if the fixture store holds one."""
    source = resolve_file(context.data_root, context.dataset.input_file)
    folder = source if source.is_dir() else source.parent
    candidate = folder / RESULT_PERFORMANCE_NAME
    return candidate if candidate.is_file() else None


def comparison_step(
    context: WorkflowContext, apb: Path, proteobench: Path, representation: Path
) -> StepSpec:
    """Compare APB's intermediate with ProteoBench's, reading fixed mods from the sidecar."""
    output = context.output_dir / COMPARISON_NAME
    return StepSpec(
        name="compare-intermediate",
        command=[
            sys.executable,
            "-m",
            "apb_studio.workflows.intermediate_comparison",
            "--apb",
            str(apb),
            "--proteobench",
            str(proteobench),
            "--representation",
            str(representation),
            "--output",
            str(output),
        ],
        inputs=[
            Artifact(role="result_performance", path=apb),
            Artifact(role="proteobench_result_performance", path=proteobench),
            Artifact(role="representation", path=representation),
        ],
        outputs=[Artifact(role="intermediate_comparison", path=output)],
    )


def fixed_modifications(representation: Path) -> list[FixedModification]:
    """The residue modifications the search fixed, from the result's recorded parameters."""
    evidence = SearchParameterEvidence.model_validate_json(representation.read_text())
    record = evidence.root.apb.parse.provenance.search_parameters
    listed = record.parameters.get("fixed_mods") if record is not None else None
    found: list[FixedModification] = []
    for entry in listed if isinstance(listed, list) else []:
        if not isinstance(entry, dict):
            continue
        name = entry.get("name")
        site = _FIXED.match(name) if isinstance(name, str) else None
        if site is None:
            continue
        accession, mass = entry.get("accession"), entry.get("mass_delta")
        found.append(
            FixedModification(
                residue=site.group(1),
                name=site.group(2),
                accession=accession if isinstance(accession, str) else None,
                mass_delta=float(mass) if isinstance(mass, int | float) else None,
            )
        )
    return found


def strip_fixed(key: str, modifications: Sequence[FixedModification]) -> str:
    """The key without its fixed modifications, however a tool spells them.

    A bracket after a residue goes when it names a fixed modification of that residue, by name
    in any case, by accession, or by a mass within ``MASS_TOLERANCE``:
    ``C[Carbamidomethyl]``, ``C[carbamidomethyl]``, ``C[UNIMOD:4]`` and ``C[+57.021465]``.
    """

    def replace(match: re.Match[str]) -> str:
        residue, written = match.group(1), match.group(2)
        for modification in modifications:
            if modification.residue == residue and _names(modification, written):
                return residue
        return match.group(0)

    return _SITE.sub(replace, key)


def _names(modification: FixedModification, written: str) -> bool:
    if written.casefold() in {
        modification.name.casefold(),
        (modification.accession or "").casefold(),
    }:
        return True
    try:
        mass = float(written)
    except ValueError:
        return False
    return (
        modification.mass_delta is not None
        and abs(mass - modification.mass_delta) <= MASS_TOLERANCE
    )


def compare(
    apb: pd.DataFrame, proteobench: pd.DataFrame, modifications: Sequence[FixedModification]
) -> IntermediateComparison:
    """What differs between two intermediates, joined on their stripped ``precursor ion``."""
    for name, frame in (("APB", apb), ("ProteoBench", proteobench)):
        if KEY not in frame.columns:
            raise ValueError(f"{name}'s intermediate has no {KEY!r} column")
    apb_keyed, apb_duplicates = _keyed(apb, modifications)
    proteobench_keyed, proteobench_duplicates = _keyed(proteobench, modifications)
    shared = apb_keyed.index.intersection(proteobench_keyed.index)
    only_apb = apb_keyed.index.difference(proteobench_keyed.index)
    only_proteobench = proteobench_keyed.index.difference(apb_keyed.index)
    disagreements = _species(apb_keyed.loc[shared], proteobench_keyed.loc[shared])
    common = [column for column in proteobench.columns if column in apb.columns and column != KEY]
    species = (
        proteobench_keyed.loc[shared, "species"].fillna("").astype(str)
        if "species" in proteobench.columns
        else None
    )
    columns: list[ColumnDifference] = []
    species_differences: list[SpeciesDifference] = []
    for column in common:
        left = pd.to_numeric(apb_keyed.loc[shared, column], errors="coerce").astype(float)
        right = pd.to_numeric(proteobench_keyed.loc[shared, column], errors="coerce").astype(float)
        by_species = _species_differences(column, left, right, species)
        if by_species:
            species_differences.extend(by_species)
        elif (difference := _difference(column, left, right)) is not None:
            columns.append(difference)
    return IntermediateComparison(
        apb_rows=len(apb),
        proteobench_rows=len(proteobench),
        apb_duplicates=apb_duplicates,
        proteobench_duplicates=proteobench_duplicates,
        columns_only_apb=[column for column in apb.columns if column not in proteobench.columns],
        columns_only_proteobench=[
            column for column in proteobench.columns if column not in apb.columns
        ],
        fixed_modifications=[f"{item.residue}[{item.name}]" for item in modifications],
        shared=len(shared),
        only_apb=len(only_apb),
        only_proteobench=len(only_proteobench),
        only_apb_examples=sorted(only_apb)[:EXAMPLES],
        only_proteobench_examples=sorted(only_proteobench)[:EXAMPLES],
        species_disagreements=len(disagreements),
        species_disagreement_examples=disagreements[:EXAMPLES],
        columns=columns,
        species_differences=species_differences,
    )


def _keyed(
    frame: pd.DataFrame, modifications: Sequence[FixedModification]
) -> tuple[pd.DataFrame, int]:
    keys = pd.Series(
        [strip_fixed(str(key), modifications) for key in frame[KEY].to_list()], index=frame.index
    )
    duplicated = keys.duplicated()
    keyed = frame.loc[~duplicated.to_numpy()].copy()
    keyed.index = pd.Index(keys[~duplicated].to_list())
    return keyed, int(duplicated.sum())


def _species(apb: pd.DataFrame, proteobench: pd.DataFrame) -> list[SpeciesDisagreement]:
    if "species" not in apb.columns or "species" not in proteobench.columns:
        return []
    left = apb["species"].fillna("").astype(str)
    right = proteobench["species"].fillna("").astype(str)
    differ = left != right
    return [
        SpeciesDisagreement(precursor=str(key), apb=left[key], proteobench=right[key])
        for key in sorted(left.index[differ.to_numpy()])
    ]


def _species_differences(
    column: str, left: pd.Series, right: pd.Series, species: pd.Series | None
) -> list[SpeciesDifference]:
    """The column's one difference per species; empty where none differs or one varies."""
    if species is None:
        return []
    both = (left.notna() & right.notna()).to_numpy()
    gap = (left - right)[both]
    if (
        gap.empty
        or (gap.abs() <= ABSOLUTE_TOLERANCE + RELATIVE_TOLERANCE * right[both].abs()).all()
    ):
        return []
    found: list[SpeciesDifference] = []
    for name, group in gap.groupby(species[both], sort=True):
        spread = float(group.max() - group.min())
        if spread > ABSOLUTE_TOLERANCE + RELATIVE_TOLERANCE * float(group.abs().max()):
            return []
        rows = group.index
        found.append(
            SpeciesDifference(
                column=column,
                species=str(name),
                compared=len(group),
                apb=float(left.loc[rows].median()),
                proteobench=float(right.loc[rows].median()),
                difference=float(group.median()),
            )
        )
    return found


def _difference(column: str, left: pd.Series, right: pd.Series) -> ColumnDifference | None:
    """A numeric column's differences; ``None`` for a column neither file holds numbers in."""
    if left.isna().all() and right.isna().all():
        return None
    both = (left.notna() & right.notna()).to_numpy()
    gap = (left - right).abs()[both]
    if gap.empty:
        return ColumnDifference(
            column=column,
            compared=0,
            differing=0,
            median_abs_difference=None,
            max_abs_difference=None,
            precursor_at_max=None,
        )
    close = gap <= ABSOLUTE_TOLERANCE + RELATIVE_TOLERANCE * right[both].abs()
    return ColumnDifference(
        column=column,
        compared=int(both.sum()),
        differing=int((~close).sum()),
        median_abs_difference=float(gap.median()),
        max_abs_difference=float(gap.max()),
        precursor_at_max=str(gap.idxmax()),
    )


def main(argv: Sequence[str] | None = None) -> None:
    """Compare two intermediates and write the comparison JSON."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apb", type=Path, required=True)
    parser.add_argument("--proteobench", type=Path, required=True)
    parser.add_argument("--representation", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    arguments = parser.parse_args(argv)
    comparison = compare(
        pd.read_csv(arguments.apb),
        pd.read_csv(arguments.proteobench),
        fixed_modifications(arguments.representation),
    )
    atomic_write_text(arguments.output, comparison.model_dump_json(indent=2))


if __name__ == "__main__":
    main()
