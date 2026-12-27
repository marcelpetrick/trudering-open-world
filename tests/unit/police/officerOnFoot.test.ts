// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-095: an officer on foot walks a way, steps aside when a vehicle comes, and is never inside one.
import { describe, expect, it } from "vitest";
import { circleOutOfBox } from "../../../src/cars/collision";
import { OFFICER_RADIUS } from "../../../src/police/arrest";
import { arrestRoom } from "../../../src/police/arrestPlace";
import { apart, type Spot } from "../../../src/police/footpath";
import { createOnFoot, ON_FOOT, type OnFootView } from "../../../src/police/onFoot";
import type { Solid } from "../../../src/police/space";

const FACE = { x: 0, z: 100 };
const vehicle = (x: number, z: number, changes: Partial<Solid> = {}): Solid => ({
  ...{ x, z, heading: 0, speed: 0, halfLength: 2, halfWidth: 0.9 },
  ...changes,
});
/** The vehicle after one step. */
const drive = (box: Solid): Solid => ({
  ...box,
  x: box.x + (Math.sin(box.heading) * box.speed) / 60,
  z: box.z + (Math.cos(box.heading) * box.speed) / 60,
});
const isIn = ({ x, z }: Spot, box: Solid) =>
  circleOutOfBox(x, z, OFFICER_RADIUS - 1e-6, box) !== undefined;

/** An officer at `start` among vehicles that drive; `standable` knows the walls. */
function officerAt(
  start: Spot,
  first: readonly Solid[] = [],
  standable: (x: number, z: number, radius: number) => boolean = () => true,
) {
  let vehicles = first;
  const room = arrestRoom(standable, () => vehicles);
  const officer = createOnFoot(
    { free: room.free, heightAt: () => 2 },
    { x: start.x, z: start.z, heading: 0 },
  );
  const spots: Spot[] = [];
  const play = (count: number, changes: Partial<OnFootView> = {}) => {
    for (let i = 0; i < count; i++) {
      vehicles = vehicles.map(drive);
      room.refresh();
      officer.step({ speed: 3, face: FACE, vehicles, ...changes });
      spots.push(officer.spot);
      expect(vehicles.filter((box) => isIn(officer.spot, box))).toEqual([]);
    }
  };
  const halt = () => (vehicles = []);
  return { officer, play, spots, halt };
}

describe("an officer on a way (REQ-095)", () => {
  it("goes along it at the given speed, round its corners, and stops at its end", () => {
    const { officer, play } = officerAt({ x: 0, z: 0 });
    expect([officer.leads, officer.there]).toEqual([false, false]);
    officer.lead([
      { x: 0, z: 0 },
      { x: 3, z: 0 },
      { x: 3, z: 3 },
    ]);
    play(20);
    expect(officer.spot.x).toBeCloseTo(1, 9);
    play(60);
    expect(officer.spot.x).toBe(3);
    expect(officer.spot.z).toBeCloseTo(1, 9);
    // 0.2 m before the end is not there yet, 0.1 m is.
    play(36);
    expect(officer.there).toBe(false);
    play(2);
    expect(officer.there).toBe(true);
    play(60);
    expect(officer.spot).toEqual({ x: 3, z: 3 });
    expect([officer.leads, officer.there]).toEqual([true, true]);
  });

  it("looks along the way, and at the given place while they stand", () => {
    const { officer, play } = officerAt({ x: 0, z: 0 });
    officer.lead([
      { x: 0, z: 0 },
      { x: 3, z: 0 },
    ]);
    play(50);
    expect(officer.draw(1).heading).toBeCloseTo(Math.PI / 2, 1);
    play(90, { face: { x: 3, z: 9 } });
    expect(officer.draw(1).heading).toBeCloseTo(0, 1);
  });

  it("is drawn between two steps, on the ground", () => {
    const { officer, play } = officerAt({ x: 0, z: 0 });
    officer.lead([
      { x: 0, z: 0 },
      { x: 3, z: 0 },
    ]);
    play(2);
    expect(officer.draw(0).x).toBeCloseTo(0.05, 9);
    expect(officer.draw(0.5).x).toBeCloseTo(0.075, 9);
    expect(officer.draw(1).x).toBeCloseTo(0.1, 9);
    expect(officer.draw(1).figureY).toBe(2);
  });

  it("waits half a second before something in the way and then gives the way up", () => {
    const box = vehicle(3.02, 0);
    const { officer, play, halt } = officerAt({ x: 0, z: 0 }, [box]);
    const way = [
      { x: 0, z: 0 },
      { x: 6, z: 0 },
    ];
    officer.lead(way);
    play(36);
    const { x } = officer.spot;
    expect(x).toBeCloseTo(1.8, 9);
    play(29);
    expect([officer.spot.x, officer.leads]).toEqual([x, true]);
    play(1);
    expect(officer.leads).toBe(false);
    // Whoever goes away in time holds nobody up, and the wait starts again.
    officer.lead([officer.spot, { x: 6, z: 0 }]);
    play(29);
    halt();
    play(200);
    expect(officer.spot).toEqual({ x: 6, z: 0 });
  });

  it("does not get closer to a place than they may", () => {
    const { officer, play } = officerAt({ x: 0, z: 0 });
    officer.lead([
      { x: 0, z: 0 },
      { x: 9, z: 0 },
    ]);
    const keepOut = { x: 9, z: 0, radius: 4.8 };
    play(300, { keepOut });
    expect(apart(officer.spot, keepOut)).toBeGreaterThanOrEqual(4.8);
    expect(apart(officer.spot, keepOut)).toBeLessThan(4.86);
    expect(officer.leads).toBe(true);
    play(200);
    expect(officer.there).toBe(true);
  });

  it("stays where they are when the way has no length", () => {
    const { officer, play } = officerAt({ x: 1, z: 2 });
    officer.lead([
      { x: 1, z: 2 },
      { x: 1, z: 2 },
    ]);
    play(2);
    expect(officer.spot).toEqual({ x: 1, z: 2 });
    expect(officer.there).toBe(true);
    officer.lead(undefined);
    expect(officer.there).toBe(false);
  });
});

