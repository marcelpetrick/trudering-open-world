// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: where a bus must stand to serve a stop, and when it has left it.
import { describe, expect, it } from "vitest";
import { bus } from "../../../src/car/busSpec";
import {
  berthAt,
  besidePose,
  doorSpot,
  outside,
  split,
  zoneAt,
  ZONE,
} from "../../../src/riders/stops";
import { graphOf } from "../npc/fixtures";
import { busAt, site, stopsOf } from "./street";

it("a place beside a pose is found again from its two parts (REQ-090)", () => {
  // Heading 0 looks to +z, so the right side is -x.
  expect(besidePose({ x: 0, z: 0, heading: 0 }, 3, 1)).toEqual({ x: -1, z: 3 });
  for (const heading of [0, 1, -2.5]) {
    const { x, z } = besidePose({ x: 5, z: -7, heading }, 3, 1.5);
    const { ahead, right } = split(x - 5, z + 7, heading);
    expect(ahead).toBeCloseTo(3, 9);
    expect(right).toBeCloseTo(1.5, 9);
  }
});

describe("the doors of the bus (REQ-090)", () => {
  it("are on its right side, the front one where the driver gets out", () => {
    // Heading 0 looks to +z, so the right side is -x.
    const front = doorSpot({ x: 10, z: 20, heading: 0 }, 0, 0.45);
    expect(front.x).toBeCloseTo(10 - 1.25 - 0.45, 9);
    expect(front.z).toBeCloseTo(20 + bus.exit.along, 9);
    const middle = doorSpot({ x: 10, z: 20, heading: 0 }, 1, 0);
    expect(middle.x).toBeCloseTo(8.75, 9);
    expect(middle.z).toBeCloseTo(19.7, 9);
    // Heading 90 degrees looks to +x, so the right side is +z.
    const turned = doorSpot({ x: 0, z: 0, heading: Math.PI / 2 }, 0, 0);
    expect(turned.x).toBeCloseTo(4.35, 9);
    expect(turned.z).toBeCloseTo(1.25, 9);
  });
});

describe("the zone of a stop (REQ-090)", () => {
  const stops = stopsOf([site(100)]);

  it("serves the bus with its front door at the stop, but not one that looks the other way", () => {
    expect(zoneAt(stops, busAt(100))).toBe(0);
    expect(zoneAt(stops, { x: 0, z: 100 + bus.exit.along, heading: Math.PI })).toBeUndefined();
  });

  it("reaches 6 m along the road to both sides of the stop", () => {
    for (const [z, stop] of [
      [94.01, 0],
      [93.99, undefined],
      [105.99, 0],
      [106.01, undefined],
    ] as const)
      expect(zoneAt(stops, busAt(z)), String(z)).toBe(stop);
  });

  it("reaches 1.5 m farther than the lane, and at least 3.5 m, from the side of the bus", () => {
    // From the middle of the lane the side of the bus is 2.75 m from the stop.
    expect(zoneAt(stops, busAt(100, { x: 1.49 }))).toBe(0);
    expect(zoneAt(stops, busAt(100, { x: 1.51 }))).toBeUndefined();
    const near = stopsOf([site(100, -2)]);
    expect(zoneAt(near, busAt(100, { x: 2.74 }))).toBe(0);
    expect(zoneAt(near, busAt(100, { x: 2.76 }))).toBeUndefined();
  });

  it("allows the bus to stand 1.5 m over the stop, not more", () => {
    expect(zoneAt(stops, busAt(100, { x: -4.24 }))).toBe(0);
    expect(zoneAt(stops, busAt(100, { x: -4.26 }))).toBeUndefined();
  });

  it("asks for a bus along the road: about 45 degrees off are too much", () => {
    const turned = (heading: number) => {
      const door = doorSpot({ x: 0, z: 0, heading }, 0, 0);
      return { x: -2 - door.x, z: 100 - door.z, heading };
    };
    expect(zoneAt(stops, turned(0.79))).toBe(0);
    expect(zoneAt(stops, turned(-0.79))).toBe(0);
    expect(zoneAt(stops, turned(0.8))).toBeUndefined();
    expect(zoneAt(stops, turned(-0.8))).toBeUndefined();
  });

  it("chooses the nearer of two stops in reach", () => {
    const pair = stopsOf([site(100), site(108)]);
    expect(zoneAt(pair, busAt(103.9))).toBe(0);
    expect(zoneAt(pair, busAt(104.1))).toBe(1);
  });

  it("holds without a lane too, 4 m to the side along the kerb", () => {
    const alone = stopsOf([site(100)], graphOf([]));
    expect(alone[0]?.berth).toBeUndefined();
    expect(zoneAt(alone, busAt(100, { x: 1.24 }))).toBe(0);
    expect(zoneAt(alone, busAt(100, { x: 1.26 }))).toBeUndefined();
    expect(zoneAt(alone, { x: 0, z: 100 + bus.exit.along, heading: Math.PI })).toBeUndefined();
  });
});

describe("the lane of a stop (REQ-090)", () => {
  it("is the one whose right side looks at the stop, at most 14 m away", () => {
    const [stop] = stopsOf([site(100)]);
    expect(stop?.berth).toMatchObject({ lane: 0, s: 100, gap: 4 });
    // Left of the lane, on the wrong side for its heading, or too far away.
    expect(stopsOf([site(100, 4)])[0]?.berth).toBeUndefined();
    expect(stopsOf([site(100, -4, 0)])[0]?.berth).toBeUndefined();
    expect(stopsOf([site(100, -13.9)])[0]?.berth?.lane).toBe(0);
    expect(stopsOf([site(100, -14.1)])[0]?.berth).toBeUndefined();
  });

  it("puts the bus on its middle with the front door at the stop", () => {
    const [stop] = stopsOf([site(100)]);
    const pose = stop?.berth && berthAt(stop.berth);
    expect(pose?.x).toBeCloseTo(0, 9);
    expect(pose?.z).toBeCloseTo(100 - bus.exit.along, 9);
    expect(pose?.heading).toBe(0);
  });
});

describe("leaving a stop (REQ-090)", () => {
  it("is how far the front door is outside the zone, along the road and aside", () => {
    const [stop] = stopsOf([site(100)]);
    if (!stop) throw new Error("no stop");
    expect(outside(stop, busAt(100))).toBe(0);
    expect(outside(stop, busAt(106 + ZONE.left))).toBeCloseTo(2, 9);
    expect(outside(stop, busAt(92))).toBeCloseTo(2, 9);
    expect(outside(stop, busAt(100, { x: 3.5 }))).toBeCloseTo(2, 9);
    expect(outside(stop, busAt(100, { x: -5.75 }))).toBeCloseTo(1.5, 9);
    expect(outside(stop, busAt(109, { x: 5.5 }))).toBeCloseTo(5, 9);
  });
});
