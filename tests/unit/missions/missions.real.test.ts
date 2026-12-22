// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-050: the missions on the shipped map: real shops, street distances and a whole errand.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { RADIUS, RUN_SPEED, STEP } from "../../../src/game/walker";
import { ERRAND_IDS, errandsFrom } from "../../../src/missions/errands";
import { createGuide } from "../../../src/missions/guide";
import {
  acceptMission,
  missionTarget,
  offerMission,
  stepMission,
  type Mission,
} from "../../../src/missions/mission";
import { paintShopAt } from "../../../src/missions/paint";
import { parseShops, type Spot } from "../../../src/missions/places";
import { pointsFor, targetSeconds } from "../../../src/missions/score";
import { createStreets } from "../../../src/missions/streets";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { isStandable } from "../../../src/game/mode";
import { parseTrees } from "../../../src/game/trees";
import { repackTrees } from "../../../src/look/format2";
import { nearestOnLane, parseRoadGraph } from "../../../src/npc/graph";
import { createRng } from "../../../src/npc/rng";

// Counts the lanes that a look-up measures; the functions themselves stay the same.
vi.mock("../../../src/npc/graph", async (load) => {
  const graph = await load<typeof import("../../../src/npc/graph")>();
  return { ...graph, nearestOnLane: vi.fn(graph.nearestOnLane) };
});

const bytes = (name: string) => {
  const data = readFileSync(
    new URL(`../../../web/public/world/turnerschule/${name}`, import.meta.url),
  );
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
};
const read = (name: string): unknown => JSON.parse(new TextDecoder().decode(bytes(name)));
const manifest = read("manifest.json") as {
  spawn: { player: number[] };
  files: { shops: string; roadgraph: string };
};
const [x = NaN, , z = NaN] = manifest.spawn.player;
const home = { x, z };
const places = parseShops(read(manifest.files.shops));
const { lanes } = parseRoadGraph(read(manifest.files.roadgraph));
const streets = createStreets(lanes);

/** Metres along the streets to the start by map ID, with the map data of 2026-12-14. */
const DISTANCES = {
  bakery: {
    "node/11190413637": 996,
    "node/270507125": 2003,
    "node/457351088": 1040,
    "node/4881999481": 742,
    "node/5293609076": 419,
    "node/7650309441": 566,
    "node/7658830935": 1223,
  },
  supermarket: {
    "node/1659326795": 724,
    "node/270586993": 861,
    "node/7640345091": 1217,
    "node/9826327499": 915,
  },
  pharmacy: {
    "node/1559355042": 882,
    "node/270586935": 666,
  },
  car_repair: {
    "node/1893291870": 1129,
    "node/2445052811": 856,
    "node/2683126816": 834,
    "node/330914385": 1024,
    "node/3833349980": 411,
    "node/670707759": 1369,
    "way/41107579": 2356,
  },
  school: {
    "way/24889597": 2451,
    "way/27597492": 26,
  },
};

describe("the places of the area", () => {
  it("have these distances over the streets", () => {
    const toHome = streets.toward(home);
    const found: Record<string, Record<string, number>> = {};
    for (const { kind, id, visit } of places) {
      const metres = toHome.from(visit.x, visit.z)?.metres ?? Infinity;
      expect(metres).toBeGreaterThan(Math.hypot(visit.x - x, visit.z - z));
      (found[kind] ??= {})[id] = Math.round(metres);
    }
    expect(found).toEqual(DISTANCES);
  });

  it("have visit points where the walker of the game can stand", () => {
    const trees = parseTrees(repackTrees(bytes("trees.bin"), bytes("tree-landclass.bin")));
    const collider = createCollider(parseCollision(bytes("collision.bin")), trees);
    const blocked = places.filter(({ visit }) => !isStandable(collider, visit.x, visit.z, RADIUS));
    expect(blocked).toEqual([]);
  });

  it("have a paint shop at every car repair shop", () => {
    const shops = places.filter(({ kind }) => kind === "car_repair");
    expect(shops).toHaveLength(7);
    for (const shop of shops) {
      expect(paintShopAt({ mode: "car", ...shop.visit, speed: 0 }, places)).toBe(shop);
    }
  });
});

