# Trudering open world

[![License: GPL v3 or later](https://img.shields.io/badge/license-GPLv3%20or%20later-blue.svg)](LICENSE)
[![Status: research](https://img.shields.io/badge/status-phase%201%20research-orange.svg)](visions.md)

A planned browser 3D open-world game of Munich **Trudering / Waldtrudering**. It will have real buildings from public geodata, the Truderinger Wald, a walking mode, a simple car and two cat companions.

## Current state
**Phase 1: investigation.** There is no game code yet.

- First focus: a 1 km circle around the Turnerschule (Turnerstraße 46, Waldtrudering).
- Measured there: 7,343 LoD2 buildings and 12,062 trees with heights. The terrain is flat.
- A first prototype with a walking mode and one car is judged feasible; see [docs/tech.md, B15](docs/tech.md#b15-feasibility-of-the-first-prototype-walking-mode--one-car-on-the-turnerschule-slice).

![Turnerschule slice](docs/img/turnerschule-slice-map.png)

*Map: Datenquelle: [Bayerische Vermessungsverwaltung – www.geodaten.bayern.de](https://www.geodaten.bayern.de), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), verändert (orthophoto, trees). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the ODbL (roads).*

| Document | Content |
|---|---|
| [visions.md](visions.md) | The product vision and working rules |
| [docs/research.md](docs/research.md) | Public data sources (OSM, Bavarian LoD2 buildings, terrain, orthophotos, single trees, GTFS) |
| [docs/tech.md](docs/tech.md) | How the Kudowa-Zdrój game was built, and the technical plan for Trudering |
| [docs/requirements.md](docs/requirements.md) | Requirements with IDs and acceptance criteria |
| [docs/decisions.md](docs/decisions.md) | Owner decisions with their reasons |
| [docs/reviews/](docs/reviews/2026-12-14.md) | Review records: findings, evidence and resolutions |
| [docs/workflow.md](docs/workflow.md), [AGENTS.md](AGENTS.md) | Project and workflow rules |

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

## License
The code and documentation text are GPL-3.0-or-later; see [LICENSE](LICENSE).

The images in `docs/img/` contain third-party data. LDBV data: Datenquelle Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, changed. Map data © OpenStreetMap contributors, available under the ODbL. These images are not under the GPL. Pipeline and release badges will be added once CI and releases exist.

Data licences are listed in [docs/research.md](docs/research.md). Map data © OpenStreetMap contributors, available under the ODbL. Geobasisdaten: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0.
