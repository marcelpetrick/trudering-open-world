// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: how the guests of the bus walk, queue, turn and get out of the way.
import { describe, expect, it } from "vitest";
import type { Box, Velocity } from "../../../src/cars/collision";
import { STEP } from "../../../src/game/walker";
import {
  dodge,
  isHeld,
  MOVE,
  newFigure,
  raiseTo,
  sweepOf,
  towards,
  turnTo,
  walkOn,
  wayLeft,
} from "../../../src/riders/guests";

const at = (x: number, z: number, id = 1, heading = 0) => newFigure(id, 5, { x, z, heading });
const car = (change: Partial<Box & Velocity> = {}): Box & Velocity => ({
  ...{ x: 0, z: 0, heading: 0, halfLength: 2, halfWidth: 1, speed: 0 },
  ...change,
});

describe("a guest on foot (REQ-090)", () => {
  it("walks round the corners of the way at 1.5 m/s, and then stands", () => {
    const guest = at(0, 0);
    guest.way = [
      { x: 0, z: 1.5 },
      { x: 3, z: 1.5 },
    ];
    expect(wayLeft(guest)).toBeCloseTo(4.5, 9);
    for (let i = 0; i < 60; i++) expect(walkOn(guest)).toBe(true);
    expect([guest.x, guest.z]).toEqual([expect.closeTo(0, 9), expect.closeTo(1.5, 9)]);
    expect(guest.pace).toBeCloseTo(1.5, 6);
    expect(guest.phase).toBeCloseTo((2 * Math.PI * 1.5) / MOVE.stride, 6);
    for (let i = 0; i < 121; i++) walkOn(guest);
    expect([guest.x, guest.z]).toEqual([3, 1.5]);
    expect(guest.heading).toBeCloseTo(Math.PI / 2, 9);
    expect(walkOn(guest)).toBe(false);
    expect([guest.pace, wayLeft(guest)]).toEqual([0, 0]);
  });

  it("stands while the next place is forbidden, and is still on the way", () => {
    const guest = at(0, 0);
    guest.way = [{ x: 0, z: 0.1 }];
    expect(walkOn(guest, ({ z }) => z < 0)).toBe(true);
    expect([guest.z, guest.pace, guest.way.length]).toEqual([0, 0, 1]);
  });

  it("passes a corner on which they stand already", () => {
    const guest = at(2, 2, 1, 0.5);
    guest.way = [{ x: 2, z: 2 }];
    expect(walkOn(guest)).toBe(true);
    expect([guest.way, guest.heading, guest.pace]).toEqual([[], 0.5, 0]);
  });

  it("turns the short way round, and raises the arm in small steps", () => {
    const guest = at(0, 0, 1, 3);
    turnTo(guest, -3);
    expect(guest.heading).toBeCloseTo(3 + MOVE.turn * STEP, 9);
    for (let i = 0; i < 10; i++) turnTo(guest, -3);
    expect(Math.cos(guest.heading + 3)).toBeCloseTo(1, 9);
    raiseTo(guest, 2);
    expect(guest.arm).toBeCloseTo(MOVE.arm * STEP, 9);
    raiseTo(guest, 0);
    expect(guest.arm).toBe(0);
    expect(towards({ x: 0, z: 0 }, { x: 1, z: 0 })).toBeCloseTo(Math.PI / 2, 9);
  });
});

describe("the row at a door (REQ-090)", () => {
  it("whoever has less way left goes first, and with the same way the lower number", () => {
    const [first, second, far] = [at(0, 0.5, 1), at(0, 0, 2), at(0, -3, 3)];
    for (const one of [first, second, far]) one.way = [{ x: 0, z: 2 }];
    const row = [second, far, first];
    expect(row.map((one) => isHeld(one, row))).toEqual([true, false, false]);
    second.z = first.z - MOVE.behind;
    expect(isHeld(second, row)).toBe(false);
    const twin = at(0, 0.5, 9);
    twin.way = first.way;
    expect([isHeld(first, [twin, first]), isHeld(twin, [twin, first])]).toEqual([false, true]);
  });
});

describe("what comes at them (REQ-090)", () => {
  it("covers what the body passes in the next second, whichever way it moves", () => {
    expect(sweepOf(car())).toEqual({ x: 0, z: 0, heading: 0, halfLength: 2, halfWidth: 1 });
    expect(sweepOf(car({ speed: 10 }))).toMatchObject({ z: 5, halfLength: 7, halfWidth: 1 });
    expect(sweepOf(car({ speed: -10 }))).toMatchObject({ z: -5, halfLength: 7 });
    // A thrown car slides sideways.
    const thrown = sweepOf(car({ vx: 4, vz: 0 }));
    expect(thrown).toMatchObject({ x: 2, z: 0, halfLength: 2, halfWidth: 3 });
    const turned = sweepOf(car({ heading: Math.PI / 2, speed: 10 }));
    expect(turned.x).toBeCloseTo(5, 9);
    expect(turned.halfLength).toBeCloseTo(7, 9);
    expect(turned.halfWidth).toBeCloseTo(1, 9);
  });

  it("makes them step aside before it is there, and nothing touches them", () => {
    const guest = at(0.6, 8);
    const bus = car({ speed: 10, z: -2 });
    let steps = 0;
    for (; dodge(guest, [sweepOf(bus)], [bus]); steps++) {
      expect(guest.pace).toBeLessThanOrEqual(MOVE.dodge + 1e-9);
      expect(steps).toBeLessThan(60);
    }
    expect(steps).toBeGreaterThan(5);
    expect(guest.x).toBeCloseTo(1 + MOVE.room, 6);
    expect(dodge(guest, [], [])).toBe(false);
  });

  it("puts them out of a body at once, also when it came from nowhere", () => {
    const guest = at(0.9, 0);
    expect(dodge(guest, [], [car()])).toBe(true);
    expect(guest.x).toBeCloseTo(1 + MOVE.body, 9);
    expect(dodge(guest, [], [car()])).toBe(false);
  });

  it("lets nothing push them where they may not go: they slip out at an end of the body (CR-09)", () => {
    const wall = 1.2;
    const may = ({ x }: { readonly x: number }) => x < wall;
    const guest = at(0.9, 1.5);
    expect(dodge(guest, [], [car()], may)).toBe(true);
    // The front of the car is 0.8 m away, and they go there as fast as they step back.
    expect([guest.x, guest.z]).toEqual([
      expect.closeTo(0.9, 9),
      expect.closeTo(1.5 + MOVE.dodge * STEP, 9),
    ]);
    for (let i = 0; i < 60; i++) dodge(guest, [], [car()], may);
    expect(guest.z).toBeCloseTo(2 + MOVE.body, 9);
    // Shut in on all sides they stay where they are.
    const shut = at(0.9, 0);
    expect(dodge(shut, [], [car()], () => false)).toBe(true);
    expect([shut.x, shut.z, shut.pace]).toEqual([0.9, 0, 0]);
  });

  it("lets them stand and walk just beside a body, whichever way it is turned", () => {
    for (let i = 0; i < 100; i++) {
      const body = car({ x: 730 + i / 7, z: -228, heading: i });
      const guest = at(body.x + 1.1 * Math.cos(i), body.z - 1.1 * Math.sin(i));
      expect(dodge(guest, [], [body])).toBe(true);
      expect(dodge(guest, [], [body])).toBe(false);
    }
  });
});
