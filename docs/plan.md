# MVP plan

**Goal of the MVP:** walk and drive a red car through the real 1 km circle around Turnerstraße 46 in a desktop browser, on GitHub Pages.

The scope follows the owner decisions in [decisions.md](decisions.md) (D-001 to D-004) and the setup in [tech.md B15](tech.md#b15-feasibility-of-the-first-prototype-walking-mode--one-car-on-the-turnerschule-slice). The motorbike is out (D-003). The cats come right after the MVP.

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
  - 99 % line coverage applies to Python pipeline code and to TypeScript logic modules (physics, collision, input mapping, loaders, world maths).
  - Thin Three.js scene-glue files are excluded. They are listed by name in `vitest.config.ts` with the reason "needs a GPU". The end-to-end test covers them instead.

## Iterations and releases

Each iteration ends with a release. A version tag `v0.N.0` triggers the [release workflow](../.github/workflows/release.yml) to publish the release and deploy it to [GitHub Pages](https://marcelpetrick.github.io/trudering-open-world/).

| Release | Content | What you can see on Pages |
|---|---|---|
| v0.2.0 (released 2026-12-14) | Rough preview, M0, M1 | the real Turnerschule area with a free camera |
| v0.3.0 (owner request 2026-12-15) | current main: release-triggered Pages deploy | walking and fly mode, same as v0.2.18 |
| v0.4.0 | M3 + M4 + nicer trees + sources dialog = **MVP gameplay** | walk, fly (V), drive the red car (F), sources dialog |
| v0.5.0 | M2b look polish + pipeline data + performance | plaster facades with windows, roof overhangs, textures, sky, shadows, sharper ground, smooth frame rate |
| v0.6.0 | M3b touch controls | playable on phones and tablets |
| v0.7.0 | M6 | two cats follow you |

Every deploy adds an entry to [timeline.md](timeline.md): a screenshot, the version and a UTC timestamp.

## Milestones

| # | Milestone | Content | Requirements | Acceptance check |
|---|---|---|---|---|
| M0 | Skeleton and pipeline | `localPipeline.sh` (installs pinned deps, lints every language, checks SPDX headers and the version, runs unit, integration and e2e tests, coverage gate); Vite + TypeScript + Three.js app that shows an empty scene and sets `window.__ready`; Playwright smoke test; `ci.yml` calls the script; `release.yml` deploys the tagged build | REQ-001, REQ-010–REQ-014 | Clean clone + `./localPipeline.sh` exits 0; CI green; Pages URL shows the scene |
| M1 | World data pipeline | Python package `pipeline/`: terrain grid from DGM1, ground texture from DOP40 (0.8 m, graded), LoD2 buildings to GLB (walls + roofs, roof colour from DOP), trees to a compact binary, collision footprints, manifest with counts and licences; fixtures for tests | REQ-002, REQ-003, REQ-004, REQ-009 | Counts equal the measured 7,343 buildings and 12,062 trees; 20 sampled heights within 0.1 m; output under 20 MB |
| M2 | World rendering | Load the manifest; terrain with the orthophoto drape; buildings; instanced trees (conifer and broadleaf, LOD by distance); sky, sun, fog, AgX tone mapping (D-004) | REQ-001, REQ-003, REQ-004 | e2e screenshot of the start view; `renderer.info` draw calls ≤ 150 and triangles ≤ 1.5 M |
| M3 | Walking | Third-person camera, WASD + mouse, capsule vs. footprints, ground height from the terrain grid, CC0 character with idle and walk | REQ-005 | Unit: 10 sampled walls stop the player within 0.35 m; e2e: a scripted walk moves the player and never enters a footprint |
| M2b | Look polish and fast fly | Nicer trees (spruce, broadleaf, pine archetypes, colour variation, wind sway); sky with sun and soft fill light; shadows that follow the player; facade shader with windows by storey; graded orthophoto; fly speed 25 m/s with Shift ×4 boost, faster when high | REQ-001, D-004 | Before/after screenshots in the timeline; 60 fps on Iris Xe at 1080p (manual); draw calls ≤ 150 |
| M3b | Touch controls | Virtual joystick (left), drag to look (right), buttons run / car / fly; Pointer Events; shown only on coarse pointers; safe-area insets; best practices researched first | REQ-015 | e2e with touch emulation: joystick moves the player; buttons work; hidden on desktop |
| M4 | Red car | CC0 sedan tinted red, bicycle-model physics from a vehicle spec, oriented box vs. footprints, chase camera, **F** to enter and leave | REQ-006 | Unit: top speed and braking distance within ±5 % of the spec; e2e: enter, drive 100 m, hit a wall and stop |
| M5 | MVP release | In-game sources page (REQ-009), README screenshot, tag `v0.5.0` released by the pipeline (from M0 on, every release attaches the build, SHA-256 sums, an SBOM and a changelog) | REQ-009, REQ-001 | Release page has all four attachments; the Pages URL plays the MVP |
| M6 | After the MVP | Two cats (REQ-008), mutation testing (Stryker for TS, mutmut for Python), phone tier | REQ-008 | per requirement |

## Status (updated with each step)

| Step | State |
|---|---|
| Rough preview, M0, M1 | done, released as v0.2.0 |
| M3 walking + fly mode | done (0.2.5) |
| Maintenance cycle (deps, docs, badges, Dependabot) | done (0.2.18); deferrals in [maintenance-deferrals.md](maintenance-deferrals.md) |
| Release-triggered Pages deploy | done (0.2.20) |
| Nicer trees, car module, sources module | built and tested; not yet wired into the game |
| M4 wire car, trees, sources | **paused 2026-12-14** (partial work kept locally) |
| M2b pipeline data for the look | **paused 2026-12-14** (partial work kept locally) |
| M2b look polish + fast fly | next, after M4 |
| M3b touch controls | spec ready (D-008), after M2b |
| Fresh-context review of pipeline, trees, car, sources | to be repeated (the first run was lost) |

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
| 2026-12-14 | Pretty like the Kudowa game, not naked polygons | M2b pipeline data + look polish (v0.4.0) |
| 2026-12-14 | Trigger the deployment via the release pipeline | M0, [release and deploy](workflow.md#release-and-deploy) |
| 2026-12-15 | Resume and get all open work done; run independent tasks in parallel | status table below |
| 2026-12-15 | Profile the game and make it as smooth as possible, and pretty | performance step after M2b (v0.5.0) |
| 2026-12-15 | Short end-to-end scene tests (up to 5 s) that check the picture and the behaviour, such as collisions | scene-test step after M4 |
| 2026-12-15 | Pick frameworks and tools by current best practice | every step; choices go to [decisions.md](decisions.md) |
| 2026-12-15 | Make the local pipeline faster | pipeline speed step |
| 2026-12-15 | Cut a release now to see the latest state on Pages | v0.3.0 |

## Risks

- **Python 3.14 wheels for GDAL-based libraries.** Fallback: read GeoTIFF with `tifffile`.
- **SwiftShader speed in CI.** CI checks only the counts and the ready flag; fps is measured by hand.
- **LoD2 polygons that fail to triangulate.** Fallback: extrude the footprint to the measured height.
