// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026 (A-59): many people where people are, fewer in side streets, some in small groups.
import { describe, expect, it } from "vitest";
import {
  GROUP_CHANCE,
  PEOPLE_PER_SHARE,
  PEDESTRIAN_TARGET,
  createPlaceShare,
  crowdSize,
  crowdSlots,
  edgeShares,
  groupPlaces,
  groupSize,
  pickCrowdSlot,
  type BusyPlace,
  busyPlaces,
  crowdRing,
  trafficRing,
} from "../../../src/npc/crowd";
import { LEVELS } from "../../../src/npc/levels";
import { CAR_RING, MOST_CARS, PEDESTRIAN_RING } from "../../../src/npc/spawn";
import { graphOf, lane } from "./fixtures";

/** A main street (50 km/h) along z = 0 and a side street (30 km/h) along z = 200. */
const streets = graphOf(
  [
    lane(
      [
        [0, 0],
        [400, 0],
      ],
      50,
      [],
      { to: 0 },
    ),
    lane(
      [
        [0, 200],
        [400, 200],
      ],
      30,
      [],
      { to: 0 },
    ),
  ],
  { xz: [0, 100, 200, 100, 0, 1950, 200, 1950, 0, 1950, 0, 1990], e: [0, 1, 0, 2, 3, 0, 4, 5, 1] },
);

it("allows more people on high quality than on low, and at least 60 on low", () => {
  expect(PEDESTRIAN_TARGET.low).toBeGreaterThanOrEqual(60);
  expect(PEDESTRIAN_TARGET.high).toBeGreaterThan(PEDESTRIAN_TARGET.low);
});

describe("how busy a place is", () => {
  it("is 1 in a side street and more on a main street, both sides of 25 m", () => {
    const share = createPlaceShare(streets, []);
    expect(share(200, 200)).toBe(1);
    expect(share(200, 24.9)).toBe(3);
    expect(share(200, 25.1)).toBe(1);
    expect(share(200, -24.9)).toBe(3);
  });

  it("counts a street from 50 km/h as a main street, a turn link never", () => {
    const at = (kmh: number, end: { to: number } | { j: number }) => {
      const only = lane(
        [
          [0, 0],
          [40, 0],
        ],
        kmh,
        [],
        end,
      );
      return createPlaceShare(graphOf([only]), [])(20, 5);
    };
    expect([at(50, { to: 0 }), at(49, { to: 0 }), at(50, { j: 0 })]).toEqual([3, 1, 1]);
  });

  it.each([
    ["shop", 40, 4],
    ["school", 70, 4],
    ["busStop", 20, 3],
  ] as const)("is higher around a %s within %i m", (kind, reach, expected) => {
    const place: BusyPlace = { x: 1000, z: 1000, kind };
    const share = createPlaceShare(streets, [place]);
    expect(share(1000 + reach - 0.1, 1000)).toBe(expected);
    expect(share(1000 + reach + 0.1, 1000)).toBe(1);
  });

  it("takes the busiest reason, not the sum", () => {
    const places: BusyPlace[] = [
      { x: 200, z: 0, kind: "busStop" },
      { x: 200, z: 0, kind: "shop" },
    ];
    expect(createPlaceShare(streets, places)(200, 5)).toBe(4);
  });
});

describe("crowd slots", () => {
  it("weigh each slot by its share and the metres of path it stands for", () => {
    const slots = crowdSlots(streets, []);
    // Three slots per 20 m path (0, 8 and 16 m; the last one stands for 4 m); no crossing.
    expect(slots.map(({ ref, at, share }) => [ref, at, share])).toEqual([
      [0, 0, 3],
      [0, 8, 3],
      [0, 16, 1.5],
      [1, 0, 1],
      [1, 8, 1],
      [1, 16, 0.5],
    ]);
  });

  it("give each path its mean share by length, and a crossing 1", () => {
    expect([...edgeShares(streets, crowdSlots(streets, []))]).toEqual([3, 1, 1]);
    // A shop at the start of the side path reaches two of its three slots (8 + 8 of 20 m).
    const shop: BusyPlace = { x: -30, z: 195, kind: "shop" };
    const shares = edgeShares(streets, crowdSlots(streets, [shop]));
    expect(shares[1]).toBeCloseTo((8 * 4 + 8 * 4 + 4) / 20, 9);
  });

  it("hold people in proportion to their shares, at most the limit", () => {
    const slots = (count: number) =>
      Array.from({ length: count }, (_, ref) => ({ x: 0, z: 0, ref, at: 0, share: 2 }));
    expect(crowdSize([], 100, 100)).toBe(0);
    expect(crowdSize(slots(1), 100, 100)).toBe(1);
    expect(crowdSize(slots(100), 100, 100)).toBe(Math.ceil(200 * PEOPLE_PER_SHARE));
    expect(crowdSize(slots(100), 7, 7)).toBe(7);
    // A larger crowd is denser in every street, not only in the busy ones (REQ-091).
    expect(crowdSize(slots(100), 200, 200)).toBe(80);
    expect(crowdSize(slots(100), 400, 400)).toBe(160);
    expect(crowdSize(slots(100), 600, 600)).toBe(240);
    // Fewer than at the start leave the streets as busy as in a small crowd.
    expect(crowdSize(slots(100), 90, 100)).toBe(80);
  });

  it.each([
    // The first number is the one of the start, as before the levels.
    { quality: "low", room: 80, people: [80, 122, 160] },
    { quality: "low", room: 116, people: [116, 177, 232] },
    { quality: "high", room: 80, people: [200, 250, 300] },
    { quality: "high", room: 116, people: [290, 363, 435] },
    { quality: "high", room: 300, people: [500, 625, 750] },
  ] as const)(
    "REQ-091 bring more people with each level on $quality quality to a street with room for $room",
    ({ quality, room, people }) => {
      // Two and a half shares are one person.
      const slots = Array.from({ length: room }, (_, ref) => ({
        x: 0,
        z: 0,
        ref,
        at: 0,
        share: 2.5,
      }));
      const most = LEVELS[quality].map((level) => level.people);
      expect(most.map((one) => crowdSize(slots, one, PEDESTRIAN_TARGET[quality]))).toEqual(people);
    },
  );

  it("are picked by share, and the nearer of two picks wins", () => {
    const slots = [
      { x: 100, z: 0, ref: 0, at: 0, share: 1 },
      { x: 50, z: 0, ref: 1, at: 0, share: 3 },
      { x: 10, z: 0, ref: 2, at: 0, share: 1 },
    ];
    const pick = (...values: number[]) =>
      pickCrowdSlot(slots, 0, 0, () => values.shift() ?? 0)?.ref;
    // Of 5 shares: the first ends at 0.2, the second at 0.8.
    expect(pick(0.19, 0.19)).toBe(0);
    expect(pick(0.21, 0.19)).toBe(1);
    expect(pick(0.19, 0.79)).toBe(1);
    expect(pick(0.79, 0.81)).toBe(2);
    expect(pickCrowdSlot([], 0, 0, () => 0)).toBeUndefined();
    // A random number just below 1 stays inside the list.
    expect(pick(1, 1)).toBe(2);
  });

  it("fill a main street three times as much as a side street", () => {
    const slots = crowdSlots(streets, []);
    let state = 1;
    const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
    let main = 0;
    // The player stands midway between both paths (z = 10 and z = 195).
    for (let i = 0; i < 600; i++) {
      if (pickCrowdSlot(slots, 10, 102.5, random)?.ref === 0) main++;
    }
    expect(main / 600).toBeCloseTo(3 / 4, 1);
  });
});

