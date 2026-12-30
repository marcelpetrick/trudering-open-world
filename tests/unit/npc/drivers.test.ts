// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068, REQ-088: the driver of a hit car gets out, yells at the player, looks at the damage, stays
// clear of everything and gets in again.
import { describe, expect, it } from "vitest";
import { bus } from "../../../src/car/busSpec";
import { ONE } from "./alone";
import { graphemes } from "./fixtures";
import { circleOutOfBox, type Box, type Velocity } from "../../../src/cars/collision";
import {
  ASIDE_EVERY,
  DRIVER_LINES,
  DRIVER_LINE_IDS,
  DRIVER_RADIUS,
  GET_OUT_SECONDS,
  LOOK_SECONDS,
  SMOKE_END,
  SMOKE_SECONDS,
  YELL_RANGE,
  YELL_SECONDS,
  createDrivers,
  driverLine,
  driverWords,
  wayRound,
  type CrashMemory,
  type DriverCar,
} from "../../../src/npc/drivers";

const DT = 1 / 60;
const box: Box = { x: 10, z: 20, heading: 0, halfLength: 2.25, halfWidth: 0.9 };
const car: DriverCar = { id: 7, box, still: true, drives: true, hitAt: 1 };
const nowhere = () => false;

/** A crash with the player's vehicle that nobody has spoken of yet (REQ-088). */
const crashOf = (more: Partial<CrashMemory> = {}): CrashMemory => ({
  who: ONE,
  ...{ rear: false, again: false, yelled: false, looked: false, smoked: false },
  ...more,
});

/** Steps the driver of one car for a time; `others` gives what else is there at a time. */
function scene(
  first: DriverCar = car,
  inside: (x: number, z: number) => boolean = nowhere,
  player?: { x: number; z: number },
) {
  const drivers = createDrivers();
  let now = first;
  const cues: { kind: string; rear: boolean; again: boolean; at: number }[] = [];
  let time = 0;
  let touched = 0;
  const run = (seconds: number, others: (t: number) => (Box & Velocity)[] = () => []) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      time += DT;
      const boxes = [{ ...now.box, speed: 0 }, ...others(t)];
      for (const { kind, rear, again, driver } of drivers.step(DT, [now], {
        boxes,
        inside,
        playerFor: () => player,
      })) {
        expect(driver.id).toBe(7);
        cues.push({ kind, rear, again, at: time });
      }
      for (const { x, z } of drivers.out)
        for (const other of boxes)
          if (circleOutOfBox(x, z, DRIVER_RADIUS - 0.01, other)) touched += 1;
    }
    return drivers.out[0];
  };
  return {
    ...{ drivers, run, cues, kinds: () => cues.map(({ kind }) => kind) },
    set: (next: Partial<DriverCar>) => (now = { ...now, ...next }),
    move: (next: typeof player) => (player = next),
    touched: () => touched,
    time: () => time,
  };
}