describe("an officer and the vehicles (REQ-095)", () => {
  const reach = 0.9 + OFFICER_RADIUS + ON_FOOT.room;

  it("steps to their own side of a vehicle that comes, in time, and no farther than they must", () => {
    for (const x of [0.3, -0.3]) {
      const { officer, play, spots } = officerAt({ x, z: 0 }, [vehicle(0, -30, { speed: 14 })]);
      play(240);
      expect(officer.spot.x).toBeCloseTo(Math.sign(x) * (reach + 0.01), 6);
      expect(officer.spot.z).toBeCloseTo(0, 9);
      // At 5 m/s at most.
      const pace = spots.map((spot, i) => apart(spot, spots[i - 1] ?? { x, z: 0 }) * 60);
      expect(Math.max(...pace)).toBeCloseTo(ON_FOOT.dodge, 6);
    }
  });

  it("does the same before a vehicle that backs up, at any heading", () => {
    for (const heading of [0, 0.7, 2, -1.2]) {
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      // It backs up from 15 m ahead of them, and they stand 0.2 m to the left of its middle.
      const box = vehicle(15 * sin - 0.2 * cos, 15 * cos + 0.2 * sin, { heading, speed: -6 });
      const { officer, play } = officerAt({ x: 0, z: 0 }, [box]);
      play(300);
      const { x, z } = officer.spot;
      const side = x * cos - z * sin + 0.2;
      expect(side).toBeGreaterThan(reach - 1e-6);
      expect(side).toBeLessThan(reach + 0.01 + 1e-6);
    }
  });

  it("steps to the other side when a wall is on their own side", () => {
    const box = vehicle(0, -30, { speed: 14 });
    const { officer, play } = officerAt({ x: 0.3, z: 0 }, [box], (x, _z, radius) => x + radius < 1);
    play(240);
    expect(officer.spot.x).toBeCloseTo(-(reach + 0.01), 6);
  });

  it("is pushed ahead and not run over when both sides are walls, and forgets the way", () => {
    const box = vehicle(0, -10, { speed: 5 });
    const walls = (x: number, _z: number, radius: number) => Math.abs(x) + radius < 1.1;
    const { officer, play } = officerAt({ x: 0, z: 0 }, [box], walls);
    officer.lead([
      { x: 0, z: 0 },
      { x: 0, z: 1 },
    ]);
    play(180);
    expect(officer.leads).toBe(false);
    expect(officer.spot.x).toBe(0);
    // The front of the vehicle got to 7 m.
    expect(officer.spot.z).toBeGreaterThan(7);
  });

  it("minds a vehicle at half a metre per second and not a slower one", () => {
    const place = { x: 0, z: 2.9 };
    const slow = officerAt(place, [vehicle(0, 0, { speed: 0.49 })]);
    slow.play(1);
    expect(slow.officer.spot).toEqual(place);
    const moving = officerAt(place, [vehicle(0, 0, { speed: 0.5 })]);
    moving.play(1);
    expect(moving.officer.spot.x).toBeCloseTo(ON_FOOT.dodge / 60, 9);
  });

  it("lets a vehicle pass before they cross its way, and keeps the way", () => {
    const { officer, play } = officerAt({ x: -4, z: 0 }, [vehicle(0, -20, { speed: 10 })]);
    officer.lead([
      { x: -4, z: 0 },
      { x: 4, z: 0 },
    ]);
    play(120);
    expect(officer.leads).toBe(true);
    expect(officer.spot.x).toBeLessThan(-reach);
    play(300);
    expect(officer.spot).toEqual({ x: 4, z: 0 });
  });

  it("gets out of two vehicles that stand side by side", () => {
    const boxes = [vehicle(0, 0), vehicle(1.9, 0)];
    const { officer, play } = officerAt({ x: 0.7, z: 0 }, boxes);
    play(1);
    expect(boxes.filter((box) => isIn(officer.spot, box))).toEqual([]);
  });

  it("gets out of a vehicle into a wall only when there is no other place", () => {
    const wall = (x: number, _z: number, radius: number) => x + radius < 1;
    const open = officerAt({ x: 0.7, z: 0 }, [vehicle(0, 0)], wall);
    open.play(1);
    expect(open.officer.spot.x).toBeCloseTo(-1.21, 9);
    const shut = officerAt({ x: 0.7, z: 0 }, [vehicle(0, 0)], () => false);
    shut.play(1);
    expect(shut.officer.spot.x).toBeCloseTo(1.21, 9);
  });
});
