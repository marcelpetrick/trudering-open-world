// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051: the chase as the game sees it: hits, the police car, the hold and the solid body.
import { bicycle } from "../../../src/car/bicycleSpec";
import { tank } from "../../../src/car/spec";
import { describe, expect, it, vi } from "vitest";
import { outOfBodies } from "../../../src/game/bodies";
import type { Box } from "../../../src/cars/collision";
import type { ChasePhase } from "../../../src/police/chase";
import type { ParkedCar, PolicePose, PoliceView } from "../../../src/police/drive";
import { createPatrol, type PatrolView } from "../../../src/police/patrol";
import { POLICE, steps } from "../../../src/police/rules";
import { PARKED_SLOT } from "../../../src/police/slots";
import { peopleBoxes } from "../../../src/police/space";
import { oneCar } from "./oneCar";

const POSE: PolicePose = { x: 0, z: 5, heading: 0, speed: 0, y: 1 };

function setup(pose: PolicePose | undefined = POSE, more: readonly PolicePose[] = []) {
  const seen: { phase: ChasePhase; view: PoliceView }[] = [];
  const world: { enabled: boolean; pose: PolicePose | undefined; traffic: Box[] } = {
    enabled: true,
    pose,
    traffic: [],
  };
  const left: number[] = [];
  const stalled: number[] = [];
  /** How many more cars the squad wants, and what it heard of rammed ones. */
  const wants = { cars: 2 };
  const counted: (number | undefined)[] = [];
  /** The car that waits for its officer. */
  const waited: (number | undefined)[] = [];
  /** The pile-up has room for a wreck; those that it got. */
  const pile = { room: true, wrecks: [] as PolicePose[] };
  /** Whether the code of the cars has loaded (lateSquad.ts); undefined when it was there from the start. */
  const code: { ready: boolean | undefined } = { ready: undefined };
  /** The patrol car of a speed check, and what the squad got of it. */
  const check: { car: PolicePose | undefined } = { car: undefined };
  const begun: ParkedCar[] = [];
  const patrol = createPatrol(
    {
      step(phase, view, incidents, waits) {
        seen.push({ phase, view });
        counted.push(incidents);
        waited.push(waits);
        const poses = [undefined, world.pose, ...more];
        return phase === "idle"
          ? [undefined]
          : poses.map((one, i) =>
              left.includes(i)
                ? undefined
                : one && stalled.includes(i)
                  ? { ...one, dead: true }
                  : one,
            );
      },
      leave: (index) => left.push(index),
      stall: (index) => stalled.push(index),
      begin: (car) => begun.push(car),
      get wanted() {
        return wants.cars;
      },
      get ready() {
        return code.ready;
      },
    },
    () => world.enabled,
    () => ({
      get car() {
        return check.car;
      },
      takeCar() {
        const { car } = check;
        check.car = undefined;
        return car && { pose: car, at: { x: car.x, z: car.z, ref: 0, at: 0 }, shift: -2.8 };
      },
    }),
    (pose) => {
      if (pile.room) pile.wrecks.push(pose);
      return pile.room;
    },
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
  return {
    ...{ patrol, seen, world, view, box, person, start, check, begun, asked: () => asked },
    ...{ left, stalled, wants, counted, waited, pile, code },
  };
}

/** A chase in its second step. */
function chased(...of: Parameters<typeof setup>) {
  const all = setup(...of);
  all.start();
  all.patrol.step(all.view);
  return all;
}

describe("a tank rolls over a police car (REQ-082, REQ-061)", () => {
  const other: PolicePose = { ...POSE, x: 30 };
  const at = { x: 0, z: 0.2, heading: 0, speed: 3 };

  it("the car is a wreck where the tank touches it; the others go on, and more come", () => {
    const { patrol, view, pile, left, counted } = chased(POSE, [other]);
    // Too far away, too slow, or in the air above it.
    patrol.rollOver({ ...at, z: -6 }, tank);
    patrol.rollOver({ ...at, speed: 0.9 }, tank);
    patrol.rollOver({ ...at, flight: { above: 3 } }, tank);
    expect([patrol.poses.length, pile.wrecks, patrol.incidents]).toEqual([2, [], 0]);
    patrol.rollOver(at, tank);
    expect([pile.wrecks, left, patrol.incidents]).toEqual([[POSE], [1], 1]);
    expect([patrol.poses, patrol.places, patrol.pose]).toEqual([
      [other],
      [undefined, undefined, other],
      other,
    ]);
    // Nothing stops the tank there any more, and the car is taken once.
    expect(patrol.stopCar(at, tank)).toBeUndefined();
    patrol.rollOver(at, tank);
    expect(pile.wrecks).toHaveLength(1);
    patrol.step(view);
    expect(counted).toEqual([0, 1]);
    // Backwards over the last one: the police have no end of cars, so the chase goes on.
    patrol.rollOver({ ...at, x: 30, speed: -3 }, tank);
    for (let i = 0; i < 9; i++) patrol.step(view);
    expect([pile.wrecks, patrol.poses, patrol.phase]).toEqual([[POSE, other], [], "chasing"]);
  });

  it("without room for a wreck the car stands dead: solid, and no police car any more", () => {
    const { patrol, view, pile, stalled } = chased();
    pile.room = false;
    patrol.rollOver(at, tank);
    expect([pile.wrecks, stalled, patrol.incidents]).toEqual([[], [1], 1]);
    patrol.step(view);
    const dead = { ...POSE, dead: true };
    expect([patrol.places, patrol.poses, patrol.boxes.length]).toEqual([
      [undefined, dead],
      [dead],
      1,
    ]);
    expect([patrol.pose, patrol.nearestTo(POSE), patrol.sirens(POSE)]).toEqual([undefined, [], []]);
    // Nobody is caught beside it, and the tank does not get through.
    for (let i = 0; i < steps(POLICE.catchTime) + 5; i++) patrol.step(view);
    expect(patrol.phase).toBe("chasing");
    expect(patrol.stopCar({ ...at, z: 0.5 }, tank)?.speed).toBe(0);
    // Once there is room, the tank presses it, which is no new incident.
    pile.room = true;
    patrol.rollOver(at, tank);
    expect([pile.wrecks, patrol.places, patrol.incidents]).toEqual([
      [dead],
      [undefined, undefined],
      1,
    ]);
  });

  it("not while the police hold the player", () => {
    const { patrol, view, pile } = chased();
    for (let i = 1; i < steps(POLICE.catchTime); i++) patrol.step(view);
    expect(patrol.phase).toBe("caught");
    patrol.rollOver(at, tank);
    expect([pile.wrecks, patrol.incidents]).toEqual([[], 0]);
  });
});

describe("the player rams police cars (REQ-061)", () => {
  const FAR: PolicePose = { ...POSE, z: 60, speed: 3 };
  /** The nose of the red car is 0.1 m in the rear of the police car at z = 5, at this speed. */
  const into = (speed: number, z = 5) => ({ x: 0, z: z - 4, heading: 0, speed });
  /** The player on their way, so that nobody catches them. */
  const goes = { player: { x: 0, z: 0, heading: 0, speed: 20 } };

  it("counts it and tells the squad; the chase then lasts 120 s from there", () => {
    const { patrol, view, counted } = chased(FAR);
    const on = { ...view, ...goes };
    for (let i = 1; i < steps(100); i++) patrol.step(on);
    // The police car drives 3 m/s: too slow, and then fast enough.
    patrol.stopCar(into(6.9, 60));
    expect(patrol.incidents).toBe(0);
    patrol.stopCar(into(7.1, 60));
    expect(patrol.incidents).toBe(1);
    for (let i = 1; i < steps(120); i++) patrol.step(on);
    expect([patrol.phase, counted.at(-1)]).toEqual(["chasing", 1]);
    patrol.step(on);
    expect(patrol.phase).toBe("leaving");
  });

  it("counts nothing when a police car runs into the player", () => {
    const { patrol, view, world } = chased();
    // It comes with 12 m/s at the nose of the car, which rolls towards it.
    world.pose = { ...POSE, heading: Math.PI, speed: 12 };
    patrol.step(view);
    expect(patrol.stopCar(into(2.9))).toBeDefined();
    expect(patrol.takeKnocks()).toHaveLength(1);
    expect(patrol.incidents).toBe(0);
    patrol.stopCar(into(3.1));
    expect(patrol.incidents).toBe(1);
  });

  it("measures the way of the car, not its nose: reverse, a drift, and past the side", () => {
    const speeds = [
      { ...into(0), z: 9, speed: -6 },
      { x: -2.6, z: 5, heading: 0.5, speed: 9, tyres: { slipAngle: -0.9 } },
      { x: -1.75, z: 5, heading: 0.05, speed: 30 },
    ].map((car) => {
      const { patrol } = chased();
      expect(patrol.stopCar(car)).toBeDefined();
      return patrol.incidents;
    });
    expect(speeds).toEqual([1, 1, 0]);
  });

  it("counts nothing without the player at the wheel, and nothing with chases off", () => {
    const { patrol, view, world } = chased();
    patrol.step({ ...view, ...goes, driving: false });
    patrol.stopCar(into(10));
    expect(patrol.incidents).toBe(0);
    patrol.step({ ...view, ...goes });
    world.enabled = false;
    patrol.stopCar(into(10));
    expect(patrol.incidents).toBe(0);
  });

  it("at 50 km/h the car is done for: a wreck, before the player's car stops at it", () => {
    const { patrol, pile, left } = chased();
    expect(patrol.stopCar(into(49 / 3.6))?.speed).toBeCloseTo((-0.08 * 49) / 3.6, 9);
    expect([pile.wrecks, patrol.takeKnocks().length]).toEqual([[], 1]);
    const other = chased();
    // The pile-up makes this crash, with the speed that the car still has.
    expect(other.patrol.stopCar(into(50 / 3.6))).toBeUndefined();
    expect([other.pile.wrecks, other.left, other.patrol.takeKnocks()]).toEqual([[POSE], [1], []]);
    expect([other.patrol.poses, other.patrol.pose, left]).toEqual([[], undefined, []]);
  });

  it("without room for a wreck it stands dead, and stops the player as a wall does", () => {
    const { patrol, view, pile, stalled } = chased();
    pile.room = false;
    expect(patrol.stopCar(into(14))?.speed).toBeCloseTo(-0.08 * 14, 9);
    expect([stalled, patrol.takeKnocks().length]).toEqual([[1], 1]);
    patrol.step({ ...view, ...goes });
    for (let i = 0; i < steps(3); i++) patrol.step({ ...view, ...goes });
    // A soft touch leaves it there. The next hit throws it, once there is room.
    pile.room = true;
    expect(patrol.stopCar(into(3.9))).toBeDefined();
    expect(patrol.stopCar(into(4.1))).toBeUndefined();
    expect([pile.wrecks.length, patrol.incidents]).toEqual([1, 1]);
  });

  it("the next car in its place is whole", () => {
    const { patrol, view, world, pile } = chased();
    patrol.stopCar(into(12));
    world.pose = undefined;
    patrol.step(view);
    world.pose = POSE;
    patrol.step(view);
    patrol.stopCar(into(12));
    expect([pile.wrecks, patrol.incidents]).toEqual([[], 2]);
  });

  it("a vehicle that comes down on it counts too; the number is that of its body", () => {
    const { patrol, pile } = chased(POSE, [FAR]);
    patrol.land(1, 3.9);
    expect(patrol.incidents).toBe(0);
    patrol.land(1, 5);
    expect([patrol.incidents, pile.wrecks]).toEqual([1, []]);
    patrol.land(0, 14);
    expect([patrol.incidents, pile.wrecks]).toEqual([2, [POSE]]);
    // Its roof is no police car's any more.
    patrol.land(1, 14);
    expect(patrol.incidents).toBe(2);
  });

  it("stands dead in a game that has no wrecks", () => {
    const stall = vi.fn();
    const squad = { ...oneCar({ step: () => POSE }), stall, wanted: 7 };
    const patrol = createPatrol(squad, () => true);
    for (const id of [1, 2, 3, 4]) patrol.hit("traffic", id, true);
    patrol.step(setup().view);
    expect(patrol.stopCar(into(14))).toBeDefined();
    expect(stall).toHaveBeenCalledExactlyOnceWith(0);
    expect(patrol.wanted).toBe(7);
  });

  it("starts from 0 with the next chase", () => {
    const { patrol, view, world, counted } = chased();
    patrol.stopCar(into(10));
    world.enabled = false;
    patrol.step(view);
    expect([patrol.phase, patrol.incidents, counted.at(-1)]).toEqual(["idle", 0, 0]);
  });

  it("starts from 0 after a catch: who is free again has rammed nobody", () => {
    const { patrol, view } = chased();
    for (let i = 0; i < 3; i++) {
      patrol.stopCar(into(5));
      for (let step = 0; step < steps(3); step++) patrol.step({ ...view, ...goes });
    }
    expect(patrol.incidents).toBeGreaterThan(1);
    for (let i = 0; i < steps(20) && patrol.phase !== "caught"; i++) patrol.step(view);
    expect(patrol.phase).toBe("caught");
    patrol.step({ ...view, scene: "over" });
    expect([patrol.phase, patrol.incidents]).toEqual(["leaving", 0]);
  });

  it("brings the police back while they drive off, and says that more come", () => {
    const { patrol, view, wants } = chased();
    const on = { ...view, ...goes };
    expect(patrol.more).toBe(false);
    patrol.stopCar(into(5));
    expect(patrol.more).toBe(true);
    for (let i = 1; i < steps(3); i++) patrol.step(on);
    expect(patrol.more).toBe(true);
    patrol.step(on);
    expect(patrol.more).toBe(false);
    for (let i = 0; i < steps(118); i++) patrol.step(on);
    expect(patrol.phase).toBe("leaving");
    patrol.stopCar(into(5));
    // This one starts a chase, and its text is that of the start.
    expect([patrol.phase, patrol.incidents, patrol.more]).toEqual(["chasing", 2, false]);
    // With ten on their way nobody else can come.
    for (let i = 0; i < steps(3); i++) patrol.step(on);
    wants.cars = 10;
    patrol.stopCar(into(5));
    expect([patrol.incidents, patrol.more]).toEqual([3, false]);
  });

  describe("with only a dead car left, which the player looks at", () => {
    function deadOnly() {
      const all = chased();
      const on = { ...all.view, ...goes };
      for (let i = 0; i < steps(120); i++) all.patrol.step(on);
      expect(all.patrol.phase).toBe("leaving");
      all.stalled.push(1);
      all.patrol.step(on);
      all.patrol.step(on);
      return { ...all, on };
    }

    it("the chase is over, and the car stays until the squad takes it away", () => {
      const { patrol, world, seen, asked, on } = deadOnly();
      const before = asked();
      patrol.step(on);
      expect([patrol.pose, patrol.phase, patrol.poses]).toEqual([
        undefined,
        "idle",
        [{ ...POSE, dead: true }],
      ]);
      // The squad drops all cars at once when it hears "idle". Nobody drives, so nobody needs the boxes.
      expect(seen.at(-1)?.phase).toBe("leaving");
      expect(asked()).toBe(before);
      world.pose = undefined;
      patrol.step(on);
      patrol.step(on);
      expect([seen.at(-1)?.phase, patrol.phase, patrol.poses]).toEqual(["idle", "idle", []]);
    });

    it("four hits or a speed ticket start the next chase", () => {
      for (const starts of ["hits", "ticket"] as const) {
        const { patrol, start, on, seen } = deadOnly();
        if (starts === "hits") start();
        else patrol.call();
        expect(patrol.phase).toBe("chasing");
        patrol.step(on);
        expect(seen.at(-1)?.phase).toBe("chasing");
      }
    });

    it("it goes at once when the player turns the chases off (REQ-052)", () => {
      const { patrol, world, seen, on } = deadOnly();
      world.enabled = false;
      patrol.step(on);
      expect([seen.at(-1)?.phase, patrol.poses]).toEqual(["idle", []]);
    });
  });
});

describe("the car of an officer who is on foot (REQ-098)", () => {
  it("cannot be taken while the police hold the player", () => {
    const { patrol, view } = chased();
    expect(patrol.empty(1)).toHaveLength(1);
    for (let i = 1; i < steps(POLICE.catchTime); i++) patrol.step(view);
    expect([patrol.phase, patrol.empty(1)]).toEqual(["caught", []]);
  });

  it("can be taken while it stands; the other cars, with their officers, cannot", () => {
    const { patrol, left, world, view } = chased(POSE, [{ ...POSE, x: 30 }]);
    expect(patrol.empty(undefined)).toEqual([]);
    expect(patrol.empty(1)).toEqual([{ slot: 1, pose: POSE }]);
    world.pose = { ...POSE, speed: 3 };
    patrol.step(view);
    expect(patrol.empty(1)).toEqual([]);
    patrol.takeAway(1);
    expect([left, patrol.places[1]]).toEqual([[1], undefined]);
    expect(patrol.nearestTo(POSE)).toMatchObject([{ x: 30 }]);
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
    expect(patrol.sirens(PARKED)).toEqual([]);
    check.car = undefined;
    expect([patrol.boxes, patrol.places]).toEqual([[], [undefined]]);
  });

  it("starts a chase when it is rammed at 4 m/s or more, and keeps its place for the dent", () => {
    const { patrol, view, check, begun } = parked();
    expect(patrol.stopCar(into(3.9))).toBeDefined();
    expect([patrol.phase, patrol.takeKnocks()]).toEqual(["idle", []]);
    expect(patrol.stopCar(into(4.1))).toBeDefined();
    // The first incident of its chase, and nobody has said yet what the police want.
    expect([patrol.phase, patrol.incidents, patrol.more]).toEqual(["chasing", 1, false]);
    expect(patrol.takeKnocks()).toMatchObject([{ index: PARKED_SLOT }]);
    expect(patrol.places[PARKED_SLOT]).toBe(PARKED);
    patrol.step(view);
    expect([check.car, begun.map(({ pose }) => pose)]).toEqual([undefined, [PARKED]]);
    patrol.step(view);
    expect(begun).toHaveLength(1);
  });

  it("can be taken by the player, and only that one starts a chase (REQ-098)", () => {
    const { patrol, view, check, begun } = parked();
    expect(patrol.empty(undefined)).toEqual([{ slot: PARKED_SLOT, pose: PARKED }]);
    patrol.takeAway(PARKED_SLOT);
    expect([check.car, patrol.empty(undefined), patrol.phase]).toEqual([undefined, [], "idle"]);
    patrol.alarm();
    expect(patrol.phase).toBe("chasing");
    patrol.step(view);
    // The car of the player is none of the police any more.
    expect(begun).toEqual([]);
  });

  it("can be taken without a chase while the player allows none (REQ-098)", () => {
    const { patrol, world } = parked();
    world.enabled = false;
    patrol.takeAway(PARKED_SLOT);
    patrol.alarm();
    expect(patrol.phase).toBe("idle");
  });

  it("is rammed without a chase while the player allows none", () => {
    const { patrol, world, view, check, begun } = parked();
    world.enabled = false;
    patrol.stopCar(into(20));
    patrol.step(view);
    expect([patrol.phase, check.car, begun]).toEqual(["idle", PARKED, []]);
    expect(patrol.incidents).toBe(0);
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

  it("REQ-080 stays at its check in a chase until somebody can drive it", () => {
    const { patrol, view, check, begun, code } = parked();
    code.ready = false;
    patrol.call();
    patrol.step(view);
    expect([patrol.phase, check.car, begun]).toEqual(["chasing", PARKED, []]);
    expect(patrol.places[PARKED_SLOT]).toBe(PARKED);
    code.ready = true;
    patrol.step(view);
    expect([check.car, begun.map(({ pose }) => pose)]).toEqual([undefined, [PARKED]]);
  });

  it("is a wreck under a tank or at 50 km/h, and the chase begins without it", () => {
    const { patrol, view, check, begun, pile, left } = parked();
    const over = { ...into(3), z: 18 };
    patrol.rollOver({ ...over, speed: 0.9 }, tank);
    patrol.rollOver({ ...over, flight: { above: 3 } }, tank);
    expect(pile.wrecks).toEqual([]);
    patrol.rollOver(over, tank);
    expect([pile.wrecks, patrol.incidents, left]).toEqual([[PARKED], 1, []]);
    expect([check.car, patrol.phase, patrol.boxes]).toEqual([undefined, "chasing", []]);
    patrol.step(view);
    expect(begun).toEqual([]);
    const fast = parked();
    expect(fast.patrol.stopCar(into(14))).toBeUndefined();
    expect([fast.pile.wrecks, fast.check.car, fast.patrol.phase]).toEqual([
      [PARKED],
      undefined,
      "chasing",
    ]);
  });

  it("is a wreck also with chases off, but nobody comes", () => {
    const { patrol, world, check, pile } = parked();
    world.enabled = false;
    patrol.rollOver({ ...into(3), z: 18 }, tank);
    expect([pile.wrecks, check.car, patrol.phase]).toEqual([[PARKED], undefined, "idle"]);
  });

  it("without room for a wreck it stays, and drives off in the chase", () => {
    const { patrol, view, check, begun, pile, stalled } = parked();
    pile.room = false;
    patrol.rollOver({ ...into(3), z: 18 }, tank);
    expect([check.car, patrol.phase, stalled]).toEqual([PARKED, "chasing", []]);
    patrol.step(view);
    expect(begun).toHaveLength(1);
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

  it("the bicycle is stopped by it and leaves no dent (REQ-093)", () => {
    const { patrol, view, start } = setup();
    start();
    patrol.step(view);
    const bike = { x: 0, z: 2.3, heading: 0, speed: 10 };
    expect(patrol.stopCar(bike, bicycle)?.z).toBeCloseTo(2.95 - bicycle.length / 2, 5);
    expect(patrol.takeKnocks()).toEqual([]);
    expect(patrol.incidents).toBe(0);
  });
});

describe("an officer runs to a tank that stands (REQ-095)", () => {
  it("their car waits, the plain rule waits, and the grab is the catch", () => {
    const { patrol, view, waited } = chased();
    expect(waited).toEqual([undefined]);
    for (let i = 0; i < steps(3); i++) patrol.step({ ...view, grab: "on", waits: 1 });
    expect([patrol.phase, waited.at(-1)]).toEqual(["chasing", 1]);
    patrol.step({ ...view, grab: "done", waits: 1 });
    expect([patrol.phase, patrol.held]).toEqual(["caught", true]);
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
    expect(patrol.sirens({ x: 3, z: 1 })).toEqual([]);
    start();
    expect(patrol.sirens({ x: 3, z: 1 })).toEqual([]);
    patrol.step(view);
    expect(patrol.sirens({ x: 3, z: 1 })).toEqual([5]);
    // From the airplane 12 m up (REQ-057).
    expect(patrol.sirens({ x: 3, z: 1, height: 12 })).toEqual([13]);
    world.pose = undefined;
    patrol.step(view);
    expect(patrol.sirens({ x: 3, z: 1 })).toEqual([]);
    world.pose = POSE;
    for (let i = 0; i < steps(POLICE.catchTime); i++) patrol.step(view);
    expect(patrol.phase).toBe("caught");
    expect(patrol.sirens({ x: 3, z: 1 })).toEqual([]);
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

  it("sounds two sirens: those of the cars nearest to the listener, the nearest first", () => {
    const { patrol } = chased(FAR, [BESIDE, { ...FAR, x: 90 }]);
    expect(patrol.sirens({ x: 40, z: 9 })).toEqual([9, Math.hypot(40, 13)]);
    expect(patrol.sirens({ x: 90, z: 6 })).toEqual([6, Math.hypot(50, 6)]);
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

describe("REQ-104 what the police know of their player", () => {
  const { hit, ticket, camera, theft, ram, wreck } = POLICE.deeds;
  const ROLLS = { x: 0, z: 0.2, heading: 0, speed: 3 };

  it("counts each object, also during a chase, but no bollard and nobody on foot", () => {
    const { patrol, view, start } = setup();
    expect(patrol.points).toBe(0);
    start();
    expect([patrol.phase, patrol.points]).toEqual(["chasing", 4 * hit]);
    // The chase needs no more hits, and the record goes on.
    patrol.hit("traffic", 4, true);
    patrol.hit("bollard", 7, true);
    patrol.hit("lamp", 8, false);
    expect(patrol.points).toBe(4 * hit);
    patrol.hit("lamp", 8, true);
    expect(patrol.points).toBe(5 * hit);
    for (let i = 0; i < steps(POLICE.sameObjectAgain); i++)
      patrol.step({ ...view, player: { ...view.player, speed: 20 } });
    patrol.hit("traffic", 4, true);
    expect(patrol.points).toBe(6 * hit);
  });

  it("counts a ticket, a speed camera and a car taken before an officer", () => {
    const { patrol } = setup();
    patrol.hit("camera", 0, true);
    expect(patrol.points).toBe(camera);
    patrol.call();
    expect(patrol.points).toBe(camera + ticket);
    patrol.alarm();
    expect(patrol.points).toBe(camera + ticket + theft);
  });

  it("a rammed police car counts once for each contact, and its end on top", () => {
    const { patrol, pile } = chased();
    const before = patrol.points;
    // A slow touch is none.
    patrol.land(0, POLICE.ramClosing - 1);
    expect(patrol.points).toBe(before);
    patrol.land(0, 5);
    patrol.land(0, 5);
    expect([patrol.points, pile.wrecks]).toEqual([before + ram, []]);
    const other = chased();
    other.patrol.land(0, POLICE.wreckSpeed);
    expect([other.patrol.points, other.pile.wrecks]).toEqual([before + ram + wreck, [POSE]]);
  });

  it("a car that a tank crushes counts once, also when it stands dead without room for a wreck", () => {
    const { patrol, pile, view, stalled } = chased();
    const before = patrol.points;
    pile.room = false;
    patrol.rollOver(ROLLS, tank);
    expect([patrol.points, stalled]).toEqual([before + ram + wreck, [1]]);
    patrol.step(view);
    patrol.rollOver(ROLLS, tank);
    patrol.land(0, POLICE.wreckSpeed);
    pile.room = true;
    patrol.rollOver(ROLLS, tank);
    expect([patrol.points, pile.wrecks.length]).toEqual([before + ram + wreck, 1]);
  });

  it("knows nothing new while the chases are off, or while the police hold the player", () => {
    const { patrol, world, view } = chased();
    const before = patrol.points;
    world.enabled = false;
    patrol.hit("lamp", 8, true);
    patrol.call();
    patrol.alarm();
    patrol.rollOver(ROLLS, tank);
    expect(patrol.points).toBe(before);
    world.enabled = true;
    const held = chased();
    for (let i = 0; i < steps(POLICE.catchTime); i++) held.patrol.step(view);
    expect(held.patrol.phase).toBe("caught");
    held.patrol.hit("traffic", 9, true);
    expect(held.patrol.points).toBe(before);
  });

  it("an arrest clears the record, and an escape does not", () => {
    const { patrol, view } = chased();
    const go = (seconds: number) => {
      for (let i = 0; i < steps(seconds); i++) patrol.step(view);
      return [patrol.phase, patrol.points];
    };
    expect(go(POLICE.catchTime)).toEqual(["caught", 4 * hit]);
    expect(go(POLICE.holdTime)).toEqual(["leaving", 0]);
    const free = chased();
    const far = { ...view, player: { ...view.player, x: 900, speed: 20 } };
    for (let i = 0; i < steps(POLICE.escapeTime); i++) free.patrol.step(far);
    expect([free.patrol.phase, free.patrol.points]).toEqual(["leaving", 4 * hit]);
  });
});
