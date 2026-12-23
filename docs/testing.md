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
| End to end | A player's journey in the built game: walk, drive, crash, repair, picnic, touch controls | Playwright | [tests/e2e/](../tests/e2e/) | every run; on GitHub in three shards, and one job for the touch devices |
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
| Coverage ([REQ-045](requirements.md#requirements)) | a covered line or branch is missing, see [Coverage gates](#coverage-gates) |
| [check_requirement_tests.py](../tools/check_requirement_tests.py) | a done requirement names no test, a linked test is missing, or no runner collects a test file |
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
| TypeScript in `src/` and `tools/clipTimeline.ts` | Vitest, `thresholds` in [vitest.config.ts](../vitest.config.ts) | gate: 100 % | 100 % gate for `src/cats/`, reported for the full TypeScript suite |
| `pipeline/*.mjs` | `node --test --test-coverage-lines=100 --test-coverage-branches=100` | gate: 100 % | gate: 100 % |
| Python in `tools/`, `pipeline/`, `scripts/` | `pytest --cov-branch --cov-fail-under=100` | gate: 100 % | gate: 100 % (lines and branches count together) |
| All three together | [tools/coverage_total.py](../tools/coverage_total.py) adds covered and total counts (no averages, no rounding before the check) and writes the README badges | gate: 99 % | gate: 99 % (5,205 of 5,256 on 2026-12-21) |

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

## Known gaps

| Gap | Reason | Plan |
|---|---|---|
| REQ-001 load time of 15 s | depends on the hardware | check by hand at a release |
| REQ-003 height of 20 sampled buildings | the shipped model has no building heights to compare with | add a small table of surveyed heights |
| Look and sound | a person has to judge them | the owner checks each release on the Pages site |
| TypeScript branch coverage | 51 of 3,805 branch outcomes in `src/` stay uncovered; most guard values that the callers always supply (list in [the 2026-12-20 review](reviews/2026-12-20.md)) | the repository-wide gate keeps 99 %; remove a guard only with proof that it cannot be reached |
| Mutation testing | set up with StrykerJS, but not run in the pipeline by owner decision ([MD-007](maintenance-deferrals.md)) | run `npm run mutation` by hand (45 to 60 minutes); the report is in `reports/mutation/` |
