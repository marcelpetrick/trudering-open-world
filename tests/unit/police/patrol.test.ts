// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051: the chase as the game sees it: hits, the police car, the hold and the solid body.
import { tank } from "../../../src/car/spec";
import { describe, expect, it } from "vitest";
import { outOfBodies } from "../../../src/game/bodies";
import type { Box } from "../../../src/cars/collision";
import type { ChasePhase } from "../../../src/police/chase";
import type { ParkedCar, PolicePose, PoliceView } from "../../../src/police/drive";
import { createPatrol, type PatrolView } from "../../../src/police/patrol";
import { POLICE, steps } from "../../../src/police/rules";
import { peopleBoxes } from "../../../src/police/space";
import { PARKED_SLOT } from "../../../src/police/squad";

const POSE: PolicePose = { x: 0, z: 5, heading: 0, speed: 0, y: 1 };

function setup(pose: PolicePose | undefined = POSE, more: readonly PolicePose[] = []) {
  const seen: { phase: ChasePhase; view: PoliceView }[] = [];
  const world: { enabled: boolean; pose: PolicePose | undefined; traffic: Box[] } = {
    enabled: true,
    pose,
    traffic: [],
  };
  const left: number[] = [];
  /** The patrol car of a speed check, and what the squad got of it. */
  const check: { car: PolicePose | undefined } = { car: undefined };
  const begun: ParkedCar[] = [];
  const patrol = createPatrol(
    {
      step(phase, view) {
        seen.push({ phase, view });
        const poses = [undefined, world.pose, ...more];
        return phase === "idle"
          ? [undefined]
          : poses.map((one, i) => (left.includes(i) ? undefined : one));
      },
      leave: (index) => left.push(index),
      begin: (car) => begun.push(car),
      get beaten() {
        return left.length > more.length;
      },
    },
    () => world.enabled,
    () => ({
      get car() {
        return check.car;
      },
      ram: (closing) => check.car !== undefined && closing >= 4,
      takeCar() {
        const { car } = check;
        check.car = undefined;
        return car && { pose: car, at: { x: car.x, z: car.z, ref: 0, at: 0 }, shift: -2.8 };
      },
    }),
  );
  let asked = 0;
  const box = { x: 9, z: 9, heading: 0, halfLength: 2, halfWidth: 1, speed: 3 };
  const person = { x: 4, z: 9 };
  const view: PatrolView = {
    driving: true,
    afoot: false,
    blanket: undefined,
    player: { x: 0, z: 0, heading: 0, speed: 0 },
    boxes: () => {
      asked += 1;
      return [box];
    },
    people: () => {
      asked += 1;
      return [person];
    },
    traffic: () => world.traffic,
    canSee: () => true,
  };
  const start = () => {
    for (const id of [1, 2, 3, 4]) patrol.hit("traffic", id, true);
  };
  return { patrol, seen, world, view, box, person, start, check, begun, asked: () => asked };
}

describe("a tank rolls over a police car (REQ-082)", () => {
  const other: PolicePose = { ...POSE, x: 30 };
  const at = { x: 0, z: 0.2, heading: 0, speed: 3 };

  it("the car leaves the chase where the tank touches it; the others go on", () => {
    const { patrol, view, start } = setup(POSE, [other]);
    start();
    patrol.step(view);
    // Too far away, too slow, or in the air above it.
    expect(patrol.rollOver({ ...at, z: -6 }, tank)).toEqual([]);
    expect(patrol.rollOver({ ...at, speed: 0.9 }, tank)).toEqual([]);
    expect(patrol.rollOver({ ...at, flight: { above: 3 } }, tank)).toEqual([]);
    expect(patrol.poses).toHaveLength(2);
    expect(patrol.rollOver(at, tank)).toEqual([POSE]);
    expect([patrol.poses, patrol.places, patrol.pose]).toEqual([
      [other],
      [undefined, undefined, other],
      other,
    ]);
    // Nothing stops the tank there any more, and the car is taken once.
    expect(patrol.stopCar(at, tank)).toBeUndefined();
    expect(patrol.rollOver(at, tank)).toEqual([]);
    patrol.step(view);
    expect(patrol.phase).toBe("chasing");
    // Backwards over the last one: nobody is left.
    expect(patrol.rollOver({ ...at, x: 30, speed: -3 }, tank)).toEqual([other]);
    patrol.step(view);
    expect(patrol.phase).toBe("leaving");
    patrol.step(view);
    expect(patrol.phase).toBe("idle");
  });

  it("makes no list while no police car is there", () => {
    const { patrol } = setup();
    expect(patrol.rollOver(at, tank)).toBe(patrol.rollOver(at, tank));
  });

  it("not while the police hold the player", () => {
    const { patrol, view, start } = setup();
    start();
    for (let i = 0; i < steps(POLICE.catchTime); i++) patrol.step(view);
    expect(patrol.phase).toBe("caught");
    expect(patrol.rollOver(at, tank)).toEqual([]);
  });
});

