# APB Studio

APB Studio runs the AnnData Proteomics Bridge on real proteomics datasets. The Fixture Manager acquires vendor results from ProteoBench and Zenodo. The Corpus Runner runs conversion, scoring, and other workflows over selected datasets and records what happened. See the [APB2 documentation](https://anndata-omics-bridge.github.io/apb2/) for supported formats and conversion.

## Browse online

- Inspect converted data, benchmark scores, and run diagnostics in the [Corpus viewer](https://apps-dev.bfabric.org/proteobridge/apb-studio/)
- See how APB2 parses vendor tables in the [Rules viewer](https://apps-dev.bfabric.org/proteobridge/apb-rules/)
- Find how result fields are named across software versions in the [Catalog viewer](https://apps-dev.bfabric.org/proteobridge/apb-catalog/); its address names the tab, set, level and slot shown, so a copied address or **Share view** opens that view, such as the [alphapepttools set](https://apps-dev.bfabric.org/proteobridge/apb-catalog/#tab=meanings&set=alphapepttools)
- Open public records, including the mzTab and mzTab-M inventory, in [Zenodo datasets](datasets.md)

## Run locally

- Set up Studio and convert the routine fixtures in [Install and first run](install.md)
- Choose a corpus and workflow, inspect the results, and troubleshoot failures in [Run and inspect corpora](corpora.md)
