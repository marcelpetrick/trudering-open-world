// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-021, REQ-026: people and left turns at one junction with lights in the built game, step by step
// through one and a half turns of its cycle. All cars from the west turn left; those from the east
// drive straight on, towards them. People cross the main road, on which both of them drive.
import { expect, test } from "../helpers/test";
import { openScene } from "../helpers/scene";
import { contactAt } from "../helpers/sceneWorld";
import { replaceWorldFiles } from "../helpers/worldRoute";

/** The middle of the junction, far enough from the player for cars and people to appear. */
const X = 120;
/** The stop lines are so far (m) from the middle, and the crossing lies behind the eastern one. */
const STOP = 8;
const CROSSING = X + 5.5;
/** The people wait and walk so far (m) from the middle of the main road. */
const KERB = 8;

const lane = (points: readonly number[], next: number[], end: object, v = 50) => ({
  ...{ p: points.map((metres) => Math.round(10 * metres)), v, next },
  ...end,
});
const ROADS = {
  ...{ format: 1, unit: 0.1 },
  nodes: { id: [7, 8, 9], xz: [10 * X, 0, 200, 0, 10 * X, -1000] },
  lanes: [
    lane([20, 1.5, X - STOP, 1.5], [1], { to: 0 }),
    lane([X - STOP, 1.5, X, 0, X + 1.5, -STOP], [2], { j: 0 }, 30),
    lane([X + 1.5, -STOP, X + 1.5, -100], [], { to: 2 }),
    lane([230, -1.5, X + STOP, -1.5], [4], { to: 0 }),
    lane([X + STOP, -1.5, X - STOP, -1.5], [5], { j: 0 }),
    lane([X - STOP, -1.5, 20, -1.5], [], { to: 1 }),
  ],
  walk: {
    xz: [60, KERB, CROSSING, KERB, 200, KERB, CROSSING, -KERB, 200, -KERB].map((m) => 10 * m),
    e: [...[0, 1, 0], ...[1, 2, 0], ...[1, 3, 1], ...[3, 4, 0]],
  },
};
/** The main road is group 0. Its lights stand at both stop lines and at both ends of the crossing. */
const LIGHTS = {
  signalNodes: [7],
  signalApproaches: [
    [7, 0, 0],
    [7, Math.PI, 0],
  ],
  signals: [
    { x: X - STOP, z: 4, heading: Math.PI, kind: "car", group: 0 },
    { x: X + STOP, z: -4, heading: 0, kind: "car", group: 0 },
    { x: CROSSING + 1, z: KERB, heading: Math.PI / 2, kind: "ped", group: 0 },
    { x: CROSSING + 1, z: -KERB, heading: -Math.PI / 2, kind: "ped", group: 0 },
  ],
};

/** The player looks away from the junction: cars appear only where nobody looks. */
const AWAY = { eye: { x: 0, y: 25, z: 0 }, target: { x: -1, y: 25, z: 0 } };
/** From here on the player looks at it (s): the last cars come, and the stream has an end. */
const LOOKS = 14;
/** The second green begins at 42 s; now both queues are gone. */
const END = 60;

test("REQ-021, REQ-026 people cross only at walk, and a left turn lets the traffic towards it pass", async ({
  page,
}) => {
  await replaceWorldFiles(page, {
    "roadgraph.json": (route) => route.fulfill({ json: ROADS }),
    "streetlife.json": (route) => route.fulfill({ json: LIGHTS }),
  });
  await openScene(page, "&npc=1");
  const y = contactAt({ x: X, z: 0 });
  const there = { eye: { x: X - 60, y: y + 45, z: 30 }, target: { x: X + 10, y, z: 0 } };
  const seen = await page.evaluate(
    async ({ AWAY, there, LOOKS, END, X, STOP, KERB }) => {
      const game = window.__game;
      if (!game?.runScene) throw new Error("Missing scene hook.");
      const start = { hz: 60, seed: 1, ticks: 1, inputs: [] } as const;
      await game.runScene({ ...start, mode: "fly", returnTo: "walk", camera: AWAY });
      const { capture } = game;
      if (!capture) throw new Error("Missing capture hook.");
      const waiting = new Set<number>();
      const people: { second: number; light: string | undefined; waited: boolean }[] = [];
      const turns: { second: number; light: string | undefined; towards: number[] }[] = [];
      /** The moments (s) at which a car that turns left stands at green while one passes it. */
      const letsPass: number[] = [];
      let before = game.npc?.states;
      for (let tick = 2; tick <= END * 60; tick++) {
        if (tick === LOOKS * 60) await capture.frame({ camera: there });
        capture.tick([]);
        const now = game.npc?.states;
        const light = game.streetLife?.aspect[0];
        if (!now || !before) throw new Error("no traffic in the test hook");
        const second = tick / 60;
        const states = new Map(before.pedestrians.map(({ id, state }) => [id, state]));
        for (const { id, state, z } of now.pedestrians) {
          if (state === "wait" && light === "green") waiting.add(id);
          // Who looks around in the middle of the road does not start there.
          if (state !== "cross" || states.get(id) === "cross" || Math.abs(z) < KERB - 1) continue;
          people.push({ second, light, waited: waiting.has(id) });
        }
        // Those from the east that have not passed the way of the left turn yet.
        const towards = now.cars.filter(
          ({ x, z, speed }) =>
            Math.abs(z + 1.5) < 0.1 && x > X - STOP && x < X + STOP + 25 && speed > 1,
        );
        const old = new Map(before.cars.map((car) => [car.id, car]));
        for (const { id, x, z, speed } of now.cars) {
          if (z < 0 || x < X - STOP - 8) continue;
          const was = old.get(id);
          if (was && was.x < X - STOP && x >= X - STOP)
            turns.push({ second, light, towards: towards.map(({ id }) => id) });
          if (light === "green" && speed < 0.1 && towards.some((car) => car.x < X + STOP))
            letsPass.push(second);
        }
        before = now;
      }
      return { people, turns, letsPass };
    },
    { AWAY, there, LOOKS, END, X, STOP, KERB },
  );

  // A-360: people cross the main road from 25 s to 34 s of the cycle, while its cars stand at red.
  expect(seen.people.filter(({ waited }) => waited).length).toBeGreaterThan(0);
  for (const { second, light } of seen.people) {
    expect(light, `the light of the cars at ${second} s`).toBe("red");
    expect(second % 42).toBeGreaterThanOrEqual(25);
    expect(second % 42).toBeLessThanOrEqual(34.1);
  }
  // A-363: it stands at green while the others pass, and drives when nobody comes any more.
  expect(seen.letsPass.length).toBeGreaterThan(60);
  expect(seen.turns.length).toBeGreaterThan(0);
  for (const turn of seen.turns) expect(turn).toMatchObject({ light: "green", towards: [] });
});
