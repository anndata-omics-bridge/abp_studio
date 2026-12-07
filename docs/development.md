# Development

Set up the locked environment and any tools your workflow needs using [Install and first run](install.md).

The local hooks are the source of truth for GitHub Actions.

## Every commit

```bash
make check
```

This runs Ruff, the strict TypeScript check, strict Pyright, dependency validation, and the type-checker-ignore guard.

## Every push

```bash
make check-full
```

This runs tests with line and branch coverage, changed-line coverage, wheel inspection, the viewer tests, the viewer bundle-freshness check, and a strict documentation build.

## Viewer development

The corpus, fixture, catalog, and rules viewers share a TypeScript/Vite project under `viewer/`. The catalog viewer imports `apb-catalog-ts` from the sibling checkout. Run `npm ci` in that sibling before setting up Studio's viewer dependencies.

```bash
make sync-web
make test-web
make build-web
make check-web-assets
```

Edit the TypeScript sources in `viewer/src/`. `make build-web` bundles scripts and styles into the Python package. The installed viewers run in a browser without Node or a CDN.

For a frontend development session, run `npm --prefix viewer run dev`. Vite serves `/corpus/`, `/fixture/`, `/catalog/`, and `/rules/` and proxies each to its local viewer process. Start the relevant process with `uv run corpus view`, `uv run fixture view`, `uv run catalog view`, or `uv run rules view`.

For local catalog data, build the bundle with `make bundle` in apb-catalog. For rules data, run `make rules-bundle` in apb2. The viewer commands accept `--bundle` to point to another bundle directory.

## Documentation

Run `make docs` for a strict build or `make docs-serve` for a local preview. GitHub Actions builds and publishes the documentation on pushes to `main`. See the [public Studio documentation](https://anndata-omics-bridge.github.io/abp_studio/).

When a diagram changes, regenerate its SVG from the PlantUML source. The docs build reads the SVGs directly.

```bash
plantuml -nometadata -tsvg docs/diagrams/*.puml
```

## Dependency audit

```bash
make audit
```

GitHub Actions runs the same audit weekly.
