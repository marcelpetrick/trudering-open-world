// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-028: the small state machine of a person (walk, wait, cross, flee, look, greet).
import { describe, expect, it } from "vitest";
import {
  FLEE_PATH,
  FLEE_RANGE,
  FLEE_SPEED,
  GREET_RANGE,
  LOOK_RANGE,
  LOOK_SECONDS,
  armRaise,
  createPedestrian,
  pedestrianMoving,
  pedestrianPose,
  pedestrianState,
  stepPedestrians,
  type Pedestrian,
  type PedestrianEvent,
  type PedestrianWorld,
} from "../../../src/npc/pedestrians";
import { graphOf, walkGraph } from "./fixtures";

const DT = 1 / 30;
const KMH = 1 / 3.6;
/** One straight path from (0, 0) east to (100, 0). */
const { walk } = graphOf([], { xz: [0, 0, 1000, 0], e: [0, 1, 0] });

function world(change: Partial<PedestrianWorld> = {}): PedestrianWorld {
  return {
    random: () => 0.9,
    insideFootprint: () => false,
    cars: [],
    pushers: [],
    boxes: [],
    ...change,
  };
}

/** A person at (50, 0) walking east, on the path centre. */
function person(change: Partial<Pedestrian> = {}): Pedestrian {
  return { ...createPedestrian(1, 0, 50, true, 1.3, 0, 7), ...change };
}

function run(
  people: Pedestrian[],
  seconds: number,
  given: PedestrianWorld,
  watch: () => void = () => undefined,
) {
  for (let step = 0; step < Math.round(seconds / DT); step++) {
    stepPedestrians(walk, people, DT, given);
    watch();
  }
}

/** The player's car at (x, z) facing `heading` (0 faces +z) at `kmh`. */
const playerCar = (x: number, z: number, kmh: number, heading = 0) => ({
  x,
  z,
  heading,
  speed: kmh * KMH,
});

