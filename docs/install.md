# Install and first run

## Install the workspace

APB Studio requires Git, Python 3.13 or later, and [uv](https://docs.astral.sh/uv/getting-started/installation/). Clone these repositories into the same parent directory. `uv sync` installs the sibling packages in editable mode.

```bash
git clone https://github.com/anndata-omics-bridge/apb2.git
git clone https://github.com/anndata-omics-bridge/apb-catalog.git
git clone https://github.com/anndata-omics-bridge/apb-fasta.git
git clone https://github.com/anndata-omics-bridge/apb-proteobench.git
git clone https://github.com/anndata-omics-bridge/protein-fasta.git protein_fasta
git clone https://github.com/anndata-omics-bridge/prozor.git
git clone https://github.com/anndata-omics-bridge/apb-studio.git apb_studio
cd apb_studio
uv sync --frozen --extra dev --group docs
```

## Run the routine corpus

Run these three commands from the Studio checkout to download the `routine` fixtures, convert them with APB2, and start the local corpus viewer.

```bash
uv run fixture download routine
uv run corpus run routine convert --no-force
uv run corpus view
```

Open `http://127.0.0.1:8766/` while `corpus view` is running. In **Runs**, choose the `routine` corpus and `convert` workflow. The `--no-force` flag lets Snakemake reuse current results. See the [corpus guide](corpora.md).

For results you can open without an installation, see the [published runs at FGCZ](https://apps-dev.bfabric.org/proteobridge/apb-studio/).

## Optional workflow tools

Studio resolves the executables declared by the selected workflow from `PATH`. The checkout setup above covers `convert`.

- Export workflows require `apb-export`. Clone it alongside Studio and run `uv tool install --editable ../apb-export`. See the [apb-export repository](https://github.com/anndata-omics-bridge/apb-export).
- `aggregate` and `aggregate_medpolish` require the private `apb-aggregate` checkout. With access to the checkout, run `uv tool install --editable ../apb-aggregate`.
- Viewer development requires Node. See [Development](development.md#viewer-development).