describe("the patrol car of a speed check (REQ-094)", () => {
  const PARKED: PolicePose = { x: 0, z: 20, heading: 0, speed: 0, y: 1 };
  const into = (speed: number) => ({ x: 0, z: 16.2, heading: 0, speed });
  function parked() {
    const all = setup();
    all.check.car = PARKED;
    all.patrol.step(all.view);
    return all;
  }

  it("is solid and drawn, and is no police car of a chase", () => {
    const { patrol, check } = parked();
    expect(patrol.boxes).toMatchObject([{ x: 0, z: 20, halfLength: 2.05 }]);
    expect(patrol.places).toHaveLength(10);
    expect(patrol.places.indexOf(PARKED)).toBe(PARKED_SLOT);
    expect([patrol.poses, patrol.pose, patrol.nearestTo(PARKED)]).toEqual([[], undefined, []]);
    expect([patrol.phase, patrol.flashing, patrol.gap]).toEqual(["idle", false, undefined]);
    expect(patrol.distance(PARKED)).toBeUndefined();
    check.car = undefined;
    expect([patrol.boxes, patrol.places]).toEqual([[], [undefined]]);
  });

  it("starts a chase when it is rammed at 4 m/s or more, and keeps its place for the dent", () => {
    const { patrol, view, check, begun } = parked();
    expect(patrol.stopCar(into(3.9))).toBeDefined();
    expect([patrol.phase, patrol.takeKnocks()]).toEqual(["idle", []]);
    expect(patrol.stopCar(into(4.1))).toBeDefined();
    expect(patrol.phase).toBe("chasing");
    expect(patrol.takeKnocks()).toMatchObject([{ index: PARKED_SLOT }]);
    expect(patrol.places[PARKED_SLOT]).toBe(PARKED);
    patrol.step(view);
    expect([check.car, begun.map(({ pose }) => pose)]).toEqual([undefined, [PARKED]]);
    patrol.step(view);
    expect(begun).toHaveLength(1);
  });

  it("is rammed without a chase while the player allows none", () => {
    const { patrol, world, view, check, begun } = parked();
    world.enabled = false;
    patrol.stopCar(into(12));
    patrol.step(view);
    expect([patrol.phase, check.car, begun]).toEqual(["idle", PARKED, []]);
  });

  it("starts a chase for a ticket, and is the first car of a chase for something else", () => {
    const ticket = parked();
    ticket.patrol.call();
    expect(ticket.patrol.phase).toBe("chasing");
    ticket.patrol.step(ticket.view);
    expect(ticket.begun).toHaveLength(1);
    const other = parked();
    other.start();
    other.patrol.step(other.view);
    expect(other.begun).toHaveLength(1);
    // The camera counts as a sign does.
    const { patrol } = setup();
    patrol.hit("camera", 2, true);
    expect(patrol.hits).toBe(1);
  });

  it("is a wreck under a tank, and the chase begins without it", () => {
    const { patrol, view, check, begun, world } = parked();
    expect(patrol.rollOver({ ...into(0.9), z: 18 }, tank)).toEqual([]);
    expect(patrol.rollOver({ ...into(3), z: 18, flight: { above: 3 } }, tank)).toEqual([]);
    expect(patrol.rollOver({ ...into(3), z: 18 }, tank)).toEqual([PARKED]);
    expect([check.car, patrol.phase, patrol.boxes]).toEqual([undefined, "chasing", []]);
    patrol.step(view);
    expect(begun).toEqual([]);
    const quiet = parked();
    quiet.world.enabled = false;
    expect(quiet.patrol.rollOver({ ...into(3), z: 18 }, tank)).toEqual([PARKED]);
    expect([quiet.check.car, quiet.patrol.phase, world.enabled]).toEqual([undefined, "idle", true]);
  });
});

