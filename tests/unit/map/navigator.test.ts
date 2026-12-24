// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063: the route follows the player, is found anew when they leave it, and never takes longer
// than its share of a frame.
import { describe, expect, it } from "vitest";
import { createNavigator, type Travel } from "../../../src/map/navigator";
import type { Building, Network, Route, Spot } from "../../../src/map/network";

/** Straight there: 1 ms per step to build, 1 ms per step to search. */
function world(
  options: {
    build?: number;
    search?: number;
    streets?: (x: number) => string;
    lost?: (x: number) => boolean;
  } = {},
) {
  let clock = 0;
  const log: string[] = [];
  const corners: Spot[] = [];
  function* building(travel: Travel): Building {
    log.push(`build ${travel}`);
    for (let k = 0; k < (options.build ?? 0); k++) {
      clock += 1;
      yield;
    }
    const network: Network = {
      search(goal) {
        log.push(`search ${travel} ${goal.x}`);
        let left = options.search ?? 0;
        return {
          run(more) {
            while (left > 0) {
              left -= 1;
              clock += 1;
              if (!more()) return false;
            }
            return true;
          },
          from(x, z): Route | undefined {
            log.push(`from ${x} ${z}`);
            if (options.lost?.(x)) return undefined;
            const way = [{ x, z }, ...corners, goal];
            const points = way.filter((point, k) => k === 0 || point !== goal || x !== goal.x);
            let metres = 0;
            points.reduce((one, other) => {
              metres += Math.hypot(other.x - one.x, other.z - one.z);
              return other;
            });
            return { metres, points };
          },
        };
      },
    };
    return network;
  }
  const navigator = createNavigator({
    building,
    nameAt: (x) => options.streets?.(x),
    now: () => clock,
  });
  return { navigator, log, corners, pass: (ms: number) => (clock += ms) };
}
const spot = (x: number, z = 0): Spot => ({ x, z });

