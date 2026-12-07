# Zenodo datasets

Open a record to browse and download its files on Zenodo. The Fixture Manager downloads the six records configured in `config/zenodo.toml`. `uv run fixture download all` fetches all configured Zenodo and ProteoBench fixtures. For a smaller download, use the command for the corpus you want. The mzTab test collection is available by manual download.

| Zenodo record | Acquire | Corpus | Workflows |
| --- | --- | --- | --- |
| [MaxQuant entrapment](https://doi.org/10.5281/zenodo.23150735) | `uv run fixture download routine` | `routine` | any conversion workflow |
| [directLFQ mirror](https://doi.org/10.5281/zenodo.23168773) | `uv run fixture download directlfq` | `directlfq` | `convert_no_param` |
| [MSstats+ DIA reports](https://doi.org/10.5281/zenodo.23615038) | `uv run fixture download msstats_plus` | `msstats_plus` | `convert_no_param` |
| [APB quantification examples](https://doi.org/10.5281/zenodo.24418695) | `uv run fixture download apb_examples` | `apb_examples`, also `routine` for MetaMorpheus | conversion with MaxQuant `mqpar.xml` or parameter-free MetaMorpheus input |
| [FragPipe TMT PSMs](https://doi.org/10.5281/zenodo.15879865) | `uv run fixture download fragpipe_tmt` | `fragpipe_tmt` | conversion with `fragpipe.workflow` once APB2 has a FragPipe TMT rule |
| [FragPipe TMT outputs from PRIDE](https://doi.org/10.5281/zenodo.24419700) | `uv run fixture download fragpipe_pride` | `fragpipe_pride` | as `fragpipe_tmt`, with `convert_no_param` for inputs without `fragpipe.workflow` |
| [mzTab and mzTab-M test files](#mztab-and-mztab-m-test-files) | [Browse all 73 datasets on Zenodo](https://zenodo.org/records/24420575#description) | — | integration pending |

## APB quantitative proteomics example datasets

The shared [Zenodo record 24418695](https://doi.org/10.5281/zenodo.24418695) (version 4, Apache-2.0; version 2 was 23737139, version 1 23691153, version 3 was deleted) holds complete software outputs from different studies, one zip per dataset, `<dataset>.zip` holding `<dataset>/`. Version 4 adds two ProteoBench DIA ZenoTOF submissions that ProteoBench's catalog no longer lists, `proteobench_zenotof_alphadia_0d6d0437` (AlphaDIA 1.12.2) and `proteobench_zenotof_diann_51d66907` (DIA-NN 2.1.0), unchanged. Each dataset keeps its own source, software versions, licence and checksums. New additions require a new published version and an explicit configuration pin update; the directLFQ and MSstats+ records retain their study-specific scope.

The first entry, `zenodo/apb_examples/metamorpheus_ionstar`, is the complete IonStar table from the MetaMorpheus 1.0.7alpha → standalone FlashLFQ 1.3alpha workflow of the [PIP-ECHO study](https://doi.org/10.1021/acs.jproteome.5c00065), mirrored from PRIDE PXD057758 (original experiment PXD003881). It has 798,879 rows, 26 columns, 20 runs and 255,817,791 uncompressed bytes. Gzip is the only change to the table: no feature or condition filtering, row reordering, intensity scaling or imputation. Original data are CC0.

The dataset includes matching FlashLFQ settings, the original public SDRF, a separately identified analysis SDRF for all five groups of four technical replicate runs, and provenance. The analysis SDRF projects the actual spike-in level because the current pMultiQC reader otherwise interprets technical replicate IDs as conditions; full original annotations and IDs remain available. FlashLFQ settings are a companion file, not a MetaMorpheus search parameter, so the manifest has no vendor parameter file. No ProteoBench module or benchmark FASTA is assigned. It is selected in `apb_examples` and `routine`, but not in the ProteoBench scoring corpora.

Version 2 adds `maxquant_dda_qexactive` and `maxquant_dda_astral`: complete MaxQuant 2.0.1.0 searches run at FGCZ on the ProteoBench DDA samples, Q Exactive HF-X (PRIDE PXD028735) and 15-min Orbitrap Astral, six runs each. Each folder holds `evidence.txt`, `modificationSpecificPeptides.txt`, `peptides.txt` and `proteinGroups.txt`, the `mqpar.xml`, MaxQuant's `parameters.txt` and `summary.txt`, the search FASTA and provenance. Every raw file is its own experiment, so all four levels share samples and the folder is one APB run. The modules `dda_qexactive` and `dda_astral` assign the HYE FASTA, which holds the same proteins as the search FASTA. Both are selected in `apb_examples` only.

Each dataset lands MD5-verified in `test_data_download/zenodo/<record>/<dataset>/`, with its tables kept gzipped and only the parameter file decompressed, or, with `--no-gzip`, fully decompressed, and gets a `downloads.csv` row keyed `zenodo/<record>/<dataset>`, the key a corpus file lists. A dataset of related tables names its folder as input; APB reads the tables inside by their MaxQuant names. A dataset without a parameter file has an empty `vendor_parameter_file_paths`, which workflows reading vendor parameters refuse; one with several, as a quantms submission's `param_0` and `param_1`, lists them `;`-separated.

## FragPipe TMT PSM tables

FragPipe TMT `psm.tsv` files from the prophosqua example archive, version 2, which adds an FGCZ QC run to the Maculins et al. outputs (eLife 2021, doi:10.7554/eLife.62320).

- DOI: [10.5281/zenodo.15879865](https://doi.org/10.5281/zenodo.15879865) (version 2, CC-BY-4.0); version 1 was 15850771
- Layout: one zip, `PTM_experiment_FP_22_Maculins_and_QC.zip`, holding the study under `PTM_example/`; each dataset stores its members from it
- Per dataset: `psm.tsv`, `fragpipe.workflow`, the search FASTA

| Dataset | FragPipe | Channels | Channel columns |
| --- | --- | --- | --- |
| `maculins_p1` | 22.0 | 11, TMT16 plex 1 | sample names after `Mapped Proteins` |
| `maculins_p2` | 22.0 | 11, TMT16 plex 2 | sample names after `Mapped Proteins` |
| `qcmini` | 19.0 | 18, TMTpro, Arabidopsis QC | `QCmini_<tag>` after `Quan Usage` |

## FragPipe TMT outputs from PRIDE

FragPipe TMT search outputs from 17 PRIDE projects (CC0), FragPipe 19.0 to 24.0, collected on 13 November 2026 to cover the `psm.tsv` layouts a FragPipe TMT rule must read. Four sets carry PTM or terminomics data: phospho (PXD068522), O-GlcNAc (PXD073249) and N-terminomics (PXD051470, PXD057760).

- DOI: [10.5281/zenodo.24419700](https://doi.org/10.5281/zenodo.24419700), CC0
- Record: 19 zips, one per deposit; PXD066159 is three experiments on two FragPipe versions, so three zips
- Zip name: `fragpipe-<version>_<TMT>-<data type>_pride-<accession>[-<experiment>]`, holding `<name>/` with the PRIDE files unchanged plus `provenance.json`
- Studio: one dataset per `psm.tsv`, 37 in all, named `<zip name>[_<psm label>]`; each stores its psm table, workflow and annotation under PRIDE names; ion, peptide and protein tables, logs and FASTA stay in the zip
- Staging: `zenodo_staging/fragpipe_pride/`; `DESCRIPTION.md` there describes every zip; `prepare.py` packed them, `deposit.py` uploads, `studio_config.py` writes this record's `zenodo.toml` block and `corpuses/fragpipe_pride.csv`

| Zip | FragPipe | TMT | Data type | psm tables | Workflow |
| --- | --- | --- | --- | --- | --- |
| `fragpipe-19.0_tmtpro16-chemoproteomics_pride-PXD085647` | 19.0 | TMTpro 16 | chemoproteomics | 1 | yes |
| `fragpipe-20.0_tmt10-tpp-nterm_pride-PXD057760` | 20.0 | TMT 10 | thermal proteome profiling, whole proteome and TAILS N-terminome | 4 | yes |
| `fragpipe-21.0_tmtpro16-proteome_pride-PXD080009` | 21.0 | TMTpro 16 | proteome | 1 | – |
| `fragpipe-21.1_tmtpro16-nterm_pride-PXD051470` | 21.1 | TMTpro 16 | N-terminomics | 1 | yes |
| `fragpipe-21.1_tmtpro16-proximity_pride-PXD066159-P3190` | 21.1 | TMTpro 16 | proximity labelling (BioID) | 1 | yes |
| `fragpipe-21.1_tmt10-proximity_pride-PXD066159-P3754` | 21.1 | TMT 10 | proximity labelling (BioID) | 1 | yes |
| `fragpipe-21.1_tmtpro16-proximity_pride-PXD072359` | 21.1 | TMTpro 16 | proximity labelling (BioID2) | 4 | yes |
| `fragpipe-22.0_tmt6-proteome_pride-PXD066092` | 22.0 | TMT 6 | proteome | 2 | – |
| `fragpipe-22.0_tmt10-proteome_pride-PXD086067` | 22.0 | TMT 10 | proteome | 1 | yes |
| `fragpipe-22.1-build02_tmt6-proximity_pride-PXD066159-P3872` | 22.1-build02 | TMT 6 | proximity labelling (BioID) | 1 | yes |
| `fragpipe-22.1-build02_tmtpro16-proteome_pride-PXD073713` | 22.1-build02 | TMTpro 16 | proteome | 2 | yes |
| `fragpipe-23.0_tmtpro16-phospho_pride-PXD068522` | 23.0 | TMTpro 16 | phosphoproteomics (pY and pST enrichments) | 2 | – |
| `fragpipe-23.0_tmt10-proteome_pride-PXD073367` | 23.0 | TMT 10 | proteome | 1 | – |
| `fragpipe-23.0_tmtpro16-psilac_pride-PXD073468` | 23.0 | TMTpro 16 | dynamic SILAC with TMT | 2 | – |
| `fragpipe-23.0_tmtpro16-interactome_pride-PXD076034` | 23.0 | TMTpro 16 | interactome (affinity purification) | 1 | yes |
| `fragpipe-24.0_tmt6-oglcnac_pride-PXD073249` | 24.0 | TMT 6 | O-GlcNAc glycoproteomics | 1 | – |
| `fragpipe-24.0_tmtpro16-proteome_pride-PXD083454` | 24.0 | TMTpro 16 | proteome | 1 | yes |
| `fragpipe-unknown_tmt6-apms_pride-PXD028110` | unknown | TMT 6 | affinity purification (AP-MS) | 8 | – |
| `fragpipe-unknown_tmt10-proximity_pride-PXD033764` | unknown | TMT 10 | proximity labelling (APEX2, HRP) | 2 | – |

`psm.tsv` layouts; the channel columns follow the TMT extraction tool and input format, not only the FragPipe version:

| Layout | Channel columns | Seen with |
| --- | --- | --- |
| A0 | bare names after `Is Used`, `Purity`; `PeptideProphet Probability` | FragPipe 17 or older (inferred) |
| A | bare names after `Quan Usage` | Philosopher extraction, 19.0–22.1 |
| A′ | `Intensity <sample>` after `Quan Usage`; `Qvalue`, `Is Decoy`, `Is Contaminant` | Philosopher extraction, 23.0–24.0 |
| B | bare names after `Mapped Proteins`, no `Quan Usage` | IonQuant extraction, 21.0–22.0 |
| C | `Intensity <sample>`, `Resolution <sample>`, `SNR <sample>`, trace columns | IonQuant on Thermo raw, 23+ |
| C′ | `Intensity <sample>` only, trace columns | 22.1–24.0, mzML input among others |

In every layout the bare `Intensity` column is the MS1 precursor intensity, not a channel.

Limits for APB:

- No workflow file in 8 zips (19 datasets): those run only with `convert_no_param`
- PXD083454's `24.0-build27` workflow lacks the version line; its log names 24.0
- Not mirrored: 12 MassIVE and 1 jPOST FragPipe sets, 10.7 GB, whose licences are unchecked

## mzTab and mzTab-M test files

The collection contains 73 datasets and 164 files from public repositories, covering proteomics mzTab and metabolomics mzTab-M. The record description lists every dataset with its source, producer version, and licence. Browse the [full dataset inventory on Zenodo](https://zenodo.org/records/24420575#description) or download the [inventory as Markdown](https://zenodo.org/records/24420575/files/DESCRIPTION.md?download=1).

Each archive groups files by producer, version, and dataset. Its `datasets.tsv` records provenance and its `files.tsv` lists individual files, sizes, and SHA-256 checksums. Download the archives directly from Zenodo while Studio integration is pending.

| Zip | Content | Datasets | Files | Size |
| --- | --- | --- | --- | --- |
| [mztab.zip](https://zenodo.org/records/24420575/files/mztab.zip?download=1) | mzTab 1.0 proteomics (PRT, PEP, PSM), pre-1.0 drafts; MaxQuant, OpenMS, Proteome Discoverer, Scaffold, DIA-NN, Mascot, PIA, PRIDE converter and others | 36 | 71 | 223 MB |
| [mztab-m.zip](https://zenodo.org/records/24420575/files/mztab-m.zip?download=1) | mzTab-M 2.x and mzTab 1.0 with an SML section; MS-DIAL, MZmine, LDA, OpenMS, SIRIUS, MsIO, RmzTabM and others, MTBLS14508 alone 1.46 GB unpacked | 37 | 93 | 600 MB |

Limits:

- Left out: 13 datasets and one file whose source states no licence, mostly from the HUPO-PSI/mzTab repository; they remain in the local collection
- Wiring it as packed: the Fixture Manager fetches a dataset's zip once per dataset, so 73 datasets from two type-wide zips would download about 30 GB; it needs to fetch each zip once per run first

## ProteoBench entrapment DIA — MaxQuant 2.8.1.0 related tables

The only complete set of related MaxQuant tables available to Studio. ProteoBench submissions carry one peptidoform-ion-level table, except MSAngel's workbook, whose "Protein sets" sheet APB joins onto its ion sheet; MaxQuant's multi-table joins (peptide, peptidoform and protein levels joined to the ion level) are otherwise exercised only by synthetic unit-test tables.

- DOI: [10.5281/zenodo.23150735](https://doi.org/10.5281/zenodo.23150735)
- Tables: `evidence.txt`, `modificationSpecificPeptides.txt`, `peptides.txt`, `proteinGroups.txt`
- Also included: `mqpar.xml` (the copy MaxQuant wrote to `txt/`), `sdrf.tsv`
- Layout: gzipped, original MaxQuant names; `manifest.tsv` carries sizes, MD5 and SHA-256
- Size: 32 MB gzipped, 136 MB uncompressed
- Search: MaxQuant 2.8.1.0 MaxDIA, three Astral DIA runs (`LFQ_Astral_DIA_15min_50ng_Human_01`–`03`)
- FASTA: `ProteoBenchFASTA_Entrapment_Human_with_contaminants_entrapment_pep.fasta`, already in the fixture store for module `entrapment_dia_astral`
- Provenance: produced by the ProteoBench team for the entrapment module; verbatim mirror, not an official ProteoBench release
- Limit: the FASTA is peptide-level, so every protein group holds exactly one peptide; the record exercises reading related tables, not peptide-to-protein fan-out

## directLFQ benchmark datasets — raw search-engine exports (mirror)

The raw inputs of the directLFQ paper's benchmarks (Ammar et al., Mol Cell Proteomics 22:100581, 2023), mirrored from MPI Biochemistry datashare links that carry no DOI.

- DOI: [10.5281/zenodo.23168773](https://doi.org/10.5281/zenodo.23168773) (version 2); concept DOI 10.5281/zenodo.22301507
- Size: 19 tables, 6.95 GB gzipped, 38.0 GB uncompressed
- Version 2 adds `proteinGroups.txt` for BoxCar, Kuster200 and the yeast interactome
- Layout: original archive path flattened with `__` as separator; `manifest.tsv` maps each file to its original path with checksums
- Companion repository: [extend_directflq_benchmark](https://github.com/wolski/extend_directflq_benchmark), whose `BENCHMARKS.md` maps datasets to the paper's figures

Contents:

- MaxQuant `evidence.txt`, `peptides.txt` and `proteinGroups.txt`: BoxCar (PXD006109), Kuster 200 HeLa replicates (PXD015087), yeast interactome (1,622 timsTOF runs)
- MaxQuant `evidence.txt` and `peptides.txt` only: Kuster tissue (PXD010154); its archive has no protein table
- Not fetched since 23 October 2026: the yeast interactome. Its timsTOF `evidence.txt` leaves `Modified sequence` empty on all 8,568,474 match-between-runs rows, so apb2 refuses it
- Spectronaut / DIA-NN reports: LargeFC (main, SN15 re-run, DIA-NN re-run), Charité DIA-NN, iq long-format example
- `quicktests`: three shortened DIA-NN, MaxQuant and Spectronaut inputs

Limits for APB:

- No parameter files: conversion needs `--software`, as in the `convert_no_param` workflow
- Fractionated Kuster tissue: `evidence.txt` (324 raw files) and `peptides.txt` (9 experiments) have different samples, which APB writes to separate results; the corpus therefore runs them as two datasets, `kuster_tissue_data_evidence` and `kuster_tissue_data_peptides`

## MSstats+ DIA reports — Spectronaut and DIA-NN (mirror)

The largest inputs Studio has: 7 to 42 GB and up to 65 million rows per table. They are the reports of the MSstats+ paper (Kohler et al., Nature Communications 2026, doi:10.1038/s41467-026-78591-w), mirrored from MassIVE reanalysis RMSV000000701, with TPCPA's native report from PRIDE PXD054790, where two of them sit only inside tar archives.

- DOI: [10.5281/zenodo.23615038](https://doi.org/10.5281/zenodo.23615038)
- Size: 19 files, 21.9 GB as stored, 99.7 GB uncompressed
- Layout: MassIVE path flattened with `__`, spaces as `_`; text gzipped, Parquet as deposited; `manifest.tsv` carries MassIVE paths and checksums
- Staging scripts: `zenodo_msstats_plus/` in [extend_directflq_benchmark](https://github.com/wolski/extend_directflq_benchmark)

| Dataset | Software | Input | Rows | Runs | Uncompressed |
| --- | --- | --- | --- | --- | --- |
| K562_Spectronaut | Spectronaut | fragment-level `Report.tsv` | 27,815,940 | 45 | 22.8 GB |
| CSF_Spectronaut | Spectronaut | fragment-level `Report.tsv` | 8,840,227 | 47 | 7.4 GB |
| K562_DIANN | DIA-NN 2 | `report.parquet` | 3,040,701 | 40 | 0.6 GB |
| CSF_DIANN | DIA-NN 2 | `report.parquet` | 673,791 | 40 | 0.1 GB |
| Mix_of_Proteome | Spectronaut | fragment-level report | 29,823,948 | 18 | 26.7 GB |
| TPCPA | DIA-NN 1.8 | `diann-report.tsv` | 65,208,190 | 1,236 | 42.1 GB |

The three Spectronaut reports name no version, and no parameter file comes with them. Their 61-column fragment-level export shares 16 columns with the ProteoBench Spectronaut 19 reports and lacks `E.Errors`, `EG.ModifiedPeptide` and `FG.Qvalue`, so APB reads them with its Spectronaut 15 rule.

Each dataset also stores its sample annotation (`*_annotation.csv`, TPCPA's five annotation files, the mixture's `idmapping.tsv`); APB does not read them. The DIA-NN datasets keep `report.pg_matrix.tsv` beside the Parquet report.

Limits for APB:

- No parameter files: conversion needs `--software`, as in the `convert_no_param` workflow
- Size: a single conversion reads up to 42 GB of text; run the corpus one dataset at a time with `--cores 1`
- TPCPA is the native DIA-NN 1.8 report from PRIDE PXD054790; the MSstats+ authors' corrected copy in MassIVE ends in a truncated row. apb2 does not yet convert it on a 48 GiB machine: the OS kills it in `parse.decompose` at every level