describe("REQ-068 the driver of a hit car", () => {
  it("gets out on the left once the car has stood for 1.2 s, and not while it moves", () => {
    const { run, set, drivers } = scene({ ...car, still: false });
    expect(run(5)).toBeUndefined();
    set({ still: true });
    expect(run(GET_OUT_SECONDS - 2 * DT)).toBeUndefined();
    const out = run(3 * DT);
    expect(out).toMatchObject({ id: 7, stage: "out", exit: "left" });
    // The left of a car that faces +z is +x.
    expect(out?.x).toBeGreaterThan(box.x + box.halfWidth + DRIVER_RADIUS);
    expect(drivers.ready(7)).toBe(false);
  });

  it("walks round the car to the kerb side where it was hit, and complains once", () => {
    const { run, cues, touched } = scene();
    const out = run(GET_OUT_SECONDS + 8);
    expect(out).toMatchObject({ stage: "look", pace: 0, said: 1, line: driverLine(7, 1) });
    expect(out?.x).toBeCloseTo(box.x - box.halfWidth - 0.65, 1);
    expect(out?.z).toBeCloseTo(box.z + box.halfLength - 0.4, 1);
    // They look at the car, to the left of their way.
    expect(Math.sin(out?.heading ?? 0)).toBeGreaterThan(0.5);
    run(LOOK_SECONDS);
    // No player had a part in it: another car hit this one.
    expect(cues).toEqual([
      { kind: "aside", rear: false, again: false, at: expect.any(Number) as number },
    ]);
    expect(touched()).toBe(0);
  });

  it("gets in again and is ready when the car drives, and else stays", () => {
    const drives = scene();
    drives.run(GET_OUT_SECONDS + 8 + LOOK_SECONDS + 8);
    expect(drives.drivers.ready(7)).toBe(true);
    expect(drives.drivers.out).toEqual([]);
    // Hit again: the driver gets out again.
    drives.drivers.getOut(7);
    expect(drives.drivers.ready(7)).toBe(false);
    expect(drives.run(GET_OUT_SECONDS + 1)).toMatchObject({ stage: "out" });
    drives.drivers.getOut(7);
    expect(drives.drivers.out).toHaveLength(1);
    drives.drivers.getOut(99);

    const broken = scene({ ...car, drives: false, hitAt: -1 });
    const waits = broken.run(60);
    expect(waits).toMatchObject({ stage: "look", said: 1 });
    expect(waits?.z).toBeLessThan(box.z);
  });

  it("stays outside when the car is pressed or pushed while they walk back (REQ-082)", () => {
    for (const change of [{ drives: false, crushed: true }, { still: false }]) {
      const { run, set, drivers } = scene();
      for (let t = 0; t < 40 && run(DT)?.stage !== "back"; t += DT);
      expect(drivers.out[0]?.stage).toBe("back");
      set(change);
      const waits = run(LOOK_SECONDS + 20);
      expect(waits?.stage).toMatch(/^(out|look)$/);
      expect(drivers.ready(7)).toBe(false);
    }
  });

  it("uses the right door beside a wall, then the rear end, then the front end, else none", () => {
    expect(scene(car, (x) => x > 11).run(2)).toMatchObject({ exit: "right" });
    const doors = (x: number) => x > 11 || x < 9;
    const rear = scene(car, doors).run(GET_OUT_SECONDS + DT);
    expect(rear?.exit).toBe("rear");
    expect(rear?.x).toBeCloseTo(box.x, 1);
    expect(rear?.z).toBeCloseTo(box.z - box.halfLength - 0.65, 1);
    expect(Math.cos(rear?.heading ?? 0)).toBeLessThan(-0.95);
    const behind = (x: number, z: number) => doors(x) || z < box.z - 2;
    const front = scene(car, behind).run(GET_OUT_SECONDS + DT);
    expect(front?.exit).toBe("front");
    expect(front?.x).toBeCloseTo(box.x, 1);
    expect(front?.z).toBeCloseTo(box.z + box.halfLength + 0.65, 1);
    expect(Math.cos(front?.heading ?? 0)).toBeGreaterThan(0.95);
    expect(scene(car, (x, z) => behind(x, z) || z > box.z + 2).run(5)).toBeUndefined();
    // Another car stands beside the left door.
    const beside = { ...box, x: box.x + 2, speed: 0 };
    expect(scene().run(1.3, () => [beside])).toMatchObject({ exit: "right" });
  });

  it("gets out of a bus at its front door on the right, and on the left beside a wall (REQ-103)", () => {
    const long: Box = { ...box, halfLength: 5, halfWidth: 1.25 };
    const door = scene({ ...car, box: long }).run(GET_OUT_SECONDS + DT);
    expect(door?.exit).toBe("right");
    // The right of a bus that faces +z is -x; its door is 0.6 m behind its front.
    expect(door?.x).toBeCloseTo(box.x - long.halfWidth - 0.65, 1);
    expect(door?.z).toBeCloseTo(box.z + bus.exit.along, 1);
    const wall = scene({ ...car, box: long }, (x) => x < 8.7).run(GET_OUT_SECONDS + DT);
    expect(wall?.exit).toBe("left");
    // The larger vans have their door on the left, 1.75 m behind their front.
    for (const halfLength of [2.95, 3.25]) {
      const van = scene({ ...car, box: { ...box, halfLength } }).run(GET_OUT_SECONDS + DT);
      expect(van?.exit).toBe("left");
      expect(van?.z).toBeCloseTo(box.z + halfLength - 1.75, 1);
    }
  });

  it("walks back to the end of the car where they got out, and gets in there", () => {
    // Beside the doors stand walls that end before the corners of the car.
    const doors = (x: number, z: number) => Math.abs(z - box.z) < 0.6 && Math.abs(x - box.x) > 1;
    for (const [exit, blocked] of [
      ["rear", doors],
      ["front", (x: number, z: number) => doors(x, z) || (z < box.z - 2 && Math.abs(x - 10) < 1)],
    ] as const) {
      const { run, drivers, touched } = scene({ ...car, hitAt: 0.9 }, blocked);
      expect(run(GET_OUT_SECONDS + DT)).toMatchObject({ exit });
      let last = { x: 0, z: 0 };
      for (let t = 0; t < 40 && !drivers.ready(7); t += DT) {
        const out = run(DT);
        if (out) last = { x: out.x, z: out.z };
      }
      expect(drivers.ready(7)).toBe(true);
      const end = exit === "rear" ? -1 : 1;
      expect(last.x).toBeCloseTo(box.x, 0);
      expect(last.z).toBeCloseTo(box.z + end * (box.halfLength + 0.65), 0);
      expect(touched()).toBe(0);
    }
  });

  it("never gets out beyond the railing of a bridge, however near it is (A-66)", () => {
    /** Where the driver is after getting out, with railings so far (m) from the sides of the car. */
    const outAt = (
      left?: number,
      right?: number,
      crushed = false,
      others: Box[] = [],
      ends = 0,
    ) => {
      const drivers = createDrivers();
      const rail = (x: number) => ({ x, z: box.z, heading: 0, halfLength: 50, halfWidth: 0 });
      const across = (end: number) => ({
        ...{ x: box.x, z: box.z + end * (box.halfLength + 0.1), heading: Math.PI / 2 },
        ...{ halfLength: 50, halfWidth: 0 },
      });
      const railings = [
        ...[-1, 1].slice(0, ends).map(across),
        ...(left === undefined ? [] : [rail(box.x + box.halfWidth + left)]),
        ...(right === undefined ? [] : [rail(box.x - box.halfWidth - right)]),
      ];
      const boxes = [box, ...others].map((one) => ({ ...one, speed: 0 }));
      for (let t = 0; t < 2; t += DT)
        drivers.step(DT, [{ ...car, crushed }], { boxes, inside: nowhere, railings });
      return drivers.out[0];
    };
    expect(outAt()).toMatchObject({ exit: "left" });
    // The railing cuts into the car, touches it, stands beside it, and is where the driver stands.
    for (const gap of [-0.1, 0, 0.025, 0.1, 0.29, 0.31, 0.9]) {
      expect(outAt(gap), `${gap} m on the left`).toMatchObject({ exit: "right" });
      expect(outAt(undefined, gap), `${gap} m on the right`).toMatchObject({ exit: "left" });
      expect(outAt(gap, gap), `${gap} m on both sides`).toMatchObject({ exit: "rear" });
      expect(outAt(gap, gap, false, [], 1), `and behind`).toMatchObject({ exit: "front" });
      expect(outAt(gap, gap, false, [], 2), `and in front`).toBeUndefined();
    }
    expect(outAt(1.1)).toMatchObject({ exit: "left" });
    // Under a tank they must get out: on the side without the railing, also when the tank is there.
    const tank = { ...box, x: box.x - 1.5 };
    const all = [tank, { ...box, z: box.z - 4 }, { ...box, z: box.z + 4 }];
    expect(outAt(0.1, undefined, true, all)).toMatchObject({ exit: "right" });
    expect(outAt(0.1, 0.1, true)).toMatchObject({ exit: "rear" });
    expect(outAt(0.1, 0.1, true, [], 2)).toMatchObject({ exit: "left" });
  });

  it("slips past the end of a car that is pushed against the railing, never over it (A-66)", () => {
    const rail = { x: box.x - 2, z: box.z, heading: 0, halfLength: 50, halfWidth: 0 };
    /** The player pushes the car at 0.5 m/s until it stands `last` m from the railing. */
    const squeeze = (last: number, railings: Box[], inside: (x: number) => boolean = nowhere) => {
      const drivers = createDrivers();
      const steps: { x: number; z: number; touches: boolean }[] = [];
      for (let t = 0; t < 16; t += DT) {
        const pushed = t > 10 ? Math.min(1.1 - last, (t - 10) * 0.5) : 0;
        const at = { ...box, x: box.x - pushed };
        const boxes = [{ ...at, speed: 0, vx: pushed > 0 ? -0.5 : 0, vz: 0 }];
        drivers.step(DT, [{ ...car, hitAt: 0, box: at, still: pushed === 0 }], {
          ...{ boxes, inside, railings },
        });
        const [out] = drivers.out;
        if (!out) continue;
        const touches = circleOutOfBox(out.x, out.z, DRIVER_RADIUS - 0.01, at) !== undefined;
        steps.push({ x: out.x, z: out.z, touches });
      }
      return steps;
    };
    const steps = squeeze(0.05, [rail]);
    expect(steps.length).toBeGreaterThan(800);
    expect(Math.min(...steps.map(({ x }) => x))).toBeGreaterThanOrEqual(
      rail.x + DRIVER_RADIUS - 1e-9,
    );
    // From where the car takes their room until they are past its end it takes less than 1 s.
    expect(steps.filter(({ touches }) => touches).length).toBeLessThan(60);
    expect(steps.at(-1)?.touches).toBe(false);
    // Shut in at both ends as well, they stay on their side.
    const ends = [-1, 1].map((end) => ({
      ...{ x: rail.x + 2, z: box.z + end * 2.4, heading: Math.PI / 2, halfLength: 2, halfWidth: 0 },
    }));
    const shut = squeeze(0.05, [rail, ...ends]);
    expect(Math.min(...shut.map(({ x }) => x))).toBeGreaterThan(rail.x);
    // With a wall in the car's place there is no way out at all: they stand still.
    const stuck = squeeze(0.05, [rail, ...ends], (x) => x > box.x + 0.05);
    expect(Math.min(...stuck.map(({ x }) => x))).toBeGreaterThan(rail.x);
    expect(stuck.at(-1)).toEqual({ ...stuck.at(-60), touches: true });
  });

  it("goes round the other end when the car that hit it stands in the way", () => {
    const behind = [{ ...box, z: box.z - 4.7, speed: 0 }];
    const { run, touched, drivers } = scene({ ...car, hitAt: -1 });
    const out = run(GET_OUT_SECONDS + 13, () => behind);
    expect(out).toMatchObject({ stage: "look", settled: false });
    expect(out?.x).toBeCloseTo(box.x - box.halfWidth - 0.65, 1);
    expect(out?.z).toBeLessThan(box.z);
    run(LOOK_SECONDS + 10, () => behind);
    expect(drivers.ready(7)).toBe(true);
    expect(touched()).toBe(0);
  });

  it("looks from where they stand when both ends are shut, and gets in there", () => {
    const shut = (_x: number, z: number) => Math.abs(z - box.z) > 2.4;
    const { run, set, drivers, cues } = scene({ ...car, hitAt: -1 }, shut);
    const out = run(GET_OUT_SECONDS + 7);
    expect(out).toMatchObject({ stage: "look", settled: true, pace: 0 });
    expect(out?.x).toBeGreaterThan(box.x + box.halfWidth);
    // The car moves: they look for a way again.
    set({ still: false });
    expect(run(DT)).toMatchObject({ stage: "out", settled: false });
    set({ still: true });
    run(7);
    expect(cues).toHaveLength(1);
    run(LOOK_SECONDS + 6);
    expect(drivers.ready(7)).toBe(true);
  });

  it("drives on without getting out when all four places stay blocked, if the car still drives", () => {
    const between = (x: number, z: number) => Math.abs(x - box.x) > 1 || Math.abs(z - box.z) > 2.4;
    const { run, drivers } = scene(car, between);
    run(LOOK_SECONDS - DT);
    expect(drivers.ready(7)).toBe(false);
    expect(run(2 * DT)).toBeUndefined();
    expect(drivers.ready(7)).toBe(true);
    const broken = scene({ ...car, drives: false }, between);
    broken.run(30);
    expect(broken.drivers.ready(7)).toBe(false);
  });

  it("does not get out in front of a car that comes, and runs from one when outside", () => {
    const coming = (t: number) => [{ ...box, x: box.x + 2.4, z: -20 + 12 * t, speed: 12 }];
    const waits = scene();
    // From 40 m away it passes after about 3.5 s.
    expect(waits.run(1.4, () => coming(2.2))).toBeUndefined();
    const runs = scene();
    runs.run(1.4);
    const [before] = runs.drivers.out;
    const x = before?.x ?? 0;
    const out = runs.run(0.4, (t) => coming(1.8 + t));
    expect(out).toMatchObject({ fleeing: true, stage: "out", said: 1 });
    expect(Math.abs((out?.x ?? x) - x)).toBeGreaterThan(0.1);
    expect(runs.touched()).toBe(0);
  });

  it("is never touched, also when the car beside them is hit again and slides at them", () => {
    const { run, set, touched, drivers } = scene();
    run(GET_OUT_SECONDS + 8);
    // The player comes at 60 km/h from the left into the side of the car: they run from it at once.
    run(1, (t) => [
      { ...box, heading: -Math.PI / 2, x: box.x + 20 - 16 * t, z: box.z + 1, speed: 16 },
    ]);
    expect(drivers.out[0]).toMatchObject({ fleeing: true });
    const { x = 0, z = 0 } = drivers.out[0] ?? {};
    expect(Math.hypot(x - box.x, z - box.z)).toBeGreaterThan(4);
    for (let i = 1; i <= 60; i++) {
      set({ still: false, box: { ...box, x: box.x - i * 0.1 } });
      run(DT, () => [{ ...box, x: box.x - i * 0.1, speed: 0, vx: -6, vz: 0 }]);
    }
    expect(touched()).toBe(0);
    // Then they come back to it.
    set({ still: true });
    expect(run(12)).toMatchObject({ stage: "look" });
  });

  it("forgets the driver of a car that is gone", () => {
    const { run, drivers } = scene();
    run(2);
    expect(drivers.out).toHaveLength(1);
    drivers.step(DT, [], { boxes: [], inside: nowhere });
    expect(drivers.out).toEqual([]);
  });

  it("goes round the nearer end of the car, never through it", () => {
    const target = { side: -1.55, along: 1.8 };
    expect(wayRound(box, { side: 1.55, along: 0 }, target)).toEqual({ side: 1.55, along: 2.9 });
    expect(wayRound(box, { side: 1.55, along: 2.9 }, target)).toEqual({ side: -1.55, along: 2.9 });
    expect(wayRound(box, { side: -1.55, along: 2.9 }, target)).toBe(target);
    const rear = { side: -1.55, along: -1.8 };
    expect(wayRound(box, { side: 1.55, along: 0 }, rear)).toEqual({ side: 1.55, along: -2.9 });
    expect(wayRound(box, { side: -0.5, along: -2.9 }, { side: 1.55, along: -1 })).toEqual({
      ...{ side: 1.55, along: -2.9 },
    });
  });

  it("goes along the side of the car to one of its ends, and round a corner from the other end", () => {
    const front = { side: 0, along: 2.9 };
    expect(wayRound(box, { side: -1.55, along: 0 }, front)).toEqual({ side: -1.55, along: 2.9 });
    expect(wayRound(box, { side: -1.55, along: 2.9 }, front)).toBe(front);
    expect(wayRound(box, { side: 0.1, along: -2.9 }, front)).toEqual({ side: 1.55, along: -2.9 });
    expect(wayRound(box, { side: 1.55, along: -2.9 }, front)).toEqual({ side: 1.55, along: 2.9 });
    const rear = { side: 0, along: -2.9 };
    expect(wayRound(box, { side: 1.55, along: 0 }, rear)).toEqual({ side: 1.55, along: -2.9 });
    expect(wayRound(box, { side: 0, along: -2.7 }, rear)).toBe(rear);
  });

  it("has short German lines, another one each time", () => {
    for (const line of DRIVER_LINES) {
      expect(line).toBe(line.normalize("NFC"));
      expect(graphemes(line)).toBeLessThanOrEqual(16);
    }
    for (let id = 0; id < 50; id++) {
      expect(driverLine(id, 1)).not.toBe(driverLine(id, 2));
      expect(DRIVER_LINES[driverLine(id, 2)]).toBeDefined();
    }
  });

  it("asks for each line by an ID, in the order of the rows of the bubbles", () => {
    expect(DRIVER_LINE_IDS.map(driverWords)).toEqual(DRIVER_LINES);
    expect(new Set(DRIVER_LINE_IDS).size).toBe(12);
    expect(driverWords("driver.car")).toBe("Mein Auto!");
    expect(DRIVER_LINES[11]).toBe("Bro, mein Auto!");
  });
});

