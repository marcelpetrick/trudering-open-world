// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098, REQ-102: the player presses F beside a car near the edge of the map and crosses the red
// line while its driver gets out. Whenever that happens, the throw ends and the player has control.
import { Group } from "three";
import { expect, it, vi } from "vitest";
import { FLIGHT_STEPS } from "../../../src/border/arc";
import {
  createLeftCars,
  createTakeCar,
  type TakeGame,
  type TakeOptions,
} from "../../../src/game/takeCar";
import { FREE_ROAM } from "../../../src/modes/rules";
import type { TakeableCar } from "../../../src/npc/simulation";
import { asVehicle, fakeVehicle } from "../game/flatGame";
import { lawOf } from "../game/players";
import { DRIVING, edgeGame, LINE_Z } from "./edgeGame";

/** The driver is out so many steps after F, and the player sits down 0.7 s later: at step 72. */
const DRIVER_OUT = 30;

/** F on a car that stands at the line; the player crosses it `crossAt` steps later. */
async function crossing(crossAt: number) {
  const own = asVehicle(Object.assign(fakeVehicle(), { seat: vi.fn(), ride: vi.fn() }));
  const { play, parts, putWalker, picture, edge } = await edgeGame({
    start: { vehicle: own },
  });
  const box = { x: 2, z: LINE_Z - 0.5, heading: Math.PI / 2, halfLength: 2, halfWidth: 0.9 };
  let cars: TakeableCar[] = [{ id: 7, variant: 2, paint: 1, box, health: 90 }];
  let out = false;
  const letGo = vi.fn();
  const simulation = {
    takeable: () => cars,
    ...{ rob: () => true, letGo },
    takeCar: () => (cars = []),
    aftermath: { isOut: () => out },
  };
  const taking = createTakeCar(
    {
      ...{ play, guard: parts, npcs: { now: { simulation } }, rules: FREE_ROAM },
      ...{ audio: { vehicle: vi.fn() }, sight: { canSee: () => true } },
      world: { collider: { insideFootprint: () => false } },
    } as unknown as TakeGame,
    {
      ...{ on: true, group: new Group(), carSpawn: { x: 0, z: 0, heading: 0 } },
      ...{ otherShapes: () => 0, porch: () => undefined, cancelCall: vi.fn(), placeCar: vi.fn() },
      police: lawOf({ holds: false, tookVehicle: false, empty: () => [], officers: () => [] }),
      breakables: { standVehicle: () => () => undefined, parkedCars: () => [] },
      ...{ streetLife: undefined, makeOfMenu: () => undefined, left: createLeftCars() },
      players: [{ play }],
      getIn: () => (play.mode = DRIVING),
    } as unknown as TakeOptions,
  );
  putWalker(2, LINE_Z - 1.6);
  expect(taking.press()).toBe(true);
  for (let step = 0; step < crossAt + FLIGHT_STEPS + 60; step++) {
    if (step === crossAt && play.mode.ground === "walk") putWalker(2, LINE_Z + 0.02);
    if (step === DRIVER_OUT) out = true;
    // In the order of src/game/frame.ts.
    taking.step(1);
    picture();
  }
  expect(parts.caught).toEqual([]);
  const { vehicle, figure } = play.toss ?? {};
  return {
    seated: play.mode.ground === "car",
    inAir: vehicle !== undefined || figure !== undefined,
    waits: taking.waits,
    throws: edge()?.throws,
    letGo: letGo.mock.calls.length,
  };
}

it.each([0, 12, 36, 54, 70])(
  "crossing the line %d steps after F leaves the car to its driver, and the player lands",
  async (crossAt) => {
    expect(await crossing(crossAt)).toEqual({
      ...{ seated: false, inAir: false, waits: false, throws: 1, letGo: 1 },
    });
  },
);

it("who sits in the car before they reach the line has it", async () => {
  expect(await crossing(90)).toEqual({
    ...{ seated: true, inAir: false, waits: false, throws: 0, letGo: 0 },
  });
});
