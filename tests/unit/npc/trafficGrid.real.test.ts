// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: with the grid the traffic decides the same as when it asks everybody, to the last digit.
import { afterEach, expect, it, vi } from "vitest";
import { PEDESTRIAN_RING, CAR_RING } from "../../../src/npc/spawn";
import { signalGroups } from "../../../src/street/approaches";
import { carAspect } from "../../../src/street/signals";
import { loadRealWorld } from "../police/realWorld";
import { alone } from "./alone";

const DT = 1 / 30;
const GRID = "../../../src/npc/trafficGrid";
const world = loadRealWorld();
const groupOf = signalGroups(world.street.signalApproaches);

afterEach(() => {
  vi.doUnmock(GRID);
  vi.resetModules();
});

/** Every car after each step of 40 s near the start, and how many bodies the cars asked for. */
async function drive(everybody: boolean) {
  vi.resetModules();
  const given = { bodies: 0 };
  vi.doMock(GRID, async (original) => {
    const actual = await original<typeof import("../../../src/npc/trafficGrid")>();
    return {
      ...actual,
      createTrafficGrid(halfWidth: number): ReturnType<typeof actual.createTrafficGrid> {
        const grid = actual.createTrafficGrid(halfWidth);
        let all: number[] = [];
        return {
          get wide() {
            const wide = everybody ? all : grid.wide;
            given.bodies += wide.length;
            return wide;
          },
          fill(bodies) {
            all = [...bodies.keys()];
            grid.fill(bodies);
          },
          near(...asked) {
            const near = everybody ? [] : grid.near(...asked);
            given.bodies += near.length;
            return near;
          },
        };
      },
    };
  });
  const { createNpcSimulation } = await import("../../../src/npc/simulation");
  let now = 0;
  const npc = createNpcSimulation(world.graph, {
    // With this seed many cars wait: a street where the traffic has to decide something.
    seed: 4,
    insideFootprint: world.collider.insideFootprint,
    trafficLightState: (node, heading) => {
      const group = groupOf(node, heading);
      const aspect = group === undefined ? "off" : carAspect(now, group);
      return aspect === "redAmber" ? "red" : aspect;
    },
    carRing: { ...CAR_RING, target: 40 },
    pedestrianRing: { ...PEDESTRIAN_RING, target: 200 },
  });
  const steps: string[] = [];
  let slowed = 0;
  for (let i = 0; i < 40 / DT; i++) {
    now = i * DT;
    npc.step(DT, alone({ x: -80, z: -91 }));
    steps.push(JSON.stringify(npc.cars));
    slowed += npc.cars.filter(({ state }) => state === "wait").length;
  }
  return { steps, slowed, bodies: given.bodies };
}

it("drives every car as without the grid, and looks at less than a fifth of the bodies", async () => {
  const [plain, quick] = [await drive(true), await drive(false)];
  expect(quick.steps.findIndex((step, i) => step !== plain.steps[i])).toBe(-1);
  expect(plain.slowed).toBeGreaterThan(500);
  expect(quick.bodies / plain.bodies).toBeLessThan(0.2);
}, 60_000);
