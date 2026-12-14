# Requirements

Each requirement has:

- a unique ID;
- its source (a [visions.md](visions.md) item or a rule file);
- a priority (**M** = must for the first prototype, **S** = should, **L** = later);
- a testable acceptance criterion.

Status on 2026-12-14: a first preview of the Turnerschule world is built. The "Verified by" column names the tests that check the criterion today. "Planned" marks the test levels that do not exist yet; "partly" means a test covers only part of the criterion.

| ID | Requirement | Source | Prio | Acceptance criterion | Verified by |
|---|---|---|---|---|---|
| REQ-001 | The game runs in a desktop browser from a static web host. | V-01, W-03 | M | Opening the GitHub Pages URL in current desktop Chrome and Firefox shows the 3D scene within 15 s on a 50 Mbit/s line, with no console errors. | e2e: [smoke.spec.ts](../tests/e2e/smoke.spec.ts) (ready flag, no console errors, headless Chromium). The 15 s load time is a manual check. |
| REQ-002 | The first area is a 1 km circle around Turnerstraße 46 (E 700606, N 5332274, EPSG:25832). | V-07 | M | The pipeline output contains every LoD2 building whose centroid lies within 1,000 m of the centre (7,343 on the 2026-12-14 data), and none outside 1,050 m. | partly: integration [test_build.py](../tests/pipeline/test_build.py) (on fixture tiles, a building 1,100 m out is left out). Planned: acceptance count check on the real data. |
| REQ-003 | Buildings come from LDBV LoD2 with their real roof shapes and heights. | V-02 | M | For 20 sampled building IDs, the rendered height is within 0.1 m of `measuredHeight`, and gabled roofs show a ridge. | partly: integration [test_build.py](../tests/pipeline/test_build.py) (roof ridge in the GLB) and unit [test_edges.py](../tests/pipeline/test_edges.py) (measured-height fallback). Planned: the 20-building height sample. |
| REQ-004 | Trees come from LDBV Einzelbäume with their real heights; the forest looks dense. | V-03 | M | All trees in the circle are placed (12,062 on the 2026-12-14 data), within 0.1 m of position and 0.1 m of height. | partly: integration [test_build.py](../tests/pipeline/test_build.py) (packed positions and heights) and unit [tests/unit/trees/](../tests/unit/trees/instances.test.ts) (placement on the ground). Planned: the full count check. |
| REQ-005 | A walking mode with a third-person camera. | V-05, V-08 | M | The player walks with WASD and cannot pass through any building footprint (automated walk into 10 sampled walls stops within 0.35 m). | planned: unit (collision) + e2e |
| REQ-006 | One drivable car. | V-04, V-08 | M | The player enters with F within 3 m of the car, drives, and is stopped by building footprints. Top speed and braking distance stay within ±5 % of the spec table. | planned: unit (physics) + e2e |
| REQ-007 | A motorbike. | V-04 | C, deferred ([D-003](decisions.md#d-003-motorbike-left-out-for-now)) | Rideable with lean visible in curves; same collision rules as the car. | planned: unit + e2e |
| REQ-008 | Two walking companions: a chubby red cat and a skinny white cat. | V-06 | S | In walking mode both cats follow within 6 m, avoid buildings, and are visibly different (colour and body width). | planned: unit (steering) + e2e (screenshot) |
| REQ-009 | Data sources and licences are credited in the game. | [research.md §12](research.md#12-attribution-block-draft-for-the-in-game-sources-page) | M | A sources page lists every dataset and asset with its licence; a check compares it with the asset manifest. | planned: integration |
| REQ-010 | The project is licensed GPL-3.0-or-later with SPDX headers. | [AGENTS.md](../AGENTS.md) | M | `LICENSE` exists, and every source file has `SPDX-License-Identifier: GPL-3.0-or-later` in its first two lines (after a shebang, if there is one), enforced by a pipeline check. | pipeline check: [tools/check_spdx.py](../tools/check_spdx.py), tested by [test_check_spdx.py](../tests/tools/test_check_spdx.py) |
| REQ-011 | Tooling uses Python 3.14. | W-09 | M | `localPipeline.sh` fails if `python3 --version` is older than 3.14. | pipeline check: toolchain step in [localPipeline.sh](../localPipeline.sh) |
| REQ-012 | `localPipeline.sh` runs all checks, and GitHub Actions run the same script. | [AGENTS.md](../AGENTS.md), [workflow.md](workflow.md) | M | A clean clone plus `./localPipeline.sh` exits 0; the CI job calls the same script. | pipeline: [localPipeline.sh](../localPipeline.sh), called by [ci.yml](../.github/workflows/ci.yml) |
| REQ-013 | No container image unless needed. | W-06 | M | The repo has no Dockerfile, and no workflow publishes images. | review (no Dockerfile, no image publishing in the workflows) |
| REQ-015 | Touch controls on phones and tablets: a virtual joystick to move, drag to look, and buttons for run, enter/leave the car and fly. | Owner 2026-12-14 | M | On a touch device (Playwright with touch emulation), the on-screen controls show; dragging the left joystick moves the player; tapping the car button within 3 m of the car enters it. On a desktop with a mouse they stay hidden. | planned: unit (touch input mapping) + e2e (touch emulation) |
| REQ-014 | Versions stay below 1.0.0; every commit bumps the patch version. | W-04, W-10 | M | `VERSION` changes in every commit, and the major number stays 0. | pipeline check: [tools/check_version.py](../tools/check_version.py) (`--against-parent` in CI), tested by [test_check_version.py](../tests/tools/test_check_version.py) |

## Assumptions (to confirm)

- **A-1** "Turnerschule" means the school at **Turnerstraße 46** in Waldtrudering. In OSM it is 7 unnamed `building=school` ways with that address. The name "Grundschule an der Turnerstraße" is assumed and not yet confirmed from data.
- **A-2** The MVP is tuned for desktop browsers, but it must be playable on phones and tablets with touch controls (REQ-015, owner 2026-12-14). Phone performance tiers are [post-MVP work](tech.md#b18-performance-devices-and-look-research-2026-12-14).
- **A-3** The car is a generic, original-looking model (Kenney Car Kit), not a real brand.
- **A-4** Gardens are walkable. There is no fence data in LoD2, and hedges come from OSM only.

## Challenged points

- **REQ-001:** "within 15 s" depends on the hardware. The CI check runs headless with SwiftShader, which is slow, so CI measures only "no errors and a scene ready flag", and the timing is a manual check.
- **[AGENTS.md](../AGENTS.md) vs [workflow.md](workflow.md):** [AGENTS.md](../AGENTS.md) requires 99 % line coverage; the workflow asks for 95 %. The stricter **99 %** applies. Decided in D-007 ([plan.md](plan.md)): files that are excluded from coverage are listed by name, each with its reason, in `vitest.config.ts`. The 99 % gate runs in `localPipeline.sh` for TypeScript and Python.
- **[AGENTS.md](../AGENTS.md) declares Shell and Python only.** The browser client runs as JavaScript in the browser: it is written in TypeScript (D-001) and uses GLSL for shaders. This is recorded in [tech.md B2](tech.md#b2-stack-decisions).
