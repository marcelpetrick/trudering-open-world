# Testing strategy

This page says which tests the project has, when to write which, and how the pipeline keeps them complete ([REQ-044](requirements.md#requirements)).

## Goal

- Every requirement that is marked as done has at least one automated test.
- Everything a player can see or do also has an end-to-end test that runs the built game.
- A change that breaks the game turns the pipeline red.

## Test levels

| Level | Checks | Tool | Where | Runs in |
|---|---|---|---|---|
| Unit | One rule or calculation: physics, damage curve, gait, traffic rules, sound parameters | Vitest | [tests/unit/](../tests/unit/) | every run |
| Pipeline unit and integration | The world build on small fixtures: roads, signs, trees, buildings | pytest, `node --test` | [tests/pipeline/](../tests/pipeline/) | every run |
| Acceptance on the shipped data | The real world files: counts, positions, shares of tree types | pytest, Vitest | [test_world_acceptance.py](../tests/pipeline/test_world_acceptance.py), [collision.real.test.ts](../tests/unit/collision.real.test.ts) | every run |
| Tools | The project's own scripts, such as the version and licence checks | pytest | [tests/tools/](../tests/tools/) | every run |
| End to end | A player's journey in the built game: walk, drive, crash, repair, picnic, touch controls. [journeys.spec.ts](../tests/e2e/journeys.spec.ts) plays whole journeys with the keyboard and by touch | Playwright | [tests/e2e/](../tests/e2e/) | every run; on GitHub in three shards, and one job for the touch devices |
| Scenes | A fixed camera and a manual clock: exact behaviour and reference pictures | Playwright | [tests/e2e/scenes/](../tests/e2e/scenes/) | every run; on GitHub in a job of their own, driving and movement with the full-game tests |
| Performance | Frame time on a real graphics card | Playwright | [tests/perf/](../tests/perf/) | by hand, see [perf.md](perf.md) |

## Which test to write

1. Start from the acceptance criterion of the requirement. Write one test that fails without the change.
2. Put a rule with numbers into a pure function. Test it in a unit test on both sides of every limit.
3. Test the wiring once in the built game. Read the state from `window.__game`, not from pixels.
4. Compare a picture only when the look itself is the result. Use a scene with a fixed camera and at most 1 % different pixels.
5. For a defect, first write the test that shows it.
6. Link the test in the "Verified by" column of [requirements.md](requirements.md).

## Rules that keep tests reliable

- Wait for a state or for game time, never for a fixed time on the clock.
- Use seeded random numbers. The same input gives the same result.
- Tests never play sound (`?volume=0` and `--mute-audio`).
- A test changes nothing outside its own temporary folder.
- Look at a new reference picture by eye before you commit it.
- Scene pages (`?scene=1`) have no minimap, so a reference picture shows the 3D view alone ([REQ-054](requirements.md#requirements)). Test the map in [minimap.spec.ts](../tests/e2e/minimap.spec.ts), which loads the game without `scene`.

## What the pipeline checks

[localPipeline.sh](../localPipeline.sh) runs all levels except performance. It stops at the first failure. These gates keep the tests complete:

| Gate | Fails when |
|---|---|
| Lints and audits ([REQ-046](requirements.md#requirements), [D-027](decisions.md#d-027-best-practice-linters-and-audits)) | ESLint (type-aware), Ruff, Black, mypy `--strict`, Prettier, markdownlint, ShellCheck, shfmt, yamllint, actionlint, typos or zizmor reports a finding, or pip-audit or npm audit (level high) reports a known vulnerability |
| Coverage ([REQ-045](requirements.md#requirements)) | too few lines or branches run in a test, see [Coverage gates](#coverage-gates) |
| [check_requirement_tests.py](../tools/check_requirement_tests.py) ([REQ-074](requirements.md#requirements)) | a done requirement has no test, a linked test is missing, a test file runs in no CI job, or the [table](#tests-of-each-requirement) is old |
| Reference pictures | more than 1 % of the pixels differ |
| Frame budget | the start view needs more draw calls or triangles than the limit in [smoke.spec.ts](../tests/e2e/smoke.spec.ts) |
| [Performance regression budget](perf.md#check-a-performance-budget) | start-view draw calls or triangles, built JavaScript bytes, or shipped world bytes grow by more than 10 % over the [baseline](../tests/perf/baseline.json) |

Run one level alone while you work:

```sh
npx vitest run tests/unit/car
.venv/bin/python -m pytest tests/pipeline
npm run build && npx playwright test tests/e2e/car.spec.ts
python3 tools/check_requirement_tests.py
```

The last command prints how many requirements are finished and which ones are not.

## Coverage gates

Every executable line of the project's own production code runs in a test ([REQ-045](requirements.md#requirements)). Tests, dependencies and generated files do not count. The one tool outside the gates is `tools/capture_clip.ts`: it only drives a browser to record the teaser clips by hand, and its timeline `tools/clipTimeline.ts` is in the TypeScript gate.

| Code | Tool and setting | Lines | Branches |
|---|---|---|---|
| TypeScript in `src/` and `tools/clipTimeline.ts` | Vitest, `thresholds` in [vitest.config.ts](../vitest.config.ts) | gate: 100 % | gate: 99 %, and 100 % for `src/cats/` |
| `pipeline/*.mjs` | `node --test --test-coverage-lines=100 --test-coverage-branches=100` | gate: 100 % | gate: 100 % |
| Python in `tools/`, `pipeline/`, `scripts/` | `pytest --cov-branch --cov-fail-under=100` | gate: 100 % | gate: 100 % (lines and branches count together) |
| All three together | [tools/coverage_total.py](../tools/coverage_total.py) adds covered and total counts (no averages, no rounding before the check) and writes the README badges | gate: 99 % | gate: 99 % |

To see what a gate misses:

1. Run `npm test`. The table lists each file below 100 % with its uncovered lines in the last column.
2. Run `.venv/bin/python -m pytest -q --cov=tools --cov=pipeline --cov=scripts --cov-branch --cov-report=term-missing`. The `Missing` column lists lines, and branches as `from->to`.
3. Write a test that checks the result of the missing line or branch. Do not hide a line with a pragma.

The step is done when the gate prints no missing line and `./localPipeline.sh` goes on to the next step.

### Coverage exclusions

These files leave the Vitest gate because they need WebGL, a page or Web Audio. Their logic lives in unit-tested modules. The end-to-end test in the last column runs each file in the built game.

| File | Needs | Covered by |
|---|---|---|
| `src/main.ts` | WebGL, the page and its events | every end-to-end test, first [smoke.spec.ts](../tests/e2e/smoke.spec.ts) |
| `src/loadWorld.ts` | `fetch`, `document.baseURI`, the image and glTF loaders | [smoke.spec.ts](../tests/e2e/smoke.spec.ts) |
| `src/signs/index.ts` | WebGL and a canvas | [signs.spec.ts](../tests/e2e/signs.spec.ts) |
| `src/signs/wire.ts` | WebGL and the page | [signs.spec.ts](../tests/e2e/signs.spec.ts) |
| `src/signs/load.ts` | `fetch` and `document.baseURI` | [signs.spec.ts](../tests/e2e/signs.spec.ts) |
| `src/audio/webAudio.ts` | a real `AudioContext` | [audio.spec.ts](../tests/e2e/audio.spec.ts) |
| `src/roads/load.ts` | `fetch`, the texture loader and a `Worker` | [scenes/roads.spec.ts](../tests/e2e/scenes/roads.spec.ts) |
| `src/trees/textures.ts` | a browser image and `document` | [trees.spec.ts](../tests/e2e/trees.spec.ts) |
| `src/touch/dom.ts` | Pointer Events, layout and pointer capture | [touch.spec.ts](../tests/e2e/touch.spec.ts) |
| `src/look/facadeMaterial.ts`, `src/look/groundMaterial.ts`, `src/look/sky.ts`, `src/look/install.ts` | WebGL shaders, PMREM and renderer checks | [look.spec.ts](../tests/e2e/look.spec.ts) |
| `src/look/load.ts` | `fetch` and the texture loader | [look.spec.ts](../tests/e2e/look.spec.ts) |

Before you add a file to this list, move its pure logic into a tested module. For example, the road worker runs in a unit test with a stand-in for the worker scope ([roadViewWorker.test.ts](../tests/unit/roads/roadViewWorker.test.ts)), and the street-sign shader edit is tested in [shader.test.ts](../tests/unit/signs/shader.test.ts).

## Tests of each requirement

This table shows which tests prove a requirement, and in which CI jobs they run ([REQ-074](requirements.md#requirements)). A test belongs to a requirement when it names it: `REQ-022` in the title of a test, in the comment at the top of the file, or in a Python docstring.

1. Name the requirement in each new test.
2. Run `python3 tools/check_requirement_tests.py --write`. It writes the table.
3. Commit the table with the test. The pipeline fails when the table is old, when a finished requirement has no test, or when a test file runs in no CI job.

<!-- requirement-tests: begin, written by tools/check_requirement_tests.py --write -->

| Requirement | Unit | Integration | Browser | Acceptance | CI jobs |
|---|---|---|---|---|---|
| REQ-001 | [look/buildingLod](../tests/unit/look/buildingLod.test.ts), [world](../tests/unit/world.test.ts) | – | [look](../tests/e2e/look.spec.ts), [scenes/production](../tests/e2e/scenes/production.spec.ts), [scenes/street](../tests/e2e/scenes/street.spec.ts), [smoke](../tests/e2e/smoke.spec.ts) | – | checks, e2e 1/3 to 3/3, scenes |
| REQ-002 | – | [build](../tests/pipeline/test_build.py) | – | [world_acceptance](../tests/pipeline/test_world_acceptance.py) | checks |
| REQ-003 (not finished) | – | [build](../tests/pipeline/test_build.py), [edges](../tests/pipeline/test_edges.py) | – | – | checks |
| REQ-004 | [world](../tests/unit/world.test.ts) | [build](../tests/pipeline/test_build.py) | – | [world_acceptance](../tests/pipeline/test_world_acceptance.py) | checks |
| REQ-005 | [walker](../tests/unit/walker.test.ts) | – | [scenes/clock](../tests/e2e/scenes/clock.spec.ts), [scenes/movement](../tests/e2e/scenes/movement.spec.ts), [walk](../tests/e2e/walk.spec.ts) | [collision](../tests/unit/collision.real.test.ts) | checks, e2e 1/3 to 3/3, scenes |
| REQ-006 | [car/physics](../tests/unit/car/physics.test.ts), [mode](../tests/unit/mode.test.ts) | – | [car](../tests/e2e/car.spec.ts), [car_feel](../tests/e2e/car_feel.spec.ts), [scenes/movement](../tests/e2e/scenes/movement.spec.ts), [scenes/street](../tests/e2e/scenes/street.spec.ts) | [car/world](../tests/unit/car/world.real.test.ts) | checks, e2e 1/3 to 3/3, scenes |
| REQ-007 (not finished) | – | – | – | – | – |
| REQ-008 | [pogo/follow](../tests/unit/pogo/follow.test.ts), [ui/releases](../tests/unit/ui/releases.test.ts) | – | [cats](../tests/e2e/cats.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-009 | [audio/credits](../tests/unit/audio/credits.test.ts), [ui/assets](../tests/unit/ui/assets.test.ts), [world](../tests/unit/world.test.ts) | [build](../tests/pipeline/test_build.py) | [car](../tests/e2e/car.spec.ts), [smoke](../tests/e2e/smoke.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-010 | [check_spdx](../tests/tools/test_check_spdx.py) | – | – | – | checks |
| REQ-011 | [local_pipeline](../tests/tools/test_local_pipeline.py) | – | – | – | checks |
| REQ-012 | [git_isolation](../tests/tools/test_git_isolation.py), [local_pipeline](../tests/tools/test_local_pipeline.py) | – | – | – | checks |
| REQ-013 | [local_pipeline](../tests/tools/test_local_pipeline.py) | – | – | – | checks |
| REQ-015 | [input](../tests/unit/input.test.ts), [orbitCamera](../tests/unit/orbitCamera.test.ts), [touch/core](../tests/unit/touch/core.test.ts), [walker](../tests/unit/walker.test.ts) | – | [touch](../tests/e2e/touch.spec.ts), [touch_desktop](../tests/e2e/touch_desktop.spec.ts) | – | checks, e2e 1/3 to 3/3, touch |
| REQ-014 | [check_version](../tests/tools/test_check_version.py) | – | – | – | checks |
| REQ-016 | [signs/atlas](../tests/unit/signs/atlas.test.ts), [signs/layout](../tests/unit/signs/layout.test.ts), [signs/streetLookup](../tests/unit/signs/streetLookup.test.ts) | [signs](../tests/pipeline/test_signs.py) | [signs](../tests/e2e/signs.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-017 | [fetch_osm](../tests/tools/test_fetch_osm.py), [car/ground](../tests/unit/car/ground.test.ts), [roads/height](../tests/unit/roads/height.test.ts) | [build](../tests/pipeline/test_build.py), [roadgraph](../tests/pipeline/test_roadgraph.py), [roads](../tests/pipeline/test_roads.py), [roadwidth](../tests/pipeline/test_roadwidth.py) | [scenes/roads](../tests/e2e/scenes/roads.spec.ts), [smoke](../tests/e2e/smoke.spec.ts) | – | checks, e2e 1/3 to 3/3, scenes |
| REQ-018 (not finished) | [street/parkedCars](../tests/unit/street/parkedCars.test.ts) | [parking](../tests/pipeline/test_parking.py), [roads](../tests/pipeline/test_roads.py), [streetlife](../tests/pipeline/test_streetlife.py) | [scenes/richcity](../tests/e2e/scenes/richcity.spec.ts), [streetlife-world](../tests/e2e/streetlife-world.spec.ts) | – | checks, e2e 1/3 to 3/3, scenes |
| REQ-019 | [audio/bridge](../tests/unit/audio/bridge.test.ts), [audio/car](../tests/unit/audio/car.test.ts), [touch/core](../tests/unit/touch/core.test.ts), [ui/soundLabel](../tests/unit/ui/soundLabel.test.ts) | – | [audio](../tests/e2e/audio.spec.ts), [touch](../tests/e2e/touch.spec.ts) | – | checks, e2e 1/3 to 3/3, touch |
| REQ-020 | [car/damage](../tests/unit/car/damage.test.ts), [car/dents](../tests/unit/car/dents.test.ts), [car/session](../tests/unit/car/session.test.ts) | – | [car_damage](../tests/e2e/car_damage.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-021 | [ui/minimap](../tests/unit/ui/minimap.test.ts) | [streetlife](../tests/pipeline/test_streetlife.py) | [scenes/streetlife](../tests/e2e/scenes/streetlife.spec.ts), [smoke](../tests/e2e/smoke.spec.ts), [streetlife-world](../tests/e2e/streetlife-world.spec.ts) | – | checks, e2e 1/3 to 3/3, scenes |
| REQ-022 | [street/speedTrap](../tests/unit/street/speedTrap.test.ts) | [streetlife](../tests/pipeline/test_streetlife.py) | [scenes/streetlife](../tests/e2e/scenes/streetlife.spec.ts), [streetlife-world](../tests/e2e/streetlife-world.spec.ts) | – | checks, e2e 1/3 to 3/3, scenes |
| REQ-023 | [world](../tests/unit/world.test.ts) | – | [look](../tests/e2e/look.spec.ts), [scenes/look](../tests/e2e/scenes/look.spec.ts), [smoke](../tests/e2e/smoke.spec.ts) | – | checks, e2e 1/3 to 3/3, scenes |
| REQ-024 | [trees/index](../tests/unit/trees/index.test.ts), [world](../tests/unit/world.test.ts) | – | [trees](../tests/e2e/trees.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-025 | [character/gait](../tests/unit/character/gait.test.ts) | – | [walk_anim](../tests/e2e/walk_anim.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-026 | [npc/crowd](../tests/unit/npc/crowd.test.ts), [npc/crowdSimulation](../tests/unit/npc/crowdSimulation.test.ts), [npc/crowdStep](../tests/unit/npc/crowdStep.test.ts), [npc/fullLinks](../tests/unit/npc/fullLinks.test.ts), [npc/simulation](../tests/unit/npc/simulation.test.ts), [npc/walkRound](../tests/unit/npc/walkRound.test.ts) | [roadgraph](../tests/pipeline/test_roadgraph.py) | [traffic](../tests/e2e/traffic.spec.ts) | [npc/pieces](../tests/unit/npc/pieces.real.test.ts) | checks, e2e 1/3 to 3/3 |
| REQ-027 | [car/physics](../tests/unit/car/physics.test.ts), [car/session](../tests/unit/car/session.test.ts) | – | [car_surface](../tests/e2e/car_surface.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-028 | [audio/bridge](../tests/unit/audio/bridge.test.ts), [npc/carAi](../tests/unit/npc/carAi.test.ts), [npc/index](../tests/unit/npc/index.test.ts), [npc/pedestrianAi](../tests/unit/npc/pedestrianAi.test.ts), [npc/simulationAi](../tests/unit/npc/simulationAi.test.ts) | – | [audio](../tests/e2e/audio.spec.ts), [npc_ai](../tests/e2e/npc_ai.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-029 | [ui/fps](../tests/unit/ui/fps.test.ts) | – | [repair_fps](../tests/e2e/repair_fps.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-030 | [car/model](../tests/unit/car/model.test.ts), [car/repair](../tests/unit/car/repair.test.ts), [input](../tests/unit/input.test.ts) | – | [repair_fps](../tests/e2e/repair_fps.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-031 | [audio/facade](../tests/unit/audio/facade.test.ts), [npc/bubbles](../tests/unit/npc/bubbles.test.ts), [npc/collision](../tests/unit/npc/collision.test.ts), [npc/crowdStep](../tests/unit/npc/crowdStep.test.ts), [npc/index](../tests/unit/npc/index.test.ts), [npc/pedestrianSafety](../tests/unit/npc/pedestrianSafety.test.ts), [npc/shout](../tests/unit/npc/shout.test.ts), [npc/simulationAi](../tests/unit/npc/simulationAi.test.ts), [npc/vehicles](../tests/unit/npc/vehicles.test.ts) | – | [npc_ai](../tests/e2e/npc_ai.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-032 | [roads/mesh](../tests/unit/roads/mesh.test.ts) | [alkis](../tests/pipeline/test_alkis.py), [roadgraph](../tests/pipeline/test_roadgraph.py), [streetlife](../tests/pipeline/test_streetlife.py) | [scenes/roads](../tests/e2e/scenes/roads.spec.ts), [scenes/streetlife](../tests/e2e/scenes/streetlife.spec.ts), [smoke](../tests/e2e/smoke.spec.ts) | – | checks, e2e 1/3 to 3/3, scenes |
| REQ-033 (not finished) | [look/buildings](../tests/unit/look/buildings.test.ts), [look/facadeGeometry](../tests/unit/look/facadeGeometry.test.ts), [look/houseFit](../tests/unit/look/houseFit.test.ts), [look/houseRules](../tests/unit/look/houseRules.test.ts), [look/surfaces](../tests/unit/look/surfaces.test.ts), [look/worldAudit](../tests/unit/look/worldAudit.test.ts), [street/barrierLook](../tests/unit/street/barrierLook.test.ts) | [house_rules](../tests/pipeline/test_house_rules.py) | [scenes/houses](../tests/e2e/scenes/houses.spec.ts) | [look/worldAudit](../tests/unit/look/worldAudit.real.test.ts) | checks, scenes |
| REQ-034 (not finished) | [look/surfaces](../tests/unit/look/surfaces.test.ts) | [appearance](../tests/pipeline/test_appearance.py), [house_rules](../tests/pipeline/test_house_rules.py) | [scenes/houses](../tests/e2e/scenes/houses.spec.ts) | – | checks, scenes |
| REQ-035 | [audio/facade](../tests/unit/audio/facade.test.ts), [cats/index](../tests/unit/cats/index.test.ts), [npc/simulationAi](../tests/unit/npc/simulationAi.test.ts), [picnic/model](../tests/unit/picnic/model.test.ts), [picnic/placement](../tests/unit/picnic/placement.test.ts), [picnic/pose](../tests/unit/picnic/pose.test.ts), [picnic/state](../tests/unit/picnic/state.test.ts) | – | [scenes/picnic](../tests/e2e/scenes/picnic.spec.ts), [touch](../tests/e2e/touch.spec.ts) | – | checks, scenes, touch |
| REQ-036 | [car/damage](../tests/unit/car/damage.test.ts), [car/panelModel](../tests/unit/car/panelModel.test.ts), [car/roadDamage](../tests/unit/car/roadDamage.test.ts), [car/session](../tests/unit/car/session.test.ts), [fx/explosion](../tests/unit/fx/explosion.test.ts), [fx/panelDebris](../tests/unit/fx/panelDebris.test.ts), [npc/wrecks](../tests/unit/npc/wrecks.test.ts) | – | [scenes/car_damage](../tests/e2e/scenes/car_damage.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-037 | – | [alkis](../tests/pipeline/test_alkis.py), [build](../tests/pipeline/test_build.py), [trees](../tests/pipeline/test_trees.py) | [tree-clearance](../tests/e2e/tree-clearance.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-038 | [audio/facade](../tests/unit/audio/facade.test.ts), [car/dangling](../tests/unit/car/dangling.test.ts), [car/scrape](../tests/unit/car/scrape.test.ts), [car/wheelStages](../tests/unit/car/wheelStages.test.ts), [fx/panelDebris](../tests/unit/fx/panelDebris.test.ts), [fx/sparks](../tests/unit/fx/sparks.test.ts) | – | [scenes/car_scrape](../tests/e2e/scenes/car_scrape.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-039 | [audio/crash](../tests/unit/audio/crash.test.ts), [audio/facade](../tests/unit/audio/facade.test.ts), [car/wreckWall](../tests/unit/car/wreckWall.test.ts), [fx/index](../tests/unit/fx/index.test.ts), [fx/panelDebris](../tests/unit/fx/panelDebris.test.ts), [fx/shake](../tests/unit/fx/shake.test.ts), [fx/wreckFx](../tests/unit/fx/wreckFx.test.ts), [npc/carAi](../tests/unit/npc/carAi.test.ts), [npc/collision](../tests/unit/npc/collision.test.ts), [npc/flight](../tests/unit/npc/flight.test.ts), [npc/index](../tests/unit/npc/index.test.ts), [npc/look](../tests/unit/npc/look.test.ts), [npc/pedestrianSafety](../tests/unit/npc/pedestrianSafety.test.ts), [npc/pileup](../tests/unit/npc/pileup.test.ts), [npc/simulationWrecks](../tests/unit/npc/simulationWrecks.test.ts), [npc/wreckPosts](../tests/unit/npc/wreckPosts.test.ts), [npc/wrecks](../tests/unit/npc/wrecks.test.ts) | – | [scenes/traffic_crash](../tests/e2e/scenes/traffic_crash.spec.ts) | – | checks, scenes |
| REQ-040 | [trees/geometry](../tests/unit/trees/geometry.test.ts), [trees/variants](../tests/unit/trees/variants.test.ts) | [species](../tests/pipeline/test_species.py) | [scenes/trees](../tests/e2e/scenes/trees.spec.ts), [trees](../tests/e2e/trees.spec.ts) | – | checks, e2e 1/3 to 3/3, scenes |
| REQ-041 | [car/damage](../tests/unit/car/damage.test.ts), [car/postCollision](../tests/unit/car/postCollision.test.ts), [car/wreckWall](../tests/unit/car/wreckWall.test.ts), [fx/explosion](../tests/unit/fx/explosion.test.ts), [fx/index](../tests/unit/fx/index.test.ts), [fx/sparks](../tests/unit/fx/sparks.test.ts), [npc/flight](../tests/unit/npc/flight.test.ts), [npc/lights](../tests/unit/npc/lights.test.ts), [npc/simulationWrecks](../tests/unit/npc/simulationWrecks.test.ts), [npc/wreckPosts](../tests/unit/npc/wreckPosts.test.ts), [street/postLook](../tests/unit/street/postLook.test.ts), [street/postPose](../tests/unit/street/postPose.test.ts), [street/posts](../tests/unit/street/posts.test.ts) | – | [scenes/posts](../tests/e2e/scenes/posts.spec.ts), [scenes/traffic_crash](../tests/e2e/scenes/traffic_crash.spec.ts) | – | checks, scenes |
| REQ-042 | [audio/car](../tests/unit/audio/car.test.ts), [audio/crash](../tests/unit/audio/crash.test.ts), [audio/engine](../tests/unit/audio/engine.test.ts), [audio/facade](../tests/unit/audio/facade.test.ts), [car/bodyMotion](../tests/unit/car/bodyMotion.test.ts), [car/handling](../tests/unit/car/handling.test.ts), [car/physics](../tests/unit/car/physics.test.ts), [car/session](../tests/unit/car/session.test.ts), [car/tyres](../tests/unit/car/tyres.test.ts) | – | [audio](../tests/e2e/audio.spec.ts), [car_feel](../tests/e2e/car_feel.spec.ts), [scenes/car_scrape](../tests/e2e/scenes/car_scrape.spec.ts), [scenes/car_tyres](../tests/e2e/scenes/car_tyres.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-043 | [character](../tests/unit/character.test.ts), [character/gait](../tests/unit/character/gait.test.ts), [character/motion](../tests/unit/character/motion.test.ts), [character/pose](../tests/unit/character/pose.test.ts), [character/realism](../tests/unit/character/realism.test.ts), [character/transitions](../tests/unit/character/transitions.test.ts), [walker](../tests/unit/walker.test.ts) | – | [scenes/walk_anim](../tests/e2e/scenes/walk_anim.spec.ts), [walk_anim](../tests/e2e/walk_anim.spec.ts) | – | checks, e2e 1/3 to 3/3, scenes |
| REQ-044 | [check_requirement_tests](../tests/tools/test_check_requirement_tests.py) | – | – | – | checks |
| REQ-045 | [coverage_total](../tests/tools/test_coverage_total.py), [local_pipeline](../tests/tools/test_local_pipeline.py), [roads/roadViewWorker](../tests/unit/roads/roadViewWorker.test.ts), [signs/shader](../tests/unit/signs/shader.test.ts) | – | – | – | checks |
| REQ-046 | [local_pipeline](../tests/tools/test_local_pipeline.py) | – | – | – | checks |
| REQ-047 | [audio/boing](../tests/unit/audio/boing.test.ts), [audio/facade](../tests/unit/audio/facade.test.ts), [cats/index](../tests/unit/cats/index.test.ts), [cats/model](../tests/unit/cats/model.test.ts), [input](../tests/unit/input.test.ts), [mode](../tests/unit/mode.test.ts), [pogo/follow](../tests/unit/pogo/follow.test.ts), [pogo/model](../tests/unit/pogo/model.test.ts), [pogo/physics](../tests/unit/pogo/physics.test.ts), [pogo/pose](../tests/unit/pogo/pose.test.ts), [pogo/rules](../tests/unit/pogo/rules.test.ts) | – | [scenes/pogo](../tests/e2e/scenes/pogo.spec.ts), [touch](../tests/e2e/touch.spec.ts) | – | checks, scenes, touch |
| REQ-048 | [input](../tests/unit/input.test.ts), [ui/controls](../tests/unit/ui/controls.test.ts), [ui/help](../tests/unit/ui/help.test.ts) | – | [help](../tests/e2e/help.spec.ts), [touch](../tests/e2e/touch.spec.ts) | – | checks, e2e 1/3 to 3/3, touch |
| REQ-049 | [game/worldArea](../tests/unit/game/worldArea.test.ts), [npc/lights](../tests/unit/npc/lights.test.ts), [world](../tests/unit/world.test.ts) | [area](../tests/pipeline/test_area.py) | [scenes/area_edge](../tests/e2e/scenes/area_edge.spec.ts), [budget](../tests/perf/budget.spec.ts) | [world_acceptance](../tests/pipeline/test_world_acceptance.py) | checks, e2e 1/3, scenes |
| REQ-050 | [car/carPaint](../tests/unit/car/carPaint.test.ts), [missions/director](../tests/unit/missions/director.test.ts), [missions/errands](../tests/unit/missions/errands.test.ts), [missions/guide](../tests/unit/missions/guide.test.ts), [missions/install](../tests/unit/missions/install.test.ts), [missions/load](../tests/unit/missions/load.test.ts), [missions/marker](../tests/unit/missions/marker.test.ts), [missions/mission](../tests/unit/missions/mission.test.ts), [missions/paint](../tests/unit/missions/paint.test.ts), [missions/people](../tests/unit/missions/people.test.ts), [missions/places](../tests/unit/missions/places.test.ts), [missions/score](../tests/unit/missions/score.test.ts), [missions/shopSigns](../tests/unit/missions/shopSigns.test.ts), [missions/streets](../tests/unit/missions/streets.test.ts), [ui/controls](../tests/unit/ui/controls.test.ts), [ui/maps](../tests/unit/ui/maps.test.ts), [ui/minimap](../tests/unit/ui/minimap.test.ts), [ui/missionHud](../tests/unit/ui/missionHud.test.ts), [ui/missionResult](../tests/unit/ui/missionResult.test.ts), [ui/missionText](../tests/unit/ui/missionText.test.ts), [ui/paintOverlay](../tests/unit/ui/paintOverlay.test.ts), [ui/vehicleOverlay](../tests/unit/ui/vehicleOverlay.test.ts) | [build](../tests/pipeline/test_build.py), [shops](../tests/pipeline/test_shops.py) | [missions](../tests/e2e/missions.spec.ts), [scenes/missions](../tests/e2e/scenes/missions.spec.ts) | [shops_acceptance](../tests/pipeline/test_shops_acceptance.py), [missions/missions](../tests/unit/missions/missions.real.test.ts) | checks, e2e 1/3 to 3/3, scenes |
| REQ-051 | [cut_siren_loop](../tests/tools/test_cut_siren_loop.py), [audio/credits](../tests/unit/audio/credits.test.ts), [audio/facade](../tests/unit/audio/facade.test.ts), [audio/siren](../tests/unit/audio/siren.test.ts), [npc/simulationPolice](../tests/unit/npc/simulationPolice.test.ts), [police/chase](../tests/unit/police/chase.test.ts), [police/detour](../tests/unit/police/detour.test.ts), [police/drive](../tests/unit/police/drive.test.ts), [police/model](../tests/unit/police/model.test.ts), [police/onFoot](../tests/unit/police/onFoot.test.ts), [police/patrol](../tests/unit/police/patrol.test.ts), [police/queue](../tests/unit/police/queue.test.ts), [police/route](../tests/unit/police/route.test.ts), [police/sight](../tests/unit/police/sight.test.ts), [police/steer](../tests/unit/police/steer.test.ts), [police/table](../tests/unit/police/table.test.ts), [police/vehicleSize](../tests/unit/police/vehicleSize.test.ts), [street/parkedCars](../tests/unit/street/parkedCars.test.ts), [street/shoved](../tests/unit/street/shoved.test.ts), [ui/help](../tests/unit/ui/help.test.ts), [ui/hudBottom](../tests/unit/ui/hudBottom.test.ts), [ui/minimap](../tests/unit/ui/minimap.test.ts), [ui/policeBanner](../tests/unit/ui/policeBanner.test.ts) | – | [help](../tests/e2e/help.spec.ts), [police](../tests/e2e/police.spec.ts) | [police/drive](../tests/unit/police/drive.real.test.ts) | checks, e2e 1/3 to 3/3 |
| REQ-052 | [car/damageOption](../tests/unit/car/damageOption.test.ts), [game/options](../tests/unit/game/options.test.ts), [police/chase](../tests/unit/police/chase.test.ts), [police/custody](../tests/unit/police/custody.test.ts), [police/patrol](../tests/unit/police/patrol.test.ts), [ui/aboutOverlay](../tests/unit/ui/aboutOverlay.test.ts), [ui/controls](../tests/unit/ui/controls.test.ts), [ui/minimap](../tests/unit/ui/minimap.test.ts), [ui/optionsOverlay](../tests/unit/ui/optionsOverlay.test.ts), [ui/speedometer](../tests/unit/ui/speedometer.test.ts) | – | [arrest](../tests/e2e/arrest.spec.ts), [options](../tests/e2e/options.spec.ts), [police](../tests/e2e/police.spec.ts), [speedometer](../tests/e2e/speedometer.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-053 | [ui/aboutOverlay](../tests/unit/ui/aboutOverlay.test.ts), [ui/controls](../tests/unit/ui/controls.test.ts), [ui/help](../tests/unit/ui/help.test.ts), [ui/libraries](../tests/unit/ui/libraries.test.ts) | – | [help](../tests/e2e/help.spec.ts), [touch](../tests/e2e/touch.spec.ts) | – | checks, e2e 1/3 to 3/3, touch |
| REQ-054 | [ui/controls](../tests/unit/ui/controls.test.ts), [ui/minimap](../tests/unit/ui/minimap.test.ts) | – | [minimap](../tests/e2e/minimap.spec.ts), [scenes/minimap](../tests/e2e/scenes/minimap.spec.ts), [scenes/production](../tests/e2e/scenes/production.spec.ts) | – | checks, e2e 1/3 to 3/3, scenes |
| REQ-055 | [ui/aboutOverlay](../tests/unit/ui/aboutOverlay.test.ts), [ui/changelogOverlay](../tests/unit/ui/changelogOverlay.test.ts), [ui/controls](../tests/unit/ui/controls.test.ts), [ui/help](../tests/unit/ui/help.test.ts), [ui/releases](../tests/unit/ui/releases.test.ts) | – | [changelog](../tests/e2e/changelog.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-056 | [car/kerbHop](../tests/unit/car/kerbHop.test.ts), [car/vehicleModels](../tests/unit/car/vehicleModels.test.ts), [car/vehicles](../tests/unit/car/vehicles.test.ts) | – | [vehicles](../tests/e2e/vehicles.spec.ts) | [car/kerbHop](../tests/unit/car/kerbHop.real.test.ts) | checks, e2e 1/3 to 3/3 |
| REQ-057 | [audio/bridge](../tests/unit/audio/bridge.test.ts), [audio/facade](../tests/unit/audio/facade.test.ts), [audio/propeller](../tests/unit/audio/propeller.test.ts), [game/playerPlace](../tests/unit/game/playerPlace.test.ts), [game/vehicleSize](../tests/unit/game/vehicleSize.test.ts), [input](../tests/unit/input.test.ts), [plane/camera](../tests/unit/plane/camera.test.ts), [plane/escape](../tests/unit/plane/escape.test.ts), [plane/flight](../tests/unit/plane/flight.test.ts), [plane/landing](../tests/unit/plane/landing.test.ts), [plane/model](../tests/unit/plane/model.test.ts), [plane/outline](../tests/unit/plane/outline.test.ts), [plane/solids](../tests/unit/plane/solids.test.ts), [police/chase](../tests/unit/police/chase.test.ts), [police/patrol](../tests/unit/police/patrol.test.ts), [ui/controls](../tests/unit/ui/controls.test.ts), [ui/streetName](../tests/unit/ui/streetName.test.ts), [world](../tests/unit/world.test.ts) | – | [plane](../tests/e2e/plane.spec.ts), [scenes/area_edge](../tests/e2e/scenes/area_edge.spec.ts), [touch](../tests/e2e/touch.spec.ts) | [plane/solids](../tests/unit/plane/solids.real.test.ts) | checks, e2e 1/3 to 3/3, scenes, touch |
| REQ-058 | [audio/bridge](../tests/unit/audio/bridge.test.ts), [audio/facade](../tests/unit/audio/facade.test.ts), [audio/tracks](../tests/unit/audio/tracks.test.ts), [car/belt](../tests/unit/car/belt.test.ts), [car/crush](../tests/unit/car/crush.test.ts), [car/parts](../tests/unit/car/parts.test.ts), [car/swap](../tests/unit/car/swap.test.ts), [car/turret](../tests/unit/car/turret.test.ts), [car/vehicleBreaks](../tests/unit/car/vehicleBreaks.test.ts), [car/vehicleModels](../tests/unit/car/vehicleModels.test.ts), [car/vehicles](../tests/unit/car/vehicles.test.ts), [game/vehicleChoice](../tests/unit/game/vehicleChoice.test.ts), [game/vehicleSize](../tests/unit/game/vehicleSize.test.ts), [npc/vehicles](../tests/unit/npc/vehicles.test.ts), [police/vehicleSize](../tests/unit/police/vehicleSize.test.ts), [street/barriers](../tests/unit/street/barriers.test.ts), [street/breakRules](../tests/unit/street/breakRules.test.ts), [street/breakScene](../tests/unit/street/breakScene.test.ts), [street/breakables](../tests/unit/street/breakables.test.ts), [street/parkedCars](../tests/unit/street/parkedCars.test.ts), [ui/controls](../tests/unit/ui/controls.test.ts), [ui/paintOverlay](../tests/unit/ui/paintOverlay.test.ts), [ui/vehicleOverlay](../tests/unit/ui/vehicleOverlay.test.ts) | – | [vehicles](../tests/e2e/vehicles.spec.ts) | [street/breakables](../tests/unit/street/breakables.real.test.ts) | checks, e2e 1/3 to 3/3 |
| REQ-059 | [audio/crash](../tests/unit/audio/crash.test.ts), [car/breakThrough](../tests/unit/car/breakThrough.test.ts), [car/postCollision](../tests/unit/car/postCollision.test.ts), [car/vehicleBreaks](../tests/unit/car/vehicleBreaks.test.ts), [collision](../tests/unit/collision.test.ts), [npc/carAi](../tests/unit/npc/carAi.test.ts), [npc/simulationLying](../tests/unit/npc/simulationLying.test.ts), [police/vehicleSize](../tests/unit/police/vehicleSize.test.ts), [street/barrierLook](../tests/unit/street/barrierLook.test.ts), [street/barrierMesh](../tests/unit/street/barrierMesh.test.ts), [street/barriers](../tests/unit/street/barriers.test.ts), [street/breakRules](../tests/unit/street/breakRules.test.ts), [street/breakScene](../tests/unit/street/breakScene.test.ts), [street/breakables](../tests/unit/street/breakables.test.ts), [street/parkedCars](../tests/unit/street/parkedCars.test.ts), [street/pieces](../tests/unit/street/pieces.test.ts), [street/shoved](../tests/unit/street/shoved.test.ts), [street/things](../tests/unit/street/things.test.ts), [street/trunk](../tests/unit/street/trunk.test.ts), [trees/index](../tests/unit/trees/index.test.ts), [world](../tests/unit/world.test.ts) | – | [scenes/breakables](../tests/e2e/scenes/breakables.spec.ts) | [look/worldAudit](../tests/unit/look/worldAudit.real.test.ts), [npc/oncoming](../tests/unit/npc/oncoming.real.test.ts), [npc/pieces](../tests/unit/npc/pieces.real.test.ts), [npc/shovedLanes](../tests/unit/npc/shovedLanes.real.test.ts), [street/breakables](../tests/unit/street/breakables.real.test.ts) | checks, scenes |
| REQ-060 | [spdx_sbom](../tests/tools/test_spdx_sbom.py) | – | – | – | checks |
| REQ-061 | [audio/crash](../tests/unit/audio/crash.test.ts), [character/officer](../tests/unit/character/officer.test.ts), [game/options](../tests/unit/game/options.test.ts), [npc/bubbles](../tests/unit/npc/bubbles.test.ts), [police/arrest](../tests/unit/police/arrest.test.ts), [police/arrestLines](../tests/unit/police/arrestLines.test.ts), [police/arrestPlace](../tests/unit/police/arrestPlace.test.ts), [police/arrestStage](../tests/unit/police/arrestStage.test.ts), [police/arrestView](../tests/unit/police/arrestView.test.ts), [police/chase](../tests/unit/police/chase.test.ts), [police/custody](../tests/unit/police/custody.test.ts), [police/footpath](../tests/unit/police/footpath.test.ts), [police/model](../tests/unit/police/model.test.ts), [police/patrol](../tests/unit/police/patrol.test.ts), [police/squad](../tests/unit/police/squad.test.ts), [police/table](../tests/unit/police/table.test.ts), [ui/bigMap](../tests/unit/ui/bigMap.test.ts), [ui/maps](../tests/unit/ui/maps.test.ts), [ui/minimap](../tests/unit/ui/minimap.test.ts) | – | [arrest](../tests/e2e/arrest.spec.ts) | [police/squad](../tests/unit/police/squad.real.test.ts) | checks, e2e 1/3 to 3/3 |
| REQ-062 | [game/options](../tests/unit/game/options.test.ts), [ui/minimap](../tests/unit/ui/minimap.test.ts), [ui/optionsOverlay](../tests/unit/ui/optionsOverlay.test.ts), [ui/speedometer](../tests/unit/ui/speedometer.test.ts) | – | [minimap](../tests/e2e/minimap.spec.ts), [options](../tests/e2e/options.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-063 | [map/backdrop](../tests/unit/map/backdrop.test.ts), [map/budget](../tests/unit/map/budget.test.ts), [map/labels](../tests/unit/map/labels.test.ts), [map/navigator](../tests/unit/map/navigator.test.ts), [map/network](../tests/unit/map/network.test.ts), [map/view](../tests/unit/map/view.test.ts), [ui/aboutOverlay](../tests/unit/ui/aboutOverlay.test.ts), [ui/bigMap](../tests/unit/ui/bigMap.test.ts), [ui/controls](../tests/unit/ui/controls.test.ts), [ui/help](../tests/unit/ui/help.test.ts), [ui/maps](../tests/unit/ui/maps.test.ts), [ui/minimap](../tests/unit/ui/minimap.test.ts), [ui/speedometer](../tests/unit/ui/speedometer.test.ts) | – | [map](../tests/e2e/map.spec.ts), [speedometer](../tests/e2e/speedometer.spec.ts) | – | checks, e2e 1/3 to 3/3 |
| REQ-064 | [game/options](../tests/unit/game/options.test.ts), [touch/core](../tests/unit/touch/core.test.ts), [ui/modeLabel](../tests/unit/ui/modeLabel.test.ts), [ui/odometer](../tests/unit/ui/odometer.test.ts), [ui/optionsOverlay](../tests/unit/ui/optionsOverlay.test.ts), [ui/speedoFace](../tests/unit/ui/speedoFace.test.ts), [ui/speedoGauge](../tests/unit/ui/speedoGauge.test.ts), [ui/speedoLayout](../tests/unit/ui/speedoLayout.test.ts), [ui/speedometer](../tests/unit/ui/speedometer.test.ts) | – | [arrest](../tests/e2e/arrest.spec.ts), [speedometer](../tests/e2e/speedometer.spec.ts), [touch](../tests/e2e/touch.spec.ts) | – | checks, e2e 1/3 to 3/3, touch |
| REQ-074 | [check_requirement_tests](../tests/tools/test_check_requirement_tests.py), [local_pipeline](../tests/tools/test_local_pipeline.py), [playwright_port](../tests/tools/test_playwright_port.py) | – | [journeys](../tests/e2e/journeys.spec.ts), [touch](../tests/e2e/touch.spec.ts) | – | checks, e2e 1/3 to 3/3, touch |
| REQ-073 (not finished) | [car/collisionWork](../tests/unit/car/collisionWork.test.ts), [look/ground](../tests/unit/look/ground.test.ts), [look/tileImage](../tests/unit/look/tileImage.test.ts), [npc/index](../tests/unit/npc/index.test.ts), [perf/sceneStats](../tests/unit/perf/sceneStats.test.ts), [perf/scenes](../tests/unit/perf/scenes.test.ts), [roads/mesh](../tests/unit/roads/mesh.test.ts), [street/packing](../tests/unit/street/packing.test.ts), [trees/sort](../tests/unit/trees/sort.test.ts), [uploadSlots](../tests/unit/uploadSlots.test.ts) | – | – | – | checks |

Started by hand, so they prove no requirement:

- [tests/perf/bench.spec.ts](../tests/perf/bench.spec.ts) compares two builds on a quiet machine.
- [tests/perf/profile.spec.ts](../tests/perf/profile.spec.ts) measures frame times on a real graphics card.
- [tests/perf/scenes.spec.ts](../tests/perf/scenes.spec.ts) plays the typical scenes for a comparison on one machine.

<!-- requirement-tests: end -->

## Known gaps

| Gap | Reason | Plan |
|---|---|---|
| REQ-001 load time of 15 s | depends on the hardware | check by hand at a release |
| REQ-003 height of 20 sampled buildings | the shipped model has no building heights to compare with | add a small table of surveyed heights |
| Look and sound | a person has to judge them | the owner checks each release on the Pages site |
| TypeScript branch coverage | 61 of 6,766 branch outcomes in `src/` stay uncovered (2026-12-24); nearly all are defaults such as `?? 0` for values that the callers always supply | the gate keeps 99 %; remove a guard only with proof that it cannot be reached. `npx vitest run --coverage --coverage.reporter=html` shows each one in `coverage/index.html` |
| Mutation testing | set up with StrykerJS, but not run in the pipeline by owner decision ([MD-007](maintenance-deferrals.md)) | run one folder by hand, for example `npx stryker run --mutate "src/missions/**/*.ts"` (about 6 minutes); the report is in `reports/mutation/`. `npm run mutation` over all of `src/` still stops at one slow test |