describe("a hit on a police car (REQ-082)", () => {
  it("tells where the player's car hits which one, from 4 m/s on, once", () => {
    const { patrol, view, start } = setup();
    start();
    patrol.step(view);
    // The nose of the red car is in the rear of the police car, whose rear end is at z = 2.95.
    const red = { x: 0, z: 1.2, heading: 0, speed: 10 };
    patrol.stopCar({ ...red, speed: 3.9 });
    expect(patrol.takeKnocks()).toEqual([]);
    patrol.stopCar(red);
    const [knock, ...more] = patrol.takeKnocks();
    expect(more).toEqual([]);
    expect(knock).toMatchObject({ index: 1, y: 1.55, speed: 10 });
    expect(knock?.dent).toEqual([expect.closeTo(0, 9), 0, expect.closeTo(1, 9)]);
    expect(knock?.z).toBeCloseTo(2.95, 1);
    expect(patrol.takeKnocks()).toEqual([]);
  });
});

describe("the patrol (REQ-051)", () => {
  it("is idle at first, without a car, a hold or a look at the traffic", () => {
    const { patrol, seen, view, asked } = setup();
    patrol.step(view);
    expect(patrol.phase).toBe("idle");
    expect([patrol.hits, patrol.held, patrol.flashing]).toEqual([0, false, false]);
    expect([patrol.pose, patrol.poses, patrol.boxes]).toEqual([undefined, [], []]);
    expect(seen.map(({ phase }) => phase)).toEqual(["idle"]);
    expect(asked()).toBe(0);
  });

  it("counts different objects and starts the chase with the fourth", () => {
    const { patrol } = setup();
    patrol.hit("traffic", 1, true);
    patrol.hit("traffic", 1, true);
    patrol.hit("bollard", 2, true);
    patrol.hit("lamp", 3, false);
    expect(patrol.hits).toBe(1);
    patrol.hit("parked", 1, true);
    patrol.hit("sign", 1, true);
    expect([patrol.phase, patrol.hits]).toEqual(["idle", 3]);
    patrol.hit("signal", 2, true);
    expect([patrol.phase, patrol.hits]).toEqual(["chasing", 0]);
  });

  it("hands the player, the traffic and the view to the driver while the chase runs", () => {
    const { patrol, seen, view, box, person, start, asked } = setup();
    start();
    patrol.step(view);
    expect(seen[0]?.phase).toBe("chasing");
    const { player, canSee } = view;
    expect(seen[0]?.view).toEqual({ player, boxes: [box], people: peopleBoxes([person]), canSee });
    expect(asked()).toBe(2);
    expect(patrol.pose).toBe(POSE);
    expect(patrol.flashing).toBe(true);
    expect(patrol.boxes).toEqual([
      { x: 0, z: 5, heading: 0, speed: 0, halfLength: 2.05, halfWidth: 0.9, height: 1.42 },
    ]);
  });

  it("holds the player for 5 s after a catch, then lets go with the lights off", () => {
    const { patrol, view, start } = setup();
    start();
    for (let i = 0; i < steps(POLICE.catchTime) - 1; i++) patrol.step(view);
    expect([patrol.phase, patrol.held]).toEqual(["chasing", false]);
    patrol.step(view);
    expect([patrol.phase, patrol.held, patrol.flashing]).toEqual(["caught", true, true]);
    for (let i = 0; i < steps(POLICE.holdTime) - 1; i++) patrol.step(view);
    expect(patrol.held).toBe(true);
    patrol.step(view);
    expect([patrol.phase, patrol.held, patrol.flashing]).toEqual(["leaving", false, false]);
    expect(patrol.pose).toBe(POSE);
  });

  it("does not catch the airplane, and catches its pilot after the landing (REQ-057)", () => {
    const { patrol, view, start } = setup();
    start();
    patrol.step(view);
    // The start from the wheel, 5 m from the police car, and then hovering above it.
    const air = { ...view, driving: false, afoot: false };
    for (let i = 0; i < steps(10); i++) patrol.step(air);
    expect([patrol.phase, patrol.held]).toEqual(["chasing", false]);
    // Landed on foot at the same place, the normal rules hold.
    for (let i = 0; i < steps(POLICE.catchTime); i++) patrol.step({ ...air, afoot: true });
    expect(patrol.phase).toBe("caught");
  });

  it("gives up when the player stays in a house for 20 s (REQ-065)", () => {
    const { patrol, view, start } = setup();
    start();
    const inside = { ...view, driving: false, afoot: false, hidden: true };
    for (let i = 0; i < steps(POLICE.hideTime) - 1; i++) patrol.step(inside);
    expect([patrol.phase, patrol.held]).toEqual(["chasing", false]);
    patrol.step(inside);
    expect(patrol.phase).toBe("leaving");
  });

  it("ends a running chase and drops the car in the first step with chases off", () => {
    const { patrol, seen, world, view, start } = setup();
    start();
    patrol.step(view);
    world.enabled = false;
    patrol.step(view);
    // The driver hears it too, so the next chase starts at a new place.
    expect(seen.map(({ phase }) => phase)).toEqual(["chasing", "idle"]);
    expect([patrol.phase, patrol.pose, patrol.boxes]).toEqual(["idle", undefined, []]);
    start();
    expect([patrol.phase, patrol.hits]).toEqual(["idle", 0]);
  });

  it("gives the distance to the police car only while it chases, for the siren", () => {
    const { patrol, world, view, start } = setup();
    expect(patrol.distance({ x: 3, z: 1 })).toBeUndefined();
    start();
    expect(patrol.distance({ x: 3, z: 1 })).toBeUndefined();
    patrol.step(view);
    expect(patrol.distance({ x: 3, z: 1 })).toBe(5);
    // From the airplane 12 m up (REQ-057).
    expect(patrol.distance({ x: 3, z: 1, height: 12 })).toBe(13);
    world.pose = undefined;
    patrol.step(view);
    expect(patrol.distance({ x: 3, z: 1 })).toBeUndefined();
    world.pose = POSE;
    for (let i = 0; i < steps(POLICE.catchTime); i++) patrol.step(view);
    expect(patrol.phase).toBe("caught");
    expect(patrol.distance({ x: 3, z: 1 })).toBeUndefined();
  });

  it("records the smallest gap to the traffic in every step while the police car is there", () => {
    const { patrol, world, view, start } = setup();
    // Ahead of the police car at z = 5: two half lengths of 2.05 m and 2 m lie between them.
    const ahead = (z: number) => ({ x: 0, z, heading: 0, halfLength: 2, halfWidth: 1 });
    world.traffic = [ahead(10)];
    patrol.step(view);
    expect(patrol.gap).toBeUndefined();
    start();
    world.traffic = [];
    patrol.step(view);
    expect(patrol.gap).toBeUndefined();
    world.traffic = [ahead(20), ahead(10)];
    patrol.step(view);
    expect(patrol.gap).toBeCloseTo(0.95, 9);
    // One step inside a car stays on record.
    world.traffic = [ahead(9)];
    patrol.step(view);
    world.traffic = [ahead(20)];
    patrol.step(view);
    expect(patrol.gap).toBeCloseTo(-0.05, 9);
    world.enabled = false;
    patrol.step(view);
    expect(patrol.gap).toBeUndefined();
  });

  it("is solid for the player's car and for the walker", () => {
    const { patrol, view, start } = setup();
    const car = { x: 0, z: 1.9, heading: 0, speed: 8, extra: "kept" };
    expect(patrol.stopCar(car)).toBeUndefined();
    expect(patrol.boxes).toEqual([]);
    start();
    patrol.step(view);
    const stopped = patrol.stopCar(car);
    // Nose to tail: two half lengths of 2.05 m between the centres.
    expect(stopped?.z).toBeCloseTo(5 - 4.1, 5);
    expect(stopped?.x).toBe(0);
    expect(stopped?.speed).toBeCloseTo(-0.64, 9);
    expect(stopped?.extra).toBe("kept");
    expect(patrol.stopCar({ ...car, z: 0.8 })).toBeUndefined();
    // A longer vehicle (REQ-058) touches it earlier.
    expect(patrol.stopCar({ ...car, z: 0.8 }, tank)?.z).toBeCloseTo(5 - 2.05 - tank.length / 2, 5);
    // In the air it passes over the roof (REQ-067), which is as high as the body.
    const flying = (above: number) => patrol.stopCar({ ...car, flight: { above } });
    expect(flying(1.43)).toBeUndefined();
    expect(flying(1.42)?.z).toBeCloseTo(5 - 4.1, 5);
    expect(patrol.boxes[0]?.height).toBe(1.42);
    // A drifting car slides along its side with the nose towards it, and keeps its speed (REQ-066).
    const drifting = { x: -2.5, z: 5, heading: 0.7, speed: 15, tyres: { slipAngle: 0.7 } };
    expect(patrol.stopCar(drifting)?.speed).toBe(15);
    expect(outOfBodies({ x: 0.8, z: 5 }, 0.3, patrol.boxes)).toEqual({ x: 1.2, z: 5 });
    expect(outOfBodies({ x: 1.3, z: 5 }, 0.3, patrol.boxes)).toEqual({ x: 1.3, z: 5 });
  });
});