describe("REQ-088 the driver of a car that the player hit", () => {
  /** The player stands so far (m) behind the driver's door. */
  const playerAt = (away: number) => ({ x: box.x + box.halfWidth + 0.65, z: box.z + 0.1 - away });
  const hit = (more: Partial<CrashMemory> = {}, rest: Partial<DriverCar> = {}): DriverCar => ({
    ...{ ...car, crash: crashOf(more) },
    ...rest,
  });

  it("yells at the player for 4 s from the door, then looks at the damage, one line each", () => {
    const player = playerAt(5);
    const { run, cues, kinds, drivers } = scene(hit({ rear: true }), nowhere, player);
    const out = run(GET_OUT_SECONDS + DT);
    expect(out?.stage).toBe("yell");
    expect(out?.shouting).toBeCloseTo(YELL_SECONDS, 1);
    expect(out?.waving).toBeCloseTo(YELL_SECONDS, 1);
    expect(kinds()).toEqual(["yell"]);
    const at = { x: out?.x, z: out?.z };
    run(YELL_SECONDS - 2 * DT);
    // They have turned from the door to the player, behind the car, and wave until the end.
    expect(out).toMatchObject({ stage: "yell", pace: 0, ...at });
    expect(Math.cos(out?.heading ?? 0)).toBeCloseTo(-1, 6);
    expect(out?.waving).toBeGreaterThan(0);
    run(3 * DT);
    expect(out).toMatchObject({ stage: "out", waving: 0 });
    run(8);
    expect(out).toMatchObject({ stage: "look" });
    run(LOOK_SECONDS + 8);
    expect(drivers.ready(7)).toBe(true);
    expect(cues.map(({ kind, rear, again }) => [kind, rear, again])).toEqual([
      ["yell", true, false],
      ["look", true, false],
    ]);
  });

  it("does not yell when the player is farther than 40 m, also when they come back later", () => {
    for (const [away, first] of [
      [YELL_RANGE - 0.01, "yell"],
      [YELL_RANGE + 0.01, "out"],
    ] as const) {
      const player = playerAt(away);
      const { run, kinds } = scene(hit(), nowhere, player);
      expect(run(GET_OUT_SECONDS + DT)?.stage).toBe(first);
      player.z = box.z - 5;
      run(20);
      expect(kinds()).toEqual(first === "yell" ? ["yell", "look"] : ["look"]);
    }
  });

  it("says each line once in a crash, however often they get out again", () => {
    const { run, kinds, set, drivers } = scene(hit(), nowhere, playerAt(5));
    run(GET_OUT_SECONDS + 30);
    expect(drivers.ready(7)).toBe(true);
    drivers.getOut(7);
    run(GET_OUT_SECONDS + 30);
    expect(kinds()).toEqual(["yell", "look"]);
    // A new crash is a new memory; now they know the player.
    set({ crash: crashOf({ again: true }) });
    drivers.getOut(7);
    run(GET_OUT_SECONDS + DT);
    expect(kinds()).toEqual(["yell", "look", "yell"]);
  });

  it("yells on at the car when the player is gone all at once", () => {
    const { run, kinds, move } = scene(hit(), nowhere, playerAt(5));
    const out = run(GET_OUT_SECONDS + 1);
    move(undefined);
    run(2);
    // From the left side the car is in the direction of -x.
    expect(out?.stage).toBe("yell");
    expect(Math.sin(out?.heading ?? 0)).toBeLessThan(-0.9);
    expect(kinds()).toEqual(["yell"]);
  });

  it("looks at the car that is taken from them when the player is gone all at once (REQ-098)", () => {
    const { run, move } = scene({ ...car, taken: true, drives: false }, nowhere, { x: 60, z: 20 });
    const out = run(GET_OUT_SECONDS + 10);
    // They stand on the kerb, on the side of -x, and the player is in the direction of +x.
    expect([out?.stage, Math.sign((out?.x ?? 0) - box.x)]).toEqual(["look", -1]);
    const faces = (x: number, z: number) =>
      Math.cos((out?.heading ?? 0) - Math.atan2(x - (out?.x ?? 0), z - (out?.z ?? 0)));
    expect(faces(60, 20)).toBeCloseTo(1, 6);
    expect(faces(box.x, box.z)).toBeLessThan(0.99);
    move(undefined);
    run(3);
    expect(faces(box.x, box.z)).toBeCloseTo(1, 6);
  });

  it("yells from where they stand when the player hits a car whose driver is out already", () => {
    const { run, kinds, set } = scene(car, nowhere, playerAt(5));
    const out = run(GET_OUT_SECONDS + 8);
    expect(out?.stage).toBe("look");
    const { x, z } = out as { x: number; z: number };
    set({ crash: crashOf() });
    run(DT);
    expect(out).toMatchObject({ stage: "yell", x, z });
    run(YELL_SECONDS + 1);
    expect(kinds()).toEqual(["aside", "yell", "look"]);
  });

  it("runs from a car while they yell, does not begin again, and complains at most every 6 s", () => {
    const { run, kinds, cues } = scene(hit(), nowhere, playerAt(5));
    const out = run(GET_OUT_SECONDS + 1);
    expect(out?.stage).toBe("yell");
    /** A car comes at them from behind for this long. */
    const chased = (seconds: number) =>
      run(seconds, () => [{ ...box, x: out?.x ?? 0, z: (out?.z ?? 0) - 9, speed: 8 }]);
    chased(0.5);
    expect(out).toMatchObject({ stage: "out", fleeing: true });
    expect(kinds()).toEqual(["yell"]);
    chased(ASIDE_EVERY);
    const [yell, aside] = cues;
    expect(aside?.kind).toBe("aside");
    expect((aside?.at ?? 0) - (yell?.at ?? 0)).toBeCloseTo(ASIDE_EVERY, 1);
    chased(ASIDE_EVERY);
    expect(kinds()).toEqual(["yell", "aside", "aside"]);
    // They have run far away, come back and look at the damage.
    run(60);
    expect(kinds()).toEqual(["yell", "aside", "aside", "look"]);
  });

  it("calls from inside every 6 s while all four places are blocked, and gets out once one is free", () => {
    let shut = true;
    const blocked = (x: number, z: number) =>
      shut && (Math.abs(x - box.x) > 1 || Math.abs(z - box.z) > 2.4);
    const { run, kinds, cues, drivers } = scene(hit({}, { drives: false }), blocked, playerAt(5));
    expect(run(GET_OUT_SECONDS + 2 * ASIDE_EVERY + 1)).toBeUndefined();
    expect(kinds()).toEqual(["aside", "aside", "aside"]);
    expect((cues[1]?.at ?? 0) - (cues[0]?.at ?? 0)).toBeCloseTo(ASIDE_EVERY, 1);
    expect(drivers.ready(7)).toBe(false);
    shut = false;
    expect(run(DT)).toMatchObject({ stage: "yell" });
    // Nobody hears them from far away, and nobody calls when another car hit them.
    for (const [one, player] of [
      [hit({}, { drives: false }), playerAt(YELL_RANGE + 5)],
      [{ ...car, drives: false }, playerAt(5)],
    ] as const) {
      shut = true;
      const quiet = scene(one, blocked, player);
      quiet.run(20);
      expect(quiet.kinds()).toEqual([]);
    }
  });

  it("smokes only at the damage, for 14 s, and then gets in; the arm is down again", () => {
    const { run, drivers } = scene(hit(), nowhere, playerAt(5));
    expect(drivers.smoke(7)).toBeUndefined();
    const out = run(GET_OUT_SECONDS + YELL_SECONDS + 1);
    expect(drivers.smoke(7)).toBeUndefined();
    run(7);
    expect(out?.stage).toBe("look");
    expect(drivers.smoke(7)).toBe(out);
    expect(out).toMatchObject({ stage: "smoke", seconds: 0, shouting: 0, waving: 0 });
    Object.assign(out as object, { raise: 0.9, fold: 2 });
    run(SMOKE_SECONDS - 2 * DT);
    expect(out).toMatchObject({ stage: "smoke", raise: 0.9, fold: 2, pace: 0 });
    run(3 * DT);
    expect(out).toMatchObject({ stage: "back", raise: 0, fold: 0 });
    run(8);
    expect(drivers.ready(7)).toBe(true);
    expect(drivers.smoke(8)).toBeUndefined();
  });

  it("stands beside a broken car after the cigarette, and stops smoking when the car is moved", () => {
    const smoking = (more: Partial<DriverCar> = {}) => {
      const now = scene(hit({}, more), nowhere, playerAt(5));
      const out = now.run(GET_OUT_SECONDS + YELL_SECONDS + 8);
      expect(now.drivers.smoke(7)).toBe(out);
      return { ...now, out };
    };
    const broken = smoking({ drives: false });
    broken.run(SMOKE_END - 2 * DT);
    expect(broken.out?.stage).toBe("smoke");
    broken.run(3 * DT);
    expect(broken.out?.stage).toBe("look");
    broken.run(30);
    expect(broken.out?.stage).toBe("look");
    const moved = smoking();
    moved.set({ still: false });
    moved.run(DT);
    expect(moved.out?.stage).toBe("out");
    // Somebody drives at them: the scene is over for good.
    const chased = smoking();
    const { x = 0, z = 0 } = chased.out ?? {};
    chased.run(0.2, () => [{ ...box, x, z: z - 9, speed: 8 }]);
    expect(chased.out).toMatchObject({ stage: "out", fleeing: true });
  });

  it("is busy with the player near them until they have looked, so that nobody tows the car", () => {
    const near = playerAt(5);
    const far = playerAt(YELL_RANGE + 20);
    const one = hit();
    const memory = one.crash;
    const { run, drivers } = scene(one, nowhere, near);
    const stages: string[] = [];
    let before = "";
    for (let t = 0; t < 40 && !drivers.ready(7); t += DT) {
      run(DT);
      const stage = drivers.of(7)?.stage ?? "";
      const now = `${stage} ${drivers.busy(7, () => near, memory)}`;
      if (now !== before) stages.push(now);
      before = now;
      expect(drivers.busy(7, () => far, memory)).toBe(false);
      expect(drivers.isOut(7)).toBe(!["in", "ready"].includes(stage));
    }
    expect(drivers.isOut(8)).toBe(false);
    expect(stages).toEqual([
      "in true",
      "yell true",
      "out true",
      "look true",
      "back false",
      "ready false",
    ]);
    expect(drivers.busy(8, () => near, memory)).toBe(false);
    // A broken car can go once they have looked long enough, and after the cigarette.
    const broken = scene(hit({}, { drives: false }), nowhere, near);
    broken.run(GET_OUT_SECONDS + YELL_SECONDS + 8);
    expect(broken.drivers.busy(7, () => near, memory)).toBe(true);
    broken.drivers.smoke(7);
    broken.run(SMOKE_SECONDS - 2 * DT);
    expect(broken.drivers.busy(7, () => near, memory)).toBe(true);
    broken.run(3 * DT);
    expect(broken.drivers.busy(7, () => near, memory)).toBe(false);
    broken.run(SMOKE_END);
    expect(broken.drivers.busy(7, () => near, memory)).toBe(false);
    // Another car hit this one: nobody waits for its driver.
    const chain = scene(car, nowhere, near);
    chain.run(GET_OUT_SECONDS + 1);
    expect(chain.drivers.busy(7, () => near, undefined)).toBe(false);
    // Nobody can get out: the car does not wait for ever.
    const shut = scene(hit({}, { drives: false }), () => true, near);
    shut.run(LOOK_SECONDS - DT);
    expect(shut.drivers.busy(7, () => near, memory)).toBe(true);
    shut.run(2 * DT);
    expect(shut.drivers.busy(7, () => near, memory)).toBe(false);
  });
});
