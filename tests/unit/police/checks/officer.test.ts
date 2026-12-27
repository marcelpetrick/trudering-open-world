// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-094: the officer of a speed check steps aside, goes back, and does not stay on the lane.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid } from "../../../../src/car/collision";
import { circleOutOfBox } from "../../../../src/cars/collision";
import { createFigurePose } from "../../../../src/character/pose";
import { OFFICER_RADIUS } from "../../../../src/police/arrest";
import { arrestRoom } from "../../../../src/police/arrestPlace";
import { createCheckOfficer, OFFICER, radioPose } from "../../../../src/police/checks/officer";
import { siteAt, type CheckSite } from "../../../../src/police/checks/sites";
import { apart, type Spot } from "../../../../src/police/footpath";
import type { Solid } from "../../../../src/police/space";
import { graphOf, lane } from "../../npc/fixtures";
import { car } from "../street";

const points = [
  [0, 0],
  [0, 200],
] as const;
/** One lane to +z: the officer stands at x = -3.1, z = 101.4. */
const graph = graphOf([lane(points, 50, [], { to: 0 })]);
const grid = createCarCollisionGrid([]);
const site = siteAt(
  { graph, grid: () => grid, contains: () => true, busStops: [], parked: [] },
  0,
  100,
) as CheckSite;
const POST = site.officer;
const drive = (box: Solid): Solid => ({
  ...box,
  x: box.x + (Math.sin(box.heading) * box.speed) / 60,
  z: box.z + (Math.cos(box.heading) * box.speed) / 60,
});

function post(standable: (x: number, z: number) => boolean = () => true) {
  let vehicles: readonly Solid[] = [];
  const room = arrestRoom(standable, () => vehicles);
  let asked = 0;
  const free: typeof room.free = (x, z, margin) => {
    asked += 1;
    return room.free(x, z, margin);
  };
  const officer = createCheckOfficer({ graph, free, heightAt: () => 2 }, site);
  const spots: Spot[] = [];
  const play = (count: number, radio = false) => {
    asked = 0;
    for (let i = 0; i < count; i++) {
      vehicles = vehicles.map(drive);
      room.refresh();
      officer.step(vehicles, radio);
      spots.push(officer.spot);
      const { x, z } = officer.spot;
      expect(vehicles.filter((box) => circleOutOfBox(x, z, OFFICER_RADIUS - 1e-6, box))).toEqual(
        [],
      );
    }
  };
  return {
    ...{ officer, play, spots },
    put: (...next: Solid[]) => (vehicles = next),
    asked: () => asked,
  };
}

describe("the officer of a speed check (REQ-094)", () => {
  it("stands at the post and looks at the traffic that comes", () => {
    const { officer, play, spots } = post();
    play(120);
    expect(spots.every((spot) => apart(spot, POST) === 0)).toBe(true);
    const { x, y, z, heading, shown, line } = officer.draw(1);
    expect({ x, y, z, shown, line }).toEqual({ ...POST, y: 2, shown: true, line: undefined });
    expect(Math.cos(heading)).toBeCloseTo(-1, 6);
  });

  it("lets the traffic on the lane pass", () => {
    const { play, put, spots } = post();
    put(car(0, 60, { speed: 14 }), car(3, 140, { speed: 14, heading: Math.PI }));
    play(300);
    expect(spots.every((spot) => apart(spot, POST) === 0)).toBe(true);
  });

  it("steps aside from a vehicle that comes, away from the lane, and goes back", () => {
    const { officer, play, put, spots } = post();
    put(car(-2.6, 80, { speed: 14 }));
    play(120);
    const least = Math.min(...spots.map(({ x }) => x));
    expect(least).toBeLessThan(-4);
    expect(Math.max(...spots.map(({ x }) => x))).toBeLessThanOrEqual(POST.x + 1e-9);
    put();
    play(120);
    expect(apart(officer.spot, POST)).toBeLessThanOrEqual(0.15);
    // They walk back, they do not run.
    const last = spots.slice(-120);
    const fastest = Math.max(...last.map((spot, i) => apart(spot, last[i - 1] ?? spot) * 60));
    expect(fastest).toBeCloseTo(OFFICER.back, 6);
  });

  it("does not step onto the lane, even when the other side is blocked", () => {
    // A wall right behind them, and a vehicle between it and the lane.
    const { play, put, spots } = post((x) => x > -3.5);
    put(car(-3.7, 80, { speed: 14 }));
    play(60);
    expect(Math.max(...spots.slice(0, 30).map(({ x }) => x))).toBeLessThanOrEqual(-OFFICER.offLane);
  });

  it("goes back from the lane when a vehicle has pushed them there", () => {
    let blocked = true;
    const { officer, play, put } = post(() => !blocked);
    // No side has room, so each vehicle pushes them out the shortest way, which leads to the lane.
    for (const x of [-3.9, -3, -2.1]) {
      put(car(x, 101.4));
      play(1);
    }
    expect(officer.spot.x).toBeGreaterThan(-1);
    put();
    blocked = false;
    play(240);
    expect(apart(officer.spot, POST)).toBeLessThanOrEqual(0.15);
  });

  it("looks for a way back twice a second only", () => {
    const { play, put, asked } = post();
    put(car(-3.9, 101.4));
    play(1);
    // The post is taken, so there is no way back.
    play(29);
    const few = asked();
    play(300);
    expect(asked()).toBeLessThan(12 * (few + 40));
    expect(asked()).toBeGreaterThan(0);
  });

  it("raises the radio in 0.3 s and lowers it again", () => {
    const { officer, play } = post();
    const elbow = (t = 1) => officer.draw(t).pose.arms[0].elbow;
    const down = elbow();
    play(9, true);
    const half = elbow();
    expect(half).toBeGreaterThan(down + 0.5);
    play(9, true);
    const up = elbow();
    expect(up).toBeGreaterThan(half + 0.5);
    play(60, true);
    expect(elbow()).toBeCloseTo(up, 1);
    play(18);
    expect(elbow()).toBeCloseTo(down, 1);
  });
});

describe("the pose with the radio (REQ-094)", () => {
  it("lifts the left hand to the shoulder; the right arm with the baton hangs", () => {
    const stand = createFigurePose();
    stand.arms[1].pitch = 0.1;
    stand.pelvis.y = 0.92;
    const out = createFigurePose();
    expect(radioPose(stand, 0, out)).toEqual(stand);
    expect(radioPose(stand, 1, out)).toBe(out);
    expect(out.arms[0].elbow).toBeGreaterThan(2);
    expect(out.arms[1]).toEqual(stand.arms[1]);
    expect(out.pelvis).toEqual(stand.pelvis);
    // The pose of the walk stays as it was.
    expect(stand.arms[0].elbow).toBe(0);
  });
});
