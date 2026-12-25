# Improvement ideas: more data for a more real Trudering

This file collects data sources that could make the game look and feel more like the real place. Each idea names the source, what the game would gain, and its state. The sources, links and licences are checked in [research.md](research.md); an idea moves to [plan.md](plan.md) once the owner picks it.

| State | Meaning |
|---|---|
| done | in the game, with a requirement ID |
| idea | not yet chosen |
| checked | the source was opened and works |

## Streets and junctions

| Idea | Source | Gain | State |
|---|---|---|---|
| Exact street area and junction corners | ALKIS Tatsächliche Nutzung (LDBV, CC BY 4.0, [research.md §4.8](research.md#48-other-ldbv-products)) | Real widths, rounded kerb corners, squares and turning bays instead of estimated widths | done: REQ-032, D-022 |
| Kerb and asphalt edge traced from the air | DOP20 orthophoto, 20 cm (LDBV) | The real kerb line inside the road parcel | idea; owner chose the simpler parcel cut for now (D-022) |
| Lane counts, widths and existing markings | OpenStreetMap `lanes`, `width`, `lane_markings` (1,319, 638 and 203 of 16,724 road ways) | Markings that match the real road where the tags exist | done: REQ-017, REQ-021 |
| Official road network | ATKIS Basis-DLM (LDBV) | Road classes and names from the survey office, a cross-check for OSM | idea |
| Speed limits | OSM `maxspeed` (12 % of roads) | Traffic cars drive the real limit; speed traps at real places | limits done: REQ-026; real places for speed traps: idea |

## City life

| Idea | Source | Gain | State |
|---|---|---|---|
| Buses on real routes and timetables | MVV and MVG GTFS (CC BY 4.0, [research.md §7](research.md#7-public-transport-verified-against-the-feed)) | Buses that stop at the real stops at the real times | idea |
| Traffic density per street | LfU noise maps (CC BY 4.0), OSM road class, GTFS bus frequency | Busy main roads, quiet side streets | idea |
| Garden fences and hedges along plot lines | ALKIS Parzellarkarte (WMS) | Fences where the real plots end | idea |
| Street-name stories | City of Munich WFS `erlaeuterung_strassennamen` | A short note on who or what a street is named after | idea |
| Addresses on houses | LoD2 address attributes, OSM `addr:*` (24 %) | House numbers on the facades | idea |

## Buildings

| Idea | Source | Gain | State |
|---|---|---|---|
| Facade colours and storeys | OSM `building:colour`, `building:material`, `building:levels` | Houses in their real colours | colours and materials done where OSM has the tags: REQ-033, D-010; the storeys come from LoD2 |
| Roof colours | DOP40 median colour per roof (D-010) | Red, grey and dark roofs as seen from the air | done: REQ-034, D-010 |
| Landmark reference photos | Panoramax, Mapillary, Wikimedia Commons (per photo licence) | Better shapes and colours for landmarks such as the church and the school | idea; record facts, do not ship photos |

## Trees and nature

| Idea | Source | Gain | State |
|---|---|---|---|
| Tree crown size from the surface model | DOM20 minus DGM1 (LDBV) | Crowns as wide as the real ones | idea |
| Broadleaf or conifer per area | Copernicus Dominant Leaf Type, OSM `leaf_type` | The right tree mix in the Truderinger Wald | idea; `leaf_type` of single trees is used (REQ-040) |
| Natural species mix | LWF regional forest composition (CC BY 4.0) | Beech, oak and spruce in the right shares | idea; today the shares are our own estimate (REQ-040) |

## Look and extras

| Idea | Source | Gain | State |
|---|---|---|---|
| Time travel | Historical orthophotos 2003 to 2025 (LDBV WMS) | See the ground as it looked in an earlier year | idea |
| Old maps | Historical TK25 maps (LDBV) | Lore and a map of old Trudering | idea |
| Bike and hiking routes | LDBV Radwege and Wanderwege | Ride routes and small missions | idea |
| In-game map | LDBV web map vector tiles | A map that looks like the official city map | idea; the game draws its own map (REQ-054, REQ-063) |