describe("the errands from the start", () => {
  const errands = errandsFrom(home, places, streets);

  it("are bread, groceries, medicine and the way to school", () => {
    expect(ERRAND_IDS).toEqual(["bread", "groceries", "medicine", "school"]);
    expect(errands.offered).toEqual(["bread", "groceries", "medicine", "school"]);
    expect(errands.missing).toEqual([]);
  });

  it("lead a pedestrian to both schools", () => {
    const seeds = Array.from({ length: 25 }, (_, seed) => seed);
    const schools = (start: Spot) => {
      const task = errandsFrom(start, places, streets);
      return new Set(seeds.map((seed) => task.choose("school", createRng(seed))?.place.name));
    };
    // Kreitmaier and the south of the area. The gate of the Turnerschule is too near to the start.
    expect(schools({ x: 13.7, z: -345.7 })).toEqual(new Set(["Turnerschule", "Markgrafenschule"]));
    expect(schools(home)).toEqual(new Set(["Markgrafenschule"]));
  });

  it("start at home and not at the shop: finding #2 of the review", () => {
    const errand = errands.choose("bread", createRng(7));
    if (!errand) throw new Error("No errand");
    const offered = offerMission(errand);
    const at = (spot: Spot) =>
      acceptMission(offered, { mode: "walk", x: spot.x, z: spot.z, speed: 0 }).phase;
    expect(at(errand.place.visit)).toBe("offered");
    expect(at(home)).toBe("running");
  });

  it("send the player to every place within 1500 m and no farther", { timeout: 60_000 }, () => {
    const seeds = Array.from({ length: 25 }, (_, seed) => seed);
    const chosen = (id: (typeof ERRAND_IDS)[number]) =>
      [...new Set(seeds.map((seed) => errands.choose(id, createRng(seed))?.place.id))].sort();
    const near = (kind: "bakery" | "supermarket" | "pharmacy") =>
      Object.entries(DISTANCES[kind])
        .filter(([, metres]) => metres <= 1500)
        .map(([id]) => id)
        .sort();
    expect(chosen("bread")).toEqual(near("bakery"));
    expect(chosen("groceries")).toEqual(near("supermarket"));
    expect(chosen("medicine")).toEqual(near("pharmacy"));
  });

  /** Follows the direction of the guide at a constant speed; the car stops 9 m before a target. */
  function follow(mission: Mission, mode: "walk" | "car", speed: number) {
    const guide = createGuide(streets);
    const events: string[] = [];
    const player = { x, z };
    let now = mission;
    for (let step = 0; step < 60 * 1200 && now.phase === "running"; step++) {
      const target = missionTarget(now);
      const view = guide.step(player, target);
      const near = target && Math.hypot(target.x - player.x, target.z - player.z) < 9;
      const pace = mode === "car" && near ? 0 : speed;
      if (view) {
        player.x += Math.sin(view.heading) * pace * STEP;
        player.z += Math.cos(view.heading) * pace * STEP;
      }
      const { mission: next, event } = stepMission(now, { mode, ...player, speed: pace });
      if (event) events.push(event);
      now = next;
    }
    return { mission: now, events };
  }

  // Mutation runs are many times slower, so these tests get more time than the usual 5 s.
  it.each([
    ["bread", "on foot", "walk", RUN_SPEED],
    ["school", "on foot", "walk", RUN_SPEED],
    ["bread", "by car at 50 km/h", "car", 50 / 3.6],
    ["groceries", "by car at 50 km/h", "car", 50 / 3.6],
    ["medicine", "by car at 50 km/h", "car", 50 / 3.6],
    ["school", "by car at 50 km/h", "car", 50 / 3.6],
  ] as const)(
    "can be finished with the guide: %s %s",
    { timeout: 60_000 },
    (id, _name, mode, speed) => {
      const errand = errands.choose(id, createRng(7));
      if (!errand) throw new Error(`No errand ${id}`);
      const start = acceptMission(offerMission(errand), { mode, x, z, speed: 0 });
      const { mission, events } = follow(start, mode, speed);
      expect(events).toEqual(id === "school" ? ["finished"] : ["checkpoint", "finished"]);
      if (mission.phase !== "finished") throw new Error("The mission did not finish.");
      if (mode === "walk") {
        // A steady run without a stop.
        expect(mission.points).toBeGreaterThanOrEqual(915);
        expect(mission.points).toBeLessThanOrEqual(925);
      }
    },
  );

  /**
   * The seconds of a clean drive along a route: at most 50 km/h, 3 m/s² to speed up, 4 m/s² to
   * brake and at most 5 m/s² to the side in the bends. It starts and ends at a stop.
   */
  function cleanDrive(route: readonly Spot[]): number {
    const spots: Spot[] = [];
    route.slice(1).forEach((to, index) => {
      const from = route[index] as Spot;
      const parts = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.z - from.z)));
      for (let part = 0; part < parts; part++) {
        const share = part / parts;
        spots.push({ x: from.x + (to.x - from.x) * share, z: from.z + (to.z - from.z) * share });
      }
    });
    const spot = (index: number) => spots[Math.min(Math.max(index, 0), spots.length - 1)] as Spot;
    const speeds = spots.map((here, index) => {
      if (index === 0 || index === spots.length - 1) return 0;
      const before = spot(index - 5);
      const after = spot(index + 5);
      const turn =
        Math.atan2(after.x - here.x, after.z - here.z) -
        Math.atan2(here.x - before.x, here.z - before.z);
      const bend = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / 5;
      return Math.min(50 / 3.6, Math.max(4, Math.sqrt(5 / Math.max(bend, 1e-6))));
    });
    const limit = (index: number, from: number, gain: number) => {
      const reached = Math.sqrt((speeds[from] as number) ** 2 + 2 * gain);
      speeds[index] = Math.min(speeds[index] as number, reached);
    };
    for (let i = 1; i < speeds.length; i++) limit(i, i - 1, 3);
    for (let i = speeds.length - 2; i >= 0; i--) limit(i, i + 1, 4);
    return speeds
      .slice(1)
      .reduce((sum, speed, index) => sum + 2 / (speed + (speeds[index] as number)), 0);
  }

  it.each([100, 200, 500, 1000, 3000])(
    "stay below the full points for a clean drive on a straight street of %d m",
    (metres) => {
      const seconds =
        10 +
        cleanDrive([
          { x: 0, z: 0 },
          { x: metres, z: 0 },
        ]);
      const way = { streetMetres: metres, checkpoints: [{}] };
      const points = pointsFor(seconds, targetSeconds(way, { footMetres: 0, carMetres: metres }));
      expect(points).toBeGreaterThanOrEqual(940);
      expect(points).toBeLessThanOrEqual(967);
    },
  );

  /** Kreitmaier, about 350 m from the gate of the Turnerschule. */
  const met = { x: 13.7, z: -345.7 };

  it.each([
    ["the errands from the start", home, ["bakery", "supermarket", "pharmacy"], 1500, 12],
    ["the way to school from the start", home, ["school"], 3000, 1],
    ["the way to school from Kreitmaier", met, ["school"], 3000, 2],
  ] as const)(
    "give about 900 to 950 points for a clean drive: %s",
    (_name, start, kinds, far, count) => {
      const toStart = streets.toward(start);
      const drives = places.flatMap(({ kind, name, visit }) => {
        const out = streets.toward(visit).from(start.x, start.z);
        const back = toStart.from(visit.x, visit.z);
        if (!out || !back) throw new Error(`No way to ${name}`);
        if (!kinds.some((known) => known === kind) || back.metres < 100 || back.metres > far) {
          return [];
        }
        const legs = kind === "school" ? [out] : [out, back];
        const metres = legs.reduce((sum, leg) => sum + leg.metres, 0);
        // 10 s to get in and to turn round.
        const seconds = legs.reduce((sum, leg) => sum + cleanDrive(leg.points), 10);
        const way = { streetMetres: metres, checkpoints: legs };
        const points = pointsFor(seconds, targetSeconds(way, { footMetres: 0, carMetres: metres }));
        return [{ name, points }];
      });
      expect(drives).toHaveLength(count);
      expect(drives.filter(({ points }) => points < 880 || points > 950)).toEqual([]);
    },
  );
});

describe("the cost of the search", () => {
  it("is small: a look-up measures only the lanes nearby", () => {
    const toHome = streets.toward(home);
    const measured = vi.mocked(nearestOnLane);
    const counts = places.map(({ visit }) => {
      measured.mockClear();
      toHome.from(visit.x, visit.z);
      return measured.mock.calls.length;
    });
    // Without the check of the bounding boxes it measures every lane.
    expect(lanes.length).toBeGreaterThan(3000);
    expect(Math.min(...counts)).toBeGreaterThan(0);
    expect(Math.max(...counts)).toBeLessThan(lanes.length / 50);
  });

  it("is small: a search follows each lane at most once from each end", () => {
    let followed = 0;
    const counted = lanes.map((lane) => ({
      ...lane,
      get length() {
        followed++;
        return lane.length;
      },
    }));
    const search = createStreets(counted);
    followed = 0;
    search.toward(home);
    expect(followed).toBeGreaterThan(lanes.length);
    // The few lanes beside the target are read once more.
    expect(followed).toBeLessThanOrEqual(2 * lanes.length + 50);
  });
});
