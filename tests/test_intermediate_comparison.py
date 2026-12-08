"""Comparing APB's ProteoBench intermediate with ProteoBench's own."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd
import pytest

from apb_studio.workflows.intermediate_comparison import (
    FixedModification,
    IntermediateComparison,
    compare,
    fixed_modifications,
    main,
    strip_fixed,
)

CARBAMIDOMETHYL = FixedModification(
    residue="C", name="Carbamidomethyl", accession="UNIMOD:4", mass_delta=57.021464
)


def _sidecar(path: Path, fixed: list[dict[str, object]]) -> Path:
    path.write_text(
        json.dumps({
            "format": "apb2-result-representation",
            "format_version": "7",
            "root": {
                "apb": {
                    "parse": {
                        "provenance": {"search_parameters": {"parameters": {"fixed_mods": fixed}}}
                    }
                }
            },
        })
    )
    return path


@pytest.mark.parametrize(
    "written",
    ["C[Carbamidomethyl]", "C[carbamidomethyl]", "C[UNIMOD:4]", "C[+57.021465]", "C[57.02]"],
)
def test_a_fixed_modification_goes_however_it_is_spelled(written: str) -> None:
    assert strip_fixed(f"PEP{written}TIDEK/2", [CARBAMIDOMETHYL]) == "PEPCTIDEK/2"


def test_variable_and_other_residue_modifications_stay() -> None:
    key = "M[Oxidation]PEPS[Carbamidomethyl]C[+15.995]K/3"

    assert strip_fixed(key, [CARBAMIDOMETHYL]) == key


def test_the_sidecar_names_the_residue_modifications_the_search_fixed(tmp_path: Path) -> None:
    sidecar = _sidecar(
        tmp_path / "scored.h5ad.apb.json",
        [
            {"name": "C[Carbamidomethyl]", "accession": "UNIMOD:4", "mass_delta": 57.021464},
            {"name": "Protein N-term[Acetyl]", "accession": "UNIMOD:1", "mass_delta": 42.010565},
        ],
    )

    assert fixed_modifications(sidecar) == [CARBAMIDOMETHYL]


def test_the_comparison_joins_on_the_stripped_key() -> None:
    apb = pd.DataFrame({
        "precursor ion": ["AC/2", "DE/2", "FG/2"],
        "species": ["HUMAN", "YEAST", "ECOLI"],
        "log2_A_vs_B": [0.0, 1.0, -2.0],
        "run_A": [1.0, 2.0, 3.0],
    })
    proteobench = pd.DataFrame({
        "precursor ion": ["AC[Carbamidomethyl]/2", "DE/2", "HI/2"],
        "species": ["HUMAN", "HUMAN", "ECOLI"],
        "log2_A_vs_B": [0.0, 1.5, -2.0],
        "run_A Intensity": [1.0, 2.0, 3.0],
    })

    result = compare(apb, proteobench, [CARBAMIDOMETHYL])

    assert (result.shared, result.only_apb, result.only_proteobench) == (2, 1, 1)
    assert (result.only_apb_examples, result.only_proteobench_examples) == (["FG/2"], ["HI/2"])
    assert result.species_disagreements == 1
    assert result.species_disagreement_examples[0].precursor == "DE/2"
    assert (result.columns_only_apb, result.columns_only_proteobench) == (
        ["run_A"],
        ["run_A Intensity"],
    )
    (ratio,) = [column for column in result.columns if column.column == "log2_A_vs_B"]
    assert (ratio.compared, ratio.differing, ratio.max_abs_difference) == (2, 1, 0.5)
    assert ratio.precursor_at_max == "DE/2"
    assert [column.column for column in result.columns] == ["log2_A_vs_B"], "species is text"


def test_a_column_differing_by_one_value_per_species_is_reported_once_per_species() -> None:
    keys = ["AA/2", "CC/2", "DD/2", "EE/2"]
    species = ["HUMAN", "HUMAN", "YEAST", "YEAST"]
    ratio = [0.1, -0.1, 1.2, 0.8]
    apb = pd.DataFrame({
        "precursor ion": keys,
        "species": species,
        "log2_A_vs_B": ratio,
        "log2_empirical_median": [0.0, 0.0, 1.0, 1.0],
        "epsilon_precision_median": [0.1, -0.1, 0.2, -0.2],
    })
    proteobench = pd.DataFrame({
        "precursor ion": keys,
        "species": species,
        "log2_A_vs_B": ratio,
        "log2_empirical_median": [0.0, 0.0, 0.5, 0.5],
        "epsilon_precision_median": [0.1, -0.1, 0.7, 0.3],
    })

    result = compare(apb, proteobench, [])

    assert [(column.column, column.differing) for column in result.columns] == [("log2_A_vs_B", 0)]
    assert [
        (item.column, item.species, item.compared, item.apb, item.proteobench, item.difference)
        for item in result.species_differences
    ] == [
        ("log2_empirical_median", "HUMAN", 2, 0.0, 0.0, 0.0),
        ("log2_empirical_median", "YEAST", 2, 1.0, 0.5, 0.5),
        ("epsilon_precision_median", "HUMAN", 2, 0.0, 0.0, 0.0),
        ("epsilon_precision_median", "YEAST", 2, 0.0, 0.5, -0.5),
    ]


def test_a_repeated_stripped_key_keeps_its_first_row() -> None:
    apb = pd.DataFrame({"precursor ion": ["AC/2"], "log2_A_vs_B": [1.0]})
    proteobench = pd.DataFrame({
        "precursor ion": ["AC[Carbamidomethyl]/2", "AC/2"],
        "log2_A_vs_B": [1.0, 9.0],
    })

    result = compare(apb, proteobench, [CARBAMIDOMETHYL])

    assert (result.proteobench_duplicates, result.shared) == (1, 1)
    assert result.columns[0].differing == 0


def test_an_intermediate_without_precursor_ions_is_refused() -> None:
    peptidoform = pd.DataFrame({"peptidoform": ["AC"]})

    with pytest.raises(ValueError, match="precursor ion"):
        compare(peptidoform, peptidoform, [])


def test_the_command_writes_the_comparison(tmp_path: Path) -> None:
    pd.DataFrame({"precursor ion": ["AC/2"], "species": ["HUMAN"]}).to_csv(
        tmp_path / "apb.csv", index=False
    )
    pd.DataFrame({"precursor ion": ["AC[+57.021]/2"], "species": ["HUMAN"]}).to_csv(
        tmp_path / "proteobench.csv", index=False
    )
    sidecar = _sidecar(
        tmp_path / "scored.h5ad.apb.json",
        [{"name": "C[Carbamidomethyl]", "accession": "UNIMOD:4", "mass_delta": 57.021464}],
    )
    output = tmp_path / "intermediate_comparison.json"

    main([
        "--apb",
        str(tmp_path / "apb.csv"),
        "--proteobench",
        str(tmp_path / "proteobench.csv"),
        "--representation",
        str(sidecar),
        "--output",
        str(output),
    ])

    written = IntermediateComparison.model_validate_json(output.read_text())
    assert (written.shared, written.fixed_modifications) == (1, ["C[Carbamidomethyl]"])