describe("a patrol of several cars (REQ-061)", () => {
  const FAR: PolicePose = { x: 40, z: 0, heading: 0, speed: 3, y: 0 };
  const BESIDE: PolicePose = { x: 0, z: -4, heading: 0, speed: 0, y: 0 };

  it("lets the nearest car catch, whichever it is", () => {
    for (const [first, others] of [
      [FAR, [BESIDE]],
      [BESIDE, [FAR]],
    ] as const) {
      const { patrol, view, start } = setup(first, others);
      start();
      for (let i = 0; i < steps(POLICE.catchTime); i++) patrol.step(view);
      expect(patrol.phase).toBe("caught");
      expect(patrol.pose).toBe(BESIDE);
      expect(patrol.poses).toEqual([first, ...others]);
      expect(patrol.boxes.map(({ x, z }) => [x, z])).toEqual(
        [first, ...others].map(({ x, z }) => [x, z]),
      );
    }
  });

  it("keeps the place of each car in the list, also when an earlier car is gone (REQ-077)", () => {
    const { patrol, view, start } = setup(BESIDE);
    expect(patrol.places).toEqual([]);
    start();
    patrol.step(view);
    // The squad of this test never has its first car.
    expect(patrol.places).toEqual([undefined, BESIDE]);
    expect(patrol.poses).toEqual([BESIDE]);
  });

  it("lets the player escape only when they are far from every car", () => {
    const away = { ...FAR, x: 400 };
    const near = { ...FAR, x: 200 };
    const { patrol, view, start } = setup(away, [near]);
    start();
    for (let i = 0; i < steps(POLICE.escapeTime) + 1; i++) patrol.step(view);
    expect(patrol.phase).toBe("chasing");
    const free = setup(away, [{ ...near, x: 260 }]);
    free.start();
    for (let i = 0; i < steps(POLICE.escapeTime); i++) free.patrol.step(free.view);
    expect(free.patrol.phase).toBe("leaving");
  });

  it("sounds one siren: that of the car nearest to the listener", () => {
    const { patrol, view, start } = setup(FAR, [BESIDE]);
    start();
    patrol.step(view);
    expect(patrol.distance({ x: 40, z: 9 })).toBe(9);
    expect(patrol.distance({ x: 0, z: -10 })).toBe(6);
  });

  it("is solid with every car, and measures the gap of every car", () => {
    const { patrol, world, view, start } = setup(FAR, [BESIDE]);
    start();
    world.traffic = [{ x: 40, z: 5, heading: 0, halfLength: 2, halfWidth: 1 }];
    patrol.step(view);
    expect(patrol.gap).toBeCloseTo(0.95, 9);
    expect(outOfBodies({ x: 40.8, z: 0 }, 0.3, patrol.boxes)).toEqual({ x: 41.2, z: 0 });
    expect(outOfBodies({ x: 0.8, z: -4 }, 0.3, patrol.boxes)).toEqual({ x: 1.2, z: -4 });
    expect(outOfBodies({ x: 20, z: 0 }, 0.3, patrol.boxes)).toEqual({ x: 20, z: 0 });
    expect(patrol.stopCar({ x: 40, z: -3, heading: 0, speed: 1 })?.z).toBeCloseTo(-4.1, 5);
  });

  it("hands the state of the arrest scene to the rules", () => {
    const { patrol, view, start } = setup();
    start();
    for (let i = 0; i < steps(POLICE.catchTime); i++) patrol.step(view);
    for (let i = 0; i < steps(POLICE.holdTime) + 5; i++) patrol.step({ ...view, scene: "on" });
    expect(patrol.held).toBe(true);
    patrol.step({ ...view, scene: "over" });
    expect(patrol.phase).toBe("leaving");
  });
});
