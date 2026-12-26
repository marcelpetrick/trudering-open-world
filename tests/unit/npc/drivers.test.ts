// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-068: the driver of a hit car gets out, complains, stays clear of everything and gets in again.
import { describe, expect, it } from "vitest";
import { graphemes } from "./fixtures";
import { circleOutOfBox, type Box, type Velocity } from "../../../src/cars/collision";
import {
  DRIVER_LINES,
  DRIVER_RADIUS,
  GET_OUT_SECONDS,
  LOOK_SECONDS,
  createDrivers,
  driverLine,
  wayRound,
  type DriverCar,
} from "../../../src/npc/drivers";

const DT = 1 / 60;
const box: Box = { x: 10, z: 20, heading: 0, halfLength: 2.25, halfWidth: 0.9 };
const car: DriverCar = { id: 7, box, still: true, drives: true, hitAt: 1 };
const nowhere = () => false;

/** Steps the driver of one car for a time; `others` gives what else is there at a time. */
function scene(first: DriverCar = car, inside: (x: number, z: number) => boolean = nowhere) {
  const drivers = createDrivers();
  let now = first;
  const loud: number[] = [];
  let time = 0;
  let touched = 0;
  const run = (seconds: number, others: (t: number) => (Box & Velocity)[] = () => []) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      time += DT;
      const boxes = [{ ...now.box, speed: 0 }, ...others(t)];
      for (const { id } of drivers.step(DT, [now], { boxes, inside })) loud.push(id);
      for (const { x, z } of drivers.out)
        for (const other of boxes)
          if (circleOutOfBox(x, z, DRIVER_RADIUS - 0.01, other)) touched += 1;
    }
    return drivers.out[0];
  };
  return {
    ...{ drivers, run, loud },
    set: (next: Partial<DriverCar>) => (now = { ...now, ...next }),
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
    expect(out).toMatchObject({ id: 7, stage: "out", door: 1 });
    // The left of a car that faces +z is +x.
    expect(out?.x).toBeGreaterThan(box.x + box.halfWidth + DRIVER_RADIUS);
    expect(drivers.ready(7)).toBe(false);
  });

  it("walks round the car to the kerb side where it was hit, and complains twice", () => {
    const { run, loud, touched } = scene();
    const out = run(GET_OUT_SECONDS + 8);
    expect(out).toMatchObject({ stage: "look", pace: 0, said: 1, line: driverLine(7, 1) });
    expect(out?.x).toBeCloseTo(box.x - box.halfWidth - 0.65, 1);
    expect(out?.z).toBeCloseTo(box.z + box.halfLength - 0.4, 1);
    // They look at the car, to the left of their way.
    expect(Math.sin(out?.heading ?? 0)).toBeGreaterThan(0.5);
    run(5);
    expect(loud).toEqual([7, 7]);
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
    expect(waits).toMatchObject({ stage: "look", said: 2 });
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

  it("uses the right door beside a wall, and stays in when both are blocked", () => {
    expect(scene(car, (x) => x > 11).run(2)).toMatchObject({ door: -1 });
    expect(scene(car, (x) => x > 11 || x < 9).run(5)).toBeUndefined();
    // Another car stands beside the left door.
    const beside = { ...box, x: box.x + 2, speed: 0 };
    expect(scene().run(1.3, () => [beside])).toMatchObject({ door: -1 });
  });

  it("never gets out beyond the railing of a bridge, however near it is (A-66)", () => {
    /** Where the driver is after getting out, with railings so far (m) from the sides of the car. */
    const outAt = (left?: number, right?: number, crushed = false, others: Box[] = []) => {
      const drivers = createDrivers();
      const rail = (x: number) => ({ x, z: box.z, heading: 0, halfLength: 50, halfWidth: 0 });
      const railings = [
        ...(left === undefined ? [] : [rail(box.x + box.halfWidth + left)]),
        ...(right === undefined ? [] : [rail(box.x - box.halfWidth - right)]),
      ];
      const boxes = [box, ...others].map((one) => ({ ...one, speed: 0 }));
      for (let t = 0; t < 2; t += DT)
        drivers.step(DT, [{ ...car, crushed }], { boxes, inside: nowhere, railings });
      return drivers.out[0];
    };
    expect(outAt()).toMatchObject({ door: 1 });
    // The railing cuts into the car, touches it, stands beside it, and is where the driver stands.
    for (const gap of [-0.1, 0, 0.025, 0.1, 0.29, 0.31, 0.9]) {
      expect(outAt(gap), `${gap} m on the left`).toMatchObject({ door: -1 });
      expect(outAt(undefined, gap), `${gap} m on the right`).toMatchObject({ door: 1 });
      expect(outAt(gap, gap), `${gap} m on both sides`).toBeUndefined();
    }
    expect(outAt(1.1)).toMatchObject({ door: 1 });
    // Under a tank they must get out: on the side without the railing, also when the tank is there.
    const tank = { ...box, x: box.x - 1.5 };
    expect(outAt(0.1, undefined, true, [tank])).toMatchObject({ door: -1 });
    expect(outAt(0.1, 0.1, true)).toMatchObject({ door: 1 });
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
    const { run, set, drivers, loud } = scene({ ...car, hitAt: -1 }, shut);
    const out = run(GET_OUT_SECONDS + 7);
    expect(out).toMatchObject({ stage: "look", settled: true, pace: 0 });
    expect(out?.x).toBeGreaterThan(box.x + box.halfWidth);
    // The car moves: they look for a way again.
    set({ still: false });
    expect(run(DT)).toMatchObject({ stage: "out", settled: false });
    set({ still: true });
    run(7);
    expect(loud).toHaveLength(2);
    run(LOOK_SECONDS + 6);
    expect(drivers.ready(7)).toBe(true);
  });

  it("drives on without getting out when both doors stay blocked, if the car still drives", () => {
    const between = (x: number) => Math.abs(x - box.x) > 1;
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
});
