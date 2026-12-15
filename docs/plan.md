# MVP plan

**Goal of the MVP:** walk and drive a red car through the real 1 km circle around Turnerstraße 46 in a desktop browser, on GitHub Pages.

The scope follows the owner decisions in [decisions.md](decisions.md) (D-001 to D-004) and the setup in [tech.md B15](tech.md#b15-feasibility-of-the-first-prototype-walking-mode--one-car-on-the-turnerschule-slice). The motorbike is out (D-003). The cats come after the MVP, in v0.8.0.

## How the work runs

- Each milestone is split into tasks.
- Each task runs as a **subagent** in its own git worktree and gets a written brief: outcome, files it may touch, checks that must pass. One task runs at a time.
- Subagents never commit. The coordinator then does three things:
  1. reviews the diff in a fresh context;
  2. re-runs `./localPipeline.sh`;
  3. commits on `main` with a Conventional Commit that names the requirement ID.
- After each milestone, a review in a fresh context checks the result against this plan and [requirements.md](requirements.md). Findings go to [reviews/](reviews/2026-12-14.md).
- **You can see that a milestone is done when** its acceptance check below passes in `./localPipeline.sh` and in GitHub Actions.

## Decisions made in this plan

- **D-005: MVP world data in git.**
  - The pipeline builds the slice locally from the LDBV and OSM downloads. The output (target under 20 MB) is committed under `web/public/world/` with its licence notice.
  - Reason: Pages deploys without large downloads in CI. Tests use small fixtures.
  - Release-asset hosting ([tech.md B11](tech.md#b11-hosting-and-cicd-github)) comes when the area grows.
- **D-006: One linter or formatter per language.**

  | Language | Tools |
  |---|---|
  | Python | Ruff + Black |
  | TypeScript, JSON, YAML, CSS, HTML | ESLint + Prettier |
  | Markdown | markdownlint-cli2 |
  | Shell | ShellCheck |
  | YAML | yamllint |
  | Workflows | actionlint |

  All versions are pinned. Node 24 LTS and Python 3.14.
- **D-007: Coverage scope.**
  - 99 % line coverage applies to Python pipeline code, to the pipeline `.mjs` scripts (`node --test`, [D-009](decisions.md#d-009-meshopt-compression-for-the-turnerschule-slice)) and to TypeScript logic modules (physics, collision, input mapping, loaders, world maths).
  - Thin Three.js scene-glue files are excluded. They are listed by name in `vitest.config.ts` with the reason "needs a GPU". The end-to-end test covers them instead.

## Iterations and releases

Each iteration ends with a release. A version tag `v0.N.0` triggers the [release workflow](../.github/workflows/release.yml) to publish the release and deploy it to [GitHub Pages](https://marcelpetrick.github.io/trudering-open-world/).

| Release | Content | What you can see on Pages |
|---|---|---|
| v0.2.0 (released 2026-12-14) | Rough preview, M0, M1 | the real Turnerschule area with a free camera |
| v0.3.0 (owner request 2026-12-15) | current main: release-triggered Pages deploy | walking and fly mode, same as v0.2.18 |
| v0.4.0 | M3 + M4 + nicer trees + sources dialog = **MVP gameplay** | walk, fly (V), drive the red car (F), sources dialog |
| v0.5.0 (first priority, owner 2026-12-15) | M8 roads (REQ-017) + M7 street signs (REQ-016) | carriageways, kerbs and sidewalks; street-name signs and the street name in the HUD |
| v0.6.0 | M2b look polish + pipeline data + facade attributes (D-010) + realistic trees and bushes + pretty car with acceleration + new walking animation + M11 performance | plaster facades with windows, roof overhangs, textures, sky, shadows, realistic trees, a detailed red car, natural walking, smooth frame rate |
| v0.7.0 | M3b touch controls + M10 scene tests | playable on phones and tablets |
| v0.8.0 | M9 rich city (REQ-018) | street lamps, benches, bins, bus stops, fences, hedges and parked cars |
| v0.9.0 | M6 | two cats follow you |

Every deploy adds an entry to [timeline.md](timeline.md): a screenshot, the version and a UTC timestamp.

## Milestones

| # | Milestone | Content | Requirements | Acceptance check |
|---|---|---|---|---|
| M0 | Skeleton and pipeline | `localPipeline.sh` (installs pinned deps, lints every language, checks SPDX headers and the version, runs unit, integration and e2e tests, coverage gate); Vite + TypeScript + Three.js app that shows an empty scene and sets `window.__ready`; Playwright smoke test; `ci.yml` calls the script; `release.yml` deploys the tagged build | REQ-001, REQ-010–REQ-014 | Clean clone + `./localPipeline.sh` exits 0; CI green; Pages URL shows the scene |
| M1 | World data pipeline | Python package `pipeline/`: terrain grid from DGM1, ground texture from DOP40 (0.8 m, graded), LoD2 buildings to GLB (walls + roofs, roof colour from DOP), trees to a compact binary, collision footprints, manifest with counts and licences; fixtures for tests | REQ-002, REQ-003, REQ-004, REQ-009 | Counts equal the measured 7,343 buildings and 12,062 trees; 20 sampled heights within 0.1 m; output under 20 MB |
| M2 | World rendering | Load the manifest; terrain with the orthophoto drape; buildings; instanced trees (conifer and broadleaf, LOD by distance); sky, sun, fog, AgX tone mapping (D-004) | REQ-001, REQ-003, REQ-004 | e2e screenshot of the start view; `renderer.info` draw calls ≤ 150 and triangles ≤ 1.5 M |
| M3 | Walking | Third-person camera, WASD + mouse, capsule vs. footprints, ground height from the terrain grid, CC0 character with idle and walk | REQ-005 | Unit: 10 sampled walls stop the player within 0.35 m; e2e: a scripted walk moves the player and never enters a footprint |
| M2b | Look polish and fast fly | Nicer trees (spruce, broadleaf, pine archetypes, colour variation, wind sway); sky with sun and soft fill light; shadows that follow the player; facade shader with windows by storey; **facade attributes** (D-010: CC0 materials, per-building OSM colour, material and storeys, roof colour from the orthophoto); graded orthophoto; fly speed 25 m/s with Shift ×4 boost, faster when high | REQ-001, D-004 | Before/after screenshots in the timeline; 60 fps on Iris Xe at 1080p (manual); draw calls ≤ 150 |
| M3b | Touch controls | Virtual joystick (left), drag to look (right), buttons run / car / fly; Pointer Events; shown only on coarse pointers; safe-area insets; best practices researched first | REQ-015 | e2e with touch emulation: joystick moves the player; buttons work; hidden on desktop |
| M4 | Red car | CC0 sedan tinted red, bicycle-model physics from a vehicle spec, oriented box vs. footprints, chase camera, **F** to enter and leave | REQ-006 | Unit: top speed and braking distance within ±5 % of the spec; e2e: enter, drive 100 m, hit a wall and stop |
| M5 | MVP release | In-game sources page (REQ-009), README screenshot, tag `v0.4.0` released by the pipeline (from M0 on, every release attaches the build, SHA-256 sums, an SBOM and a changelog) | REQ-009, REQ-001 | Release page has all four attachments; the Pages URL plays the MVP |
| M6 | After the MVP | Two cats (REQ-008), mutation testing (Stryker for TS, mutmut for Python), phone tier | REQ-008 | per requirement |
| M7 | Signs | Blue-and-white street-name signs at corners of named streets (pipeline `signs.json`, instanced posts and plates); name of the nearest named road in the HUD | REQ-016 | Unit: the three placement rules of REQ-016 (merge under 8 m, 1-plate post at an unnamed road, the 2 facing streets where 3+ names meet), no post at an unnamed driveway or a footway, at most 2 plates, no posts closer than 8 m, posts outside the road edge; e2e: the HUD shows "Turnerstraße" at a fixed test point, no name more than 25 m from every named road, and the street name while driving |
| M8 | Roads | Carriageway, kerbs and sidewalks from OSM widths and class defaults; junction polygons; shared surface heights for walking and driving ([research.md §15](research.md#15-roads-kerbs-and-sidewalks-from-data-req-017)) | REQ-017 | Unit and integration on the six check scenes with the expected results in REQ-017; e2e screenshot of a junction |
| M9 | Rich city | Extend the OSM download query ([research.md §15.5](research.md#155-street-objects-in-the-download-query)); street lamps, benches, bins, bicycle parking, post boxes, bus stops, fences and hedges where mapped; parked cars on mapped parking lanes and along residential kerbs without a parking ban | REQ-018 | Count above 0 for each of the 8 types that the independent live count finds in the circle; nodes in footprints dropped; nodes on the carriageway moved to the sidewalk edge within 3 m or dropped; parked cars never in junctions or crossings; on a fixture, at least one parked car on a residential side without a parking ban and none on a side with a ban (A-10); draw calls ≤ 150 (assumption A-8) |
| M10 | Scene tests | Short end-to-end scenes (up to 5 s each) that check the picture and the behaviour, such as collisions | REQ-001, REQ-005, REQ-006 | Each scene runs in `./localPipeline.sh`; the picture is compared with a reference image by Playwright `toHaveScreenshot` with `maxDiffPixelRatio: 0.01` under SwiftShader; a missed collision fails the scene |
| M11 | Performance | Profile the game; cut draw calls, triangles and frame time; keep it pretty | REQ-001 | p95 frame time ≤ 16.7 ms at 1080p on the reference laptop (Iris Xe, manual), before and after in the timeline; CI checks draw calls ≤ 150 and triangles ≤ 1.5 M |

## Status (updated with each step)

Work paused by the owner on 2026-12-15 at 10:22 UTC. `main` is clean at 0.4.2. Unfinished steps keep their work outside `main` and resume from there.

| Step | State |
|---|---|
| Rough preview, M0, M1 | done, released as v0.2.0 |
| M3 walking + fly mode | done (0.2.5) |
| Maintenance cycle (deps, docs, badges, Dependabot) | done (0.2.18); deferrals in [maintenance-deferrals.md](maintenance-deferrals.md) |
| Release-triggered Pages deploy | done (0.2.20), first used for v0.3.0 |
| Pipeline speed (parallel lint, configurable e2e port) | done (0.3.2) |
| Requirements REQ-016 to REQ-018, road and facade research, D-010 | done (0.3.3) |
| M4 car, new trees with LOD, Sources dialog | done (0.3.4), released as **v0.4.0** |
| M7 street signs (REQ-016): pipeline and renderer modules | done (0.4.2); game wiring and HUD street name open |
| M2b pretty pipeline data (format 2, Meshopt D-009) | reviewed and accepted; merge paused: `tests/tools/test_local_pipeline.py` must learn the new `node --test` step and the Node 24.2 check |
| M8 roads (REQ-017) | first priority; implementation stopped part-way, work kept |
| M2b look polish | phase A built and reviewed; wiring open (needs format 2) |
| M3b touch controls | phase A built and reviewed; wiring open |
| Realistic trees and bushes, walking animation, car look and acceleration | research done; implementation open |
| M10 scene tests | design done; implementation open |
| M11 performance, M9 rich city, M6 cats | open |

### Next steps when work resumes

1. Finish the merge of the pretty pipeline data and its pipeline-script test.
2. Finish M8 roads, wire roads and street signs into the game, then release **v0.5.0**.
3. Look polish with facade attributes, realistic trees, the new character and the car look, plus performance: **v0.6.0**.
4. Touch controls and scene tests: **v0.7.0**. Rich city: **v0.8.0**. Cats: **v0.9.0**.

## Owner feedback log

| Date | Feedback | Where it goes |
|---|---|---|
| 2026-12-14 | Get a rough Pages deploy first, to see it | done: v0.1.41 |
| 2026-12-14 | Allow moving and flying on the map | M3 (walk default, V = fly) |
| 2026-12-14 | Trees are ugly | M2b trees |
| 2026-12-14 | A pedestrian or a car | M3 pedestrian, M4 car |
| 2026-12-14 | Touch controls for phones and tablets | M3b, REQ-015 |
| 2026-12-14 | Make it nicer and shinier | M2b look polish |
| 2026-12-14 | Fly mode is too slow | M2b fast fly |
| 2026-12-14 | Run the maintenance cycle, without mutation testing and coverage work, no Docker image | done (0.2.18) |
| 2026-12-14 | About text in English only, with a tree emoji | done (GitHub settings) |
| 2026-12-14 | Pretty like the Kudowa game, not naked polygons | M2b pipeline data + look polish (v0.5.0) |
| 2026-12-14 | Trigger the deployment via the release pipeline | M0, [release and deploy](workflow.md#release-and-deploy) |
| 2026-12-15 | Resume and get all open work done; run independent tasks in parallel | status table below |
| 2026-12-15 | Profile the game and make it as smooth as possible, and pretty | M11 performance, after M2b (v0.5.0) |
| 2026-12-15 | Short end-to-end scene tests (up to 5 s) that check the picture and the behaviour, such as collisions | M10 scene tests (v0.6.0) |
| 2026-12-15 | Pick frameworks and tools by current best practice | every step; choices go to [decisions.md](decisions.md) |
| 2026-12-15 | Make the local pipeline faster | done (0.3.2) |
| 2026-12-15 | Cut a release now to see the latest state on Pages | v0.3.0 |
| 2026-12-15 | Make the trees and bushes pretty and realistic | v0.6.0 (trees and bushes step) |
| 2026-12-15 | The walking animation is ugly | v0.6.0 (character step) |
| 2026-12-15 | A pretty car, with real acceleration | v0.6.0 (car look and feel step) |
| 2026-12-15 | Streets shall be real streets: first priority | v0.5.0 (M8 roads) |
| 2026-12-15 | Pause the work, document the state, and reclaim disk space | status above (10:22 UTC) |
| 2026-12-15 | Blue-and-white street-name signs at the corners, as common in German cities | M7 signs, REQ-016 (v0.4.0) |
| 2026-12-15 | Show the current street name in the HUD, so we know where we are | M7 signs, REQ-016 (v0.4.0) |
| 2026-12-15 | Real streets with carriageway, kerbs and sidewalks from data | M8 roads (v0.6.0), REQ-017, [research.md §15](research.md#15-roads-kerbs-and-sidewalks-from-data-req-017) |
| 2026-12-15 | A more detailed and rich city (street lamps, benches, bins, bus stops, fences and hedges, parked cars) | M9 rich city (v0.7.0), REQ-018 |
| 2026-12-15 | Textures for the houses; reuse public imagery and Creative Commons material | M2b facade attributes, [D-010](decisions.md#d-010-procedural-facades-with-cc0-materials-and-per-building-data), [research.md §16](research.md#16-facade-imagery-and-data-for-houses-d-010) |

## Risks

- **Python 3.14 wheels for GDAL-based libraries.** Fallback: read GeoTIFF with `tifffile`.
- **SwiftShader speed in CI.** CI checks only the counts and the ready flag; fps is measured by hand.
- **LoD2 polygons that fail to triangulate.** Fallback: extrude the footprint to the measured height.