describe("pedestrian states (REQ-028)", () => {
  it("walk, wait at a crossing and cross", () => {
    const { walk: block } = walkGraph();
    expect(pedestrianState(block, person({ edge: 0, t: 5 }))).toBe("walk");
    expect(pedestrianState(block, person({ edge: 4, t: 0, waited: 0.5 }))).toBe("wait");
    expect(pedestrianState(block, person({ edge: 4, t: 2 }))).toBe("cross");
    expect(pedestrianMoving(person())).toBe(true);
    expect(pedestrianMoving(person({ waited: 0.5 }))).toBe(false);
    expect(pedestrianMoving(person({ speed: 0 }))).toBe(false);
  });

  it(`jump aside from the player's car within ${FLEE_RANGE} m above 1 m/s`, () => {
    const someone = person();
    const events: PedestrianEvent[] = [];
    // The car stands 7 m north of the person (z = -7), 1 m to their west, and drives south
    // (+z) towards them.
    const given = world({
      playerCar: playerCar(49, -7, 25),
      onEvent: (event) => events.push(event),
    });
    run([someone], DT, given);
    expect(pedestrianState(walk, someone)).toBe("flee");
    expect(events).toEqual([{ kind: "flee", id: 1, by: "player" }]);
    expect(pedestrianMoving(someone)).toBe(false);
    const t = someone.t;
    // The car is gone after the first step; the jump goes on to its end.
    run([someone], 0.5, world());
    // East, away from the car's path, and at least FLEE_PATH plus a margin from it.
    expect(pedestrianPose(walk, someone).x - 49).toBeGreaterThan(FLEE_PATH + 0.4);
    expect(someone.t).toBe(t);
    expect(pedestrianState(walk, someone)).toBe("flee");
    // They stand aside for a moment, then walk on.
    run([someone], 1, world());
    expect(pedestrianState(walk, someone)).toBe("walk");
    // Then they walk on and drift back to the path.
    run([someone], 4, world());
    expect(someone.t).toBeGreaterThan(t + 4);
    expect(Math.abs(pedestrianPose(walk, someone).z)).toBeLessThan(0.1);
  });

  it("stay calm on the far side of every flee threshold", () => {
    const calm = (car: ReturnType<typeof playerCar>) => {
      const someone = person();
      run([someone], DT, world({ playerCar: car }));
      return pedestrianState(walk, someone);
    };
    const R = FLEE_RANGE;
    // Distance: 7.9 m flees, 8.1 m does not.
    expect(calm(playerCar(50, -(R - 0.1), 25))).toBe("flee");
    expect(calm(playerCar(50, -(R + 0.1), 25))).toBe("walk");
    // Speed (REQ-031, A-29): 1.1 m/s flees, 0.9 m/s does not.
    expect(FLEE_SPEED).toBe(1);
    expect(calm(playerCar(50, -5, 1.1 / KMH))).toBe("flee");
    expect(calm(playerCar(50, -5, 0.9 / KMH))).toBe("walk");
    // Direction: moving away does not scare; reversing towards them does.
    expect(calm(playerCar(50, -5, 25, Math.PI))).toBe("walk");
    expect(calm(playerCar(50, -5, -25, Math.PI))).toBe("flee");
    // Path: 1.9 m beside the car's line flees, 2.1 m does not.
    expect(calm(playerCar(50 - (FLEE_PATH - 0.1), -5, 25))).toBe("flee");
    expect(calm(playerCar(50 - (FLEE_PATH + 0.1), -5, 25))).toBe("walk");
    // No car at all.
    expect(calm(undefined as unknown as ReturnType<typeof playerCar>)).toBe("walk");
  });

  it("jump the other way when a building stands on the far side", () => {
    const someone = person();
    run(
      [someone],
      0.7,
      world({ playerCar: playerCar(49, -7, 25), insideFootprint: (x) => x > 51 }),
    );
    expect(pedestrianPose(walk, someone).x).toBeLessThan(49 - FLEE_PATH);
    // Straight ahead of the car, the id picks the side: odd ids jump to the car's right.
    const odd = person();
    run([odd], 0.7, world({ playerCar: playerCar(50, -7, 25) }));
    expect(pedestrianPose(walk, odd).x).toBeLessThan(50 - FLEE_PATH);
    const even = { ...person(), id: 2 };
    run([even], 0.7, world({ playerCar: playerCar(50, -7, 25) }));
    expect(pedestrianPose(walk, even).x).toBeGreaterThan(50 + FLEE_PATH);
  });

  it(`stop and turn to a crash within ${LOOK_RANGE} m for ${LOOK_SECONDS} s`, () => {
    const near = person();
    const far = { ...person(), id: 2 };
    const events: PedestrianEvent[] = [];
    const crash = world({
      crashes: [{ x: 50, z: LOOK_RANGE - 0.1 }],
      onEvent: (event) => events.push(event),
    });
    stepPedestrians(walk, [near], DT, crash);
    stepPedestrians(walk, [far], DT, world({ crashes: [{ x: 50, z: LOOK_RANGE + 0.1 }] }));
    expect(pedestrianState(walk, near)).toBe("look");
    expect(pedestrianState(walk, far)).toBe("walk");
    expect(events).toEqual([{ kind: "look", id: 1 }]);
    // The crash is south (+z) of the person: heading 0.
    expect(near.heading).toBeCloseTo(0, 9);
    expect(pedestrianMoving(near)).toBe(false);
    const t = near.t;
    run([near], LOOK_SECONDS - 0.2, world());
    expect([pedestrianState(walk, near), near.t]).toEqual(["look", t]);
    run([near], 0.3, world());
    expect(pedestrianState(walk, near)).toBe("walk");
    expect(near.t).toBeGreaterThan(t);
    expect(near.heading).toBeCloseTo(Math.PI / 2, 9);
  });

  it(`greet the walker within ${GREET_RANGE} m once, with a raised arm, then walk on`, () => {
    const someone = person();
    const events: PedestrianEvent[] = [];
    const walker = { x: 50, z: GREET_RANGE - 0.1 };
    const given = world({ walker, onEvent: (event) => events.push(event) });
    run([someone], DT, given);
    expect(pedestrianState(walk, someone)).toBe("greet");
    expect(someone.heading).toBeCloseTo(0, 9);
    expect(armRaise(someone)).toBeGreaterThan(0);
    let highest = 0;
    // The walker keeps beside them for 10 s: one wave only.
    run([someone], 10, given, () => {
      highest = Math.max(highest, armRaise(someone));
      walker.x = pedestrianPose(walk, someone).x;
    });
    expect(highest).toBeGreaterThan(2.3);
    expect(events).toEqual([{ kind: "greet", id: 1 }]);
    expect(pedestrianState(walk, someone)).toBe("walk");
    expect(armRaise(someone)).toBe(0);
    expect(someone.t).toBeGreaterThan(55);
    // Once the walker has gone, the next meeting brings a new wave.
    run([someone], DT, world({ walker: { x: 0, z: 50 } }));
    const back = pedestrianPose(walk, someone);
    run([someone], DT, world({ walker: { x: back.x, z: 1 }, onEvent: (e) => events.push(e) }));
    expect(events).toHaveLength(2);
  });

  it(`do not greet the walker ${GREET_RANGE + 0.1} m away`, () => {
    const someone = person();
    run([someone], DT, world({ walker: { x: 50, z: GREET_RANGE + 0.1 } }));
    expect(pedestrianState(walk, someone)).toBe("walk");
  });

  it("flee before they look, and look before they greet", () => {
    const someone = person();
    const all = world({
      playerCar: playerCar(49, -7, 25),
      crashes: [{ x: 50, z: 10 }],
      walker: { x: 50, z: 1 },
    });
    run([someone], DT, all);
    expect(pedestrianState(walk, someone)).toBe("flee");
    const other = person();
    run([other], DT, world({ crashes: [{ x: 50, z: 10 }], walker: { x: 50, z: 1 } }));
    expect(pedestrianState(walk, other)).toBe("look");
  });
});
