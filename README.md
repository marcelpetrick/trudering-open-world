# Munich_GTA: Trudering open world

[![License: GPL v3 or later](https://img.shields.io/badge/license-GPLv3%20or%20later-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.1.8-informational.svg)](VERSION)
[![Status: research](https://img.shields.io/badge/status-phase%201%20research-orange.svg)](visions.md)

A planned browser 3D open-world game of Munich **Trudering / Waldtrudering**. It will have real buildings from public geodata, the Truderinger Wald, a walking mode, one car (a motorbike later) and two cat companions.

## Current state
**Phase 1: investigation.** There is no game code yet.

- First focus: a 1 km circle around the Turnerschule (Turnerstraße 46, Waldtrudering).
- Measured there: 7,343 LoD2 buildings and 12,062 trees with heights. The terrain is flat.
- A first prototype with a walking mode and one car is judged feasible (see docs/tech.md B15).

![Turnerschule slice](docs/img/turnerschule-slice-map.png)

| Document | Content |
|---|---|
| [visions.md](visions.md) | The product vision and working rules |
| [docs/research.md](docs/research.md) | Public data sources (OSM, Bavarian LoD2 buildings, terrain, orthophotos, single trees, GTFS) |
| [docs/tech.md](docs/tech.md) | How the Kudowa-Zdrój game was built, and the technical plan for Trudering |
| [docs/requirements.md](docs/requirements.md) | Requirements with IDs and acceptance criteria |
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

## License
GPL-3.0-or-later; see [LICENSE](LICENSE).

Data licences are listed in [docs/research.md](docs/research.md). Map data is © OpenStreetMap contributors (ODbL). Geobasisdaten © Bayerische Vermessungsverwaltung (CC BY 4.0).
