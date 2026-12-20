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
| End to end | A player's journey in the built game: walk, drive, crash, repair, picnic, touch controls | Playwright | [tests/e2e/](../tests/e2e/) | every run, three parallel parts on GitHub |
| Scenes | A fixed camera and a manual clock: exact behaviour and reference pictures | Playwright | [tests/e2e/scenes/](../tests/e2e/scenes/) | every run |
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

## What the pipeline checks

[localPipeline.sh](../localPipeline.sh) runs all levels except performance. It stops at the first failure. These gates keep the tests complete:

| Gate | Fails when |
|---|---|
| Line coverage | TypeScript, Python or the `.mjs` scripts fall below 99 % |
| [check_requirement_tests.py](../tools/check_requirement_tests.py) | a done requirement names no test, a linked test is missing, or no runner collects a test file |
| Reference pictures | more than 1 % of the pixels differ |
| Frame budget | the start view needs more draw calls or triangles than the limit in [smoke.spec.ts](../tests/e2e/smoke.spec.ts) |

Run one level alone while you work:

```sh
npx vitest run tests/unit/car
.venv/bin/python -m pytest tests/pipeline
npm run build && npx playwright test tests/e2e/car.spec.ts
python3 tools/check_requirement_tests.py
```

The last command prints how many requirements are finished and which ones are not.

## Known gaps

| Gap | Reason | Plan |
|---|---|---|
| REQ-001 load time of 15 s | depends on the hardware | check by hand at a release |
| REQ-003 height of 20 sampled buildings | the shipped model has no building heights to compare with | add a small table of surveyed heights |
| Look and sound | a person has to judge them | the owner checks each release on the Pages site |
| Mutation testing | not part of the pipeline yet | run by hand for new rules; see [maintenance-deferrals.md](maintenance-deferrals.md) |