describe("the route to the goal", () => {
  it("is nothing without a goal, and builds nothing", () => {
    const { navigator, log } = world();
    expect(navigator.update(spot(0), undefined, "car")).toBeUndefined();
    expect(log).toEqual([]);
  });

  it("builds a net once and searches once, 2 ms per frame", () => {
    const { navigator, log } = world({ build: 3, search: 3 });
    const goal = spot(100);
    const frames = [];
    for (let k = 0; k < 5; k++) frames.push(navigator.update(spot(0), goal, "car")?.metres);
    expect(frames).toEqual([undefined, undefined, undefined, 100, 100]);
    expect(log).toEqual(["build car", "search car 100", "from 0 0"]);
    navigator.update(spot(0), undefined, "car");
    for (let k = 0; k < 3; k++) navigator.update(spot(0), spot(50), "car");
    expect(log.slice(3)).toEqual(["search car 50", "from 0 0"]);
  });

  it("gets shorter as the player goes on, and drops the corners behind them", () => {
    const { navigator, corners, log } = world();
    corners.push(spot(100), spot(100, 50));
    const goal = spot(200, 50);
    expect(navigator.update(spot(0), goal, "car")).toMatchObject({
      metres: 250,
      at: spot(0),
      points: [spot(100), spot(100, 50), goal],
    });
    const one = navigator.update(spot(40, 3), goal, "car");
    expect(one).toMatchObject({ metres: 213, at: spot(40) });
    const two = navigator.update(spot(60), goal, "car");
    // The same list while no corner is passed.
    expect(two?.points).toBe(one?.points);
    expect(navigator.update(spot(100, 10), goal, "car")).toMatchObject({
      metres: 140,
      at: spot(100, 10),
      points: [spot(100, 50), goal],
    });
    expect(navigator.update(goal, goal, "car")).toMatchObject({ metres: 0, points: [goal] });
    expect(log.filter((line) => line.startsWith("from"))).toHaveLength(1);
  });

  it("is nothing where no way leads to the goal, until the player gets to a street", () => {
    const { navigator } = world({ lost: (x) => x < 0, streets: () => "Allee" });
    expect(navigator.update(spot(-5), spot(100), "car")).toBeUndefined();
    expect(navigator.update(spot(5), spot(100), "car")?.metres).toBe(95);
  });

  it("is a single point when the player stands at the goal", () => {
    const { navigator, log } = world();
    const goal = spot(5, 5);
    // The two points of the way lie on the same spot.
    expect(navigator.update(goal, goal, "foot")).toMatchObject({ metres: 0, at: goal });
    expect(navigator.update(spot(5, 8), goal, "foot")).toEqual({
      metres: 3,
      at: goal,
      points: [goal],
      next: undefined,
    });
    expect(log.filter((line) => line.startsWith("from"))).toHaveLength(1);
  });

  it("does not jump to the way back on the other side of the street", () => {
    const { navigator, corners } = world();
    corners.push(spot(60), spot(60, 4));
    const goal = spot(-200, 4);
    navigator.update(spot(0), goal, "car");
    expect(navigator.update(spot(10, 3), goal, "car")?.at).toEqual(spot(10));
  });

  it("looks for the player only on the next 150 m", () => {
    const { navigator, corners } = world();
    corners.push(spot(160), spot(160, 100));
    const goal = spot(300, 100);
    expect(navigator.update(spot(0), goal, "car")?.metres).toBe(400);
    // 29 m beside the end of the first piece, and on the second one, which starts after 160 m.
    expect(navigator.update(spot(160, 29), goal, "car")).toMatchObject({
      metres: 240 + 29,
      at: { x: 160, z: 0 },
    });
    // From there the second piece is near enough.
    expect(navigator.update(spot(160, 29), goal, "car")?.metres).toBe(211);
  });

  it("is found anew when the player is more than 30 m off, at most twice a second", () => {
    const { navigator, log, pass } = world();
    const goal = spot(500);
    const found = () => log.filter((line) => line.startsWith("from"));
    navigator.update(spot(0), goal, "car");
    pass(1000);
    navigator.update(spot(100, 30), goal, "car");
    expect(found()).toEqual(["from 0 0"]);
    navigator.update(spot(100, 31), goal, "car");
    expect(found()).toEqual(["from 0 0", "from 100 31"]);
    pass(499);
    // Until then the length grows by the way back to the route.
    const late = navigator.update(spot(100, 90), goal, "car");
    expect(late?.metres).toBeGreaterThan(Math.hypot(400, 31) + 50);
    expect(found()).toHaveLength(2);
    pass(1);
    navigator.update(spot(100, 90), goal, "car");
    expect(found()).toHaveLength(3);
  });

  it("searches again for another goal and forgets the old way at once", () => {
    const { navigator, log } = world({ search: 3 });
    for (let k = 0; k < 3; k++) navigator.update(spot(0), spot(100), "car");
    // The same place, told again.
    expect(navigator.update(spot(0), { x: 100.5, z: 0 }, "car")?.metres).toBe(100);
    expect(navigator.update(spot(0), spot(300), "car")).toBeUndefined();
    navigator.update(spot(0), spot(300), "car");
    expect(navigator.update(spot(0), spot(300), "car")?.metres).toBe(300);
    expect(log.filter((line) => line.startsWith("search"))).toEqual([
      "search car 100",
      "search car 300",
    ]);
  });

  it("keeps the old way on the map until the one on foot is found", () => {
    const { navigator, log } = world({ search: 3 });
    const goal = spot(100);
    for (let k = 0; k < 3; k++) navigator.update(spot(0), goal, "car");
    expect(navigator.update(spot(5), goal, "foot")?.metres).toBe(95);
    navigator.update(spot(6), goal, "foot");
    expect(log.at(-1)).toBe("from 6 0");
    expect(log).toContain("build foot");
  });
});

describe("the next street", () => {
  const goal = spot(400);
  const next = (streets: (x: number) => string, at = 0) => {
    const { navigator } = world({ streets });
    navigator.update(spot(0), goal, "car");
    return navigator.update(spot(at), goal, "car")?.next;
  };

  it("is the first other name on the way, with the distance to it", () => {
    const streets = (x: number) => (x < 100 ? "Bajuwarenstraße" : "Truderinger Straße");
    expect(next(streets)).toEqual({ name: "Truderinger Straße", metres: 100 });
    expect(next(streets, 60)).toEqual({ name: "Truderinger Straße", metres: 40 });
    expect(next(streets, 120)).toBeUndefined();
  });

  it("leaves out streets that are only crossed, but not a short last one", () => {
    const crossed = (x: number) => (x >= 100 && x < 120 ? "Querweg" : "Hauptstraße");
    expect(next(crossed)).toBeUndefined();
    const last = (x: number) => (x > 385 ? "Zielgasse" : "Hauptstraße");
    expect(next(last)).toEqual({ name: "Zielgasse", metres: 390 });
  });
});
