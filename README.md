# Trudering open world

[![CI](https://github.com/marcelpetrick/trudering-open-world/actions/workflows/ci.yml/badge.svg)](https://github.com/marcelpetrick/trudering-open-world/actions/workflows/ci.yml)
[![Release and Pages](https://github.com/marcelpetrick/trudering-open-world/actions/workflows/release.yml/badge.svg)](https://github.com/marcelpetrick/trudering-open-world/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/marcelpetrick/trudering-open-world)](https://github.com/marcelpetrick/trudering-open-world/releases)
[![License](https://img.shields.io/github/license/marcelpetrick/trudering-open-world)](LICENSE)
[![Status](https://img.shields.io/badge/status-preview%20%E2%86%92%20MVP-orange)](docs/visions.md)
[![Last commit](https://img.shields.io/github/last-commit/marcelpetrick/trudering-open-world)](https://github.com/marcelpetrick/trudering-open-world/commits/main)
[![Commit activity](https://img.shields.io/github/commit-activity/w/marcelpetrick/trudering-open-world)](https://github.com/marcelpetrick/trudering-open-world/pulse)
[![Python 3.14](https://img.shields.io/badge/python-3.14-3776AB?logo=python&logoColor=white)](pyproject.toml)
[![Ruff](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/astral-sh/ruff/main/assets/badge/v2.json)](https://github.com/astral-sh/ruff)
[![Code style: Black](https://img.shields.io/badge/code%20style-black-000000)](https://github.com/psf/black)
[![Engine: three.js](https://img.shields.io/badge/engine-three.js-049EF4?logo=threedotjs&logoColor=white)](docs/decisions.md)
[![Data: OSM + LDBV](https://img.shields.io/badge/data-OpenStreetMap%20%2B%20LDBV-7EBC6F?logo=openstreetmap&logoColor=white)](docs/research.md)

A planned browser 3D open-world game of Munich **Trudering / Waldtrudering**. It will have real buildings from public geodata, the Truderinger Wald, a walking mode, a simple car and two cat companions.

## Current state

**First world preview.** The web client shows the real Turnerschule slice: terrain, orthophoto ground, LoD2 buildings and trees, seen from a free camera. Walking and driving are not playable yet; [docs/plan.md](docs/plan.md) lists the next milestones.

- First focus: a 1 km circle around the Turnerschule (Turnerstraße 46, Waldtrudering).
- Measured there: 7,343 LoD2 buildings and 12,062 trees with heights. The terrain is flat.
- A first prototype with a walking mode and one car is judged feasible; see [docs/tech.md, B15](docs/tech.md#b15-feasibility-of-the-first-prototype-walking-mode--one-car-on-the-turnerschule-slice).

![The world preview in the browser, v0.1.41](docs/img/timeline/v0.1.41.png)

*The world preview in the browser (v0.1.41). Newer snapshots are in [docs/timeline.md](docs/timeline.md).*

![Turnerschule slice](docs/img/turnerschule-slice-map.png)

*Map: Data source: Bavarian Surveying Administration ([Bayerische Vermessungsverwaltung – www.geodaten.bayern.de](https://www.geodaten.bayern.de)), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modified (orthophoto, trees). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL (roads).*

| Document | Content |
|---|---|
| [docs/visions.md](docs/visions.md) | The product vision and working rules |
| [docs/research.md](docs/research.md) | Public data sources (OSM, Bavarian LoD2 buildings, terrain, orthophotos, single trees, GTFS) |
| [docs/tech.md](docs/tech.md) | How the Kudowa-Zdrój game was built, and the technical plan for Trudering |
| [docs/requirements.md](docs/requirements.md) | Requirements with IDs and acceptance criteria |
| [docs/decisions.md](docs/decisions.md) | Owner decisions with their reasons |
| [docs/plan.md](docs/plan.md) | MVP plan: milestones and acceptance checks |
| [docs/timeline.md](docs/timeline.md) | Screenshots of each deployed version |
| [docs/reviews/](docs/reviews/2026-12-14.md) | Review records: findings, evidence and resolutions |
| [docs/maintenance-deferrals.md](docs/maintenance-deferrals.md) | Dependency updates and warnings that wait for a fix or a decision |
| [docs/workflow.md](docs/workflow.md), [AGENTS.md](AGENTS.md) | Project and workflow rules |

## Build and test

You need Bash 5.1 or later, Python 3.14, Node 24 LTS or newer (the version in [.nvmrc](.nvmrc)), npm, Git and [ShellCheck](https://www.shellcheck.net/).

1. Run the full pipeline:

   ```sh
   ./localPipeline.sh
   ```

   It installs the pinned Python tools into `.venv` and the npm packages with `npm ci`. Then it runs every lint and format check, the SPDX and VERSION checks, the type check, the TypeScript unit tests (Vitest), the pipeline script tests (`node --test`, [D-009](docs/decisions.md#d-009-meshopt-compression-for-the-turnerschule-slice)) and the Python tests (pytest), each with a 99 % line coverage gate, the build and the end-to-end test in headless Chromium.
   It is done when the last line reads `localPipeline: PASS`. The first failure stops it with a nonzero exit code.
   Set `PW_PORT=4317 ./localPipeline.sh` to run end-to-end tests on port 4317 in another worktree. The default is 4173.
2. Start the development server:

   ```sh
   npm ci
   npm run dev
   ```

   Open the address it prints, for example <http://localhost:5173/>. It works when the Turnerschule world appears and the version label (for example `v0.1.48`) shows in the corner.
3. Find the screenshot of the last end-to-end run in `test-results/` (`scene.png`).

GitHub Actions run the same script on every push and pull request ([ci.yml](.github/workflows/ci.yml)).

### Release and deploy

Bump [VERSION](VERSION) to the next minor version, commit the change, then tag that commit `vX.Y.Z` and push the tag. The [release workflow](.github/workflows/release.yml) builds once from the tag, publishes the build zip, `SHA256SUMS`, a CycloneDX SBOM and a changelog on the [releases page](https://github.com/marcelpetrick/trudering-open-world/releases), and deploys the same build to the [game on GitHub Pages](https://marcelpetrick.github.io/trudering-open-world/). Follow the [release checklist](docs/workflow.md#release-and-deploy) to verify both outcomes.

## World data

The files in `web/public/world/turnerschule/` are built offline by the Python pipeline in `pipeline/` and committed (decision D-005 in [docs/plan.md](docs/plan.md)).

1. Put the raw downloads into `data/raw/` (git ignores it). [docs/research.md](docs/research.md) lists the sources.
   - `dgm1/`: DGM1 terrain tiles (GeoTIFF)
   - `dop40/`: DOP40 orthophoto tiles (GeoTIFF)
   - `lod2/`: LoD2 building tiles (CityGML)
   - `trees/124028_baeume.gpkg`: single trees
   - `osm.json`: the OpenStreetMap extract from `tools/fetch_osm.py`
2. Build the world (`./localPipeline.sh` installs the packages into `.venv` first):

   ```sh
   .venv/bin/python -m pipeline build --raw data/raw --out web/public/world/turnerschule
   ```

   It is done when it prints the size of each file and the building and tree counts.

## Research tools

These scripts need **Python 3.14** and `requests`.

1. Download the OpenStreetMap extract:

   ```sh
   python3 tools/fetch_osm.py
   ```

   It is done when `data/raw/osm.json` exists.
2. Print the tag coverage and feature counts:

   ```sh
   python3 tools/osm_inventory.py
   ```

   It prints a building, road, landuse and tree summary.

## Version

The current version is in [VERSION](VERSION). Every commit bumps the patch number, and the major number stays 0 for now.

## History

Every release and its changelog is on the [releases page](https://github.com/marcelpetrick/trudering-open-world/releases). The chart covers the commits on `main` up to release v0.5.0.

![Lines per area and line coverage over the commits on main, with release flags](docs/img/history.png)

- **The bands** count lines in git at every commit on `main` (`git log --first-parent`). Nothing is checked out.
  - data pipeline: `pipeline/` (Python and the Node encoder script)
  - game client: `src/**/*.ts` without tests
  - unit tests: `tests/unit/`, `tests/pipeline/` and `tests/tools/`
  - browser tests: the code in `tests/e2e/`
  - docs: `docs/**/*.md` and `README.md`
- **The dark line** is the total. Its label shows the newest count.
- **Coverage** is line coverage: Python from pytest-cov (`tools/`, `pipeline/` and `scripts/`), TypeScript from Vitest (`src/`). The points are dated measurements, cached in [docs/img/history-coverage.json](docs/img/history-coverage.json). For each point, the commit was exported with `git archive` and its own tests were run with the packages pinned today. A gap means that the test run failed at that commit.
- **The dashed line** is the enforced minimum. It is read from `vitest.config.ts` and `localPipeline.sh`.
- **The orange flags** mark the release tags.

Redraw the chart from git and the cache (`./localPipeline.sh` installs `.venv` first):

```sh
.venv/bin/python scripts/history_chart.py
```

It is done when it prints `wrote docs/img/history.png`. It walks `main`; add `--ref <branch>` for another branch.

To add coverage points, measure the commits that are not in the cache yet. This is slow: a few minutes per commit. It needs `.venv` and `node_modules` from `./localPipeline.sh`.

```sh
.venv/bin/python scripts/history_chart.py --measure             # release tags and the newest commit
.venv/bin/python scripts/history_chart.py --measure --every 10  # also every tenth commit
```

Commit `docs/img/history.png` and `docs/img/history-coverage.json` together.

## License

The code and documentation text are GPL-3.0-or-later; see [LICENSE](LICENSE).

The map and screenshot images in `docs/img/` contain third-party data. LDBV data: Data source: Bavarian Surveying Administration (Bayerische Vermessungsverwaltung), www.geodaten.bayern.de, CC BY 4.0, modified. Map data © OpenStreetMap contributors, available under the ODbL. These images are not under the GPL.

Data licences are listed in [docs/research.md](docs/research.md). Map data © OpenStreetMap contributors, available under the ODbL. Base geodata: Bavarian Surveying Administration (Bayerische Vermessungsverwaltung), www.geodaten.bayern.de, CC BY 4.0.
