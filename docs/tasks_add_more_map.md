# Task: add more map

This page describes how to add a new area to the world. The first example was the 1 km circle around the Markgrafenschule ([REQ-049](requirements.md#requirements)). It lists the steps and the effort for agentic work: subagents write and test the code, and the coordinator reviews, runs the full pipeline and merges.

> **State before REQ-049.** This page was written before the Markgrafenschule circle was added. The limits, sizes and times below describe the one-circle world. Steps 1 to 8 are done, and the third circle is in too. For one more area, use [Each further area](#each-further-area). Today the world has three circles, 38.0 MB of data, 17,493 buildings and 31,102 trees; see [B34 in tech.md](tech.md#b34-playable-area-and-raster-bounds-req-049-and-req-069) and [the requirements](requirements.md#requirements).

The estimate that a third circle passes 50 MB was too high: the binary files are now stored as gzip, so the three circles fit without streaming.

## What limited the map before REQ-049

- **One centre, one circle.** [pipeline/\_\_init\_\_.py](../pipeline/__init__.py) sets one centre (`E`, `N`), a radius of 1,000 m (`RADIUS`) and a square of ±1,100 m around it (`EXTENT`, `BOUNDS`). Eleven pipeline modules clip to that circle or square: buildings, trees, OSM, roads, road graph, signs, street life, land classes and rasters.
- **One square height grid.** The terrain is a 1,101 × 1,101 grid with 2 m steps over that square.
- **One OSM box.** [tools/fetch_osm.py](../tools/fetch_osm.py) downloads OSM data for `BOUNDS` only.
- **One overview image.** Far ground comes from one 4,096 px image of the square (0.54 m per pixel).
- **The size limit.** The world data is about 25 MB. [D-019](decisions.md#decisions) allows 50 MB. One more 1 km circle adds about 20 MB, so a second circle fits, and a third does not without streaming.

The game client mostly reads what the data contains. Only the terrain grid, the ground overview and the far plane of the camera assume the square.

## Steps for the first extra area

Times are wall-clock hours for agentic work. A subagent run includes its own tests. "Coordinator" means review, the full local pipeline (about 25 minutes per run) and the merge.

| # | Step | Who | Effort | Done when |
|---|---|---|---|---|
| 1 | Owner names the area (centre and radius) and says yes to the downloads. | owner | 5 min | The decision is in [plan.md](plan.md). |
| 2 | Download the missing DGM1 terrain and DOP40 orthophoto tiles (1 km tiles from the Bavarian survey office). LoD2 buildings (2 km tiles), ALKIS and the single trees often cover the area already. | coordinator | 15 min | Each tile opens as a GeoTIFF in EPSG:25832 at the expected corner. For the Markgrafenschule this is done: 5 + 5 tiles, 107 MB, on 2026-12-21. |
| 3 | Replace the circle with an **area**: a list of circles, their union as the playable shape, and its bounding box as the extent. Every clip in the 11 modules uses the area. The height grid becomes a rectangle. Keep 100 % line and branch coverage. | subagent | 3–4 h | Unit tests show objects inside either circle are kept and objects outside both are dropped; the old one-circle build is byte-identical. |
| 4 | Fetch the OSM data for the new bounding box. | coordinator | 15 min | The new `osm.json` holds both circles; counts are recorded. |
| 5 | Client: read the extent from the manifest, draw a rectangular terrain grid and ground overview, and widen the far plane and culling. | subagent | 1–2 h | The start view looks as before (goldens unchanged except the horizon); the new area renders when you teleport there. |
| 6 | Rebuild the world, check the size (≤ 50 MB), the start-view frame budget ([D-025](decisions.md#decisions)) and the load time ([REQ-001](requirements.md#requirements)). | coordinator | 1 h | Size, budget and load time are in the review record. |
| 7 | Tests: the acceptance test checks the counts per circle and that nothing lies outside both circles plus 50 m; a browser scene starts at the Markgrafenschule. | subagent | 1 h | The new tests fail on the old data and pass on the new. |
| 8 | Docs, README screenshot, timeline, review and release. | coordinator | 1–1.5 h | The release is live and the HUD shows the new version. |

**Total for the first extra area: about 8 to 12 hours of wall-clock time, or one to one and a half working days.** Most of it runs without the owner. Step 3 is the largest and riskiest part, because every pipeline module changes.

## Each further area

Steps 3 and 5 are done, so a new area is mostly data and checks. The circles are in the list `CIRCLES` in [pipeline/\_\_init\_\_.py](../pipeline/__init__.py). Put a new one at the end: `HOME_COUNT` keeps the pictures and lists of the first two circles unchanged, not yet those of the third. The terrain grid and the OSM box follow the list.

| Step | Effort |
|---|---|
| Owner decision and downloads | 30 min |
| Add the circle, fetch OSM, rebuild | 30 min |
| Acceptance counts, a browser scene, budget and load time | 1 h |
| Docs, review, release | 1 h |

**About 2 to 3 hours per further area, as long as the world data stays under 50 MB.**

**Missing north of the third circle.** The raw data ends 163 m north of the circle around the Feldbergschule (REQ-069),
at N 5,334,000. The circle itself is complete. From the air the ground is a grey strip there. To fill it, download the
DGM1 and DOP40 tiles 697_5334, 698_5334 and 699_5334 and build the world again.

## Beyond about two areas: streaming

A fourth circle could pass the 50 MB limit (the world has 38.0 MB) and make the first load slower. Then the world must load in tiles around the player (plan step M11, streaming): the pipeline writes the data per tile, and the client loads and unloads tiles as the player moves. This is a larger change to the pipeline output, the loader, collision and traffic.

**Estimate for streaming: two to four working days of agentic work**, after which areas can be added at about 2 hours each without a size limit on the total map.

## What slows the calendar time

- Subagent accounts have usage limits. A run that stops at a limit continues hours later, which can double the calendar time.
- Each full pipeline run takes about 25 minutes, and a change usually needs two or three.
- Look checks (screenshots) need a person to judge them.