describe("small groups", () => {
  it("are one, two or three people by chance", () => {
    expect(GROUP_CHANCE).toEqual({ two: 0.22, three: 0.08 });
    expect(groupSize(() => 0.079)).toBe(3);
    expect(groupSize(() => 0.081)).toBe(2);
    expect(groupSize(() => 0.299)).toBe(2);
    expect(groupSize(() => 0.301)).toBe(1);
  });

  it("walk side by side, the third behind, at least 0.7 m apart", () => {
    expect(groupPlaces(1, 0.5)).toEqual([{ side: 0.5, back: 0 }]);
    const three = groupPlaces(3, 0.5);
    expect(three).toHaveLength(3);
    expect(groupPlaces(2, 0.5)).toEqual(three.slice(0, 2));
    three.forEach((a, i) => {
      // Never farther from the path centre than somebody alone.
      expect(Math.abs(a.side)).toBeLessThanOrEqual(0.6);
      for (const b of three.slice(i + 1)) {
        expect(Math.hypot(a.side - b.side, a.back - b.back)).toBeGreaterThanOrEqual(0.7);
      }
    });
  });
});

describe("the crowd of the real map (REQ-026, A-59)", () => {
  it("takes shops and schools at their street side and all bus stops, but no workshops", () => {
    const at = (kind: string, x: number) => ({ kind, x: 0, z: 0, visit: { x, z: 7 } });
    const shops = [
      at("bakery", 1),
      at("supermarket", 2),
      at("pharmacy", 3),
      at("car_repair", 4),
      at("school", 5),
    ];
    expect(busyPlaces(shops, [{ x: 8, z: 9 }])).toEqual([
      { x: 1, z: 7, kind: "shop" },
      { x: 2, z: 7, kind: "shop" },
      { x: 3, z: 7, kind: "shop" },
      { x: 5, z: 7, kind: "school" },
      { x: 8, z: 9, kind: "busStop" },
    ]);
  });

  it("has a limit for each quality, and another one only in a profiling run", () => {
    const limit = (quality: "low" | "high", search: string) => crowdRing(quality, search).target;
    expect(crowdRing("low", "")).toEqual({ ...PEDESTRIAN_RING, target: PEDESTRIAN_TARGET.low });
    expect(limit("high", "")).toBe(PEDESTRIAN_TARGET.high);
    expect(limit("high", "?people=30")).toBe(PEDESTRIAN_TARGET.high);
    expect(limit("high", "?profile&people=30")).toBe(30);
    expect(limit("low", "?profile&people=750")).toBe(750);
    // Nonsense and more than the measured range keep the limit of the quality.
    for (const people of ["", "0", "-5", "2.5", "many", "751"]) {
      expect(limit("low", `?profile&people=${people}`)).toBe(PEDESTRIAN_TARGET.low);
    }
  });

  it("REQ-091 has more cars on high quality, and another number only in a profiling run", () => {
    const cars = (quality: "low" | "high", search: string) => trafficRing(quality, search).target;
    expect(trafficRing("low", "")).toEqual({ ...CAR_RING, target: 16 });
    expect(cars("high", "")).toBe(40);
    expect(cars("high", "?cars=5")).toBe(40);
    expect(cars("low", "?profile&cars=60")).toBe(MOST_CARS);
    expect(cars("low", "?profile&cars=61")).toBe(16);
  });
});
