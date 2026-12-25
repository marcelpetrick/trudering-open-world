// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-050: the missions on the shipped map: real shops, street distances and a whole errand.
import { Mesh, Ray, Vector3 } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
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
import { createShopSigns } from "../../../src/missions/shopSigns";
import { createStreets } from "../../../src/missions/streets";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { isStandable } from "../../../src/game/mode";
import { heightAt, parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";
import { parseTrees } from "../../../src/game/trees";
import { repackTrees } from "../../../src/look/format2";
import { lanePose, nearestOnLane, parseRoadGraph, type Lane } from "../../../src/npc/graph";
import { createRng } from "../../../src/npc/rng";
import { shadowCells } from "../../../src/shadows";
import { fakeCanvas, fakeContext } from "../street/fakeCanvas";
import { worldFile as bytes, worldJson as read, worldTerrain } from "../worldFile";

// Counts the lanes that a look-up measures; the functions themselves stay the same.
vi.mock("../../../src/npc/graph", async (load) => {
  const graph = await load<typeof import("../../../src/npc/graph")>();
  return { ...graph, nearestOnLane: vi.fn(graph.nearestOnLane) };
});

const manifest = read("manifest.json") as {
  spawn: { player: number[] };
  terrain: TerrainGrid;
  files: { shops: string; roadgraph: string; terrain: string };
};
const [x = NaN, , z = NaN] = manifest.spawn.player;
const home = { x, z };
const places = parseShops(read(manifest.files.shops));
const { lanes } = parseRoadGraph(read(manifest.files.roadgraph));
const streets = createStreets(lanes);

/** The distance of a spot from a lane. */
function gapTo(lane: Lane, { x, z }: Spot): number {
  const pose = lanePose(lane, nearestOnLane(lane, x, z).s);
  return Math.hypot(pose.x - x, pose.z - z);
}

/** Metres along the streets to the start by map ID, with the map data of 2026-12-14. */
const DISTANCES = {
  bakery: {
    "node/2262959537": 2982,
    "node/2381593002": 2377,
    "node/2661577973": 3397,
    "node/279876611": 2515,
    "node/3467855750": 2994,
    "node/4466187578": 2685,
    "node/469175393": 3330,
    "node/4920826060": 2492,
    "node/698354586": 2369,
    "node/11190413637": 937,
    "node/270507125": 2003,
    "node/457351088": 1040,
    "node/4881999481": 742,
    "node/5293609076": 419,
    "node/7650309441": 566,
    "node/7658830935": 1223,
  },
  supermarket: {
    "node/12097291958": 2670,
    "node/2262959539": 2955,
    "node/3650935242": 3010,
    "node/420371429": 3301,
    "node/5874070024": 2498,
    "way/29088897": 2837,
    "node/1659326795": 724,
    "node/270586993": 861,
    "node/7640345091": 1217,
    "node/9826327499": 915,
  },
  pharmacy: {
    "node/2262959543": 3000,
    "node/279840984": 2475,
    "node/8387676432": 2304,
    "node/1559355042": 882,
    "node/270586935": 666,
  },
  car_repair: {
    "node/1266391582": 1842,
    "node/1593022079": 2625,
    "node/279876587": 3023,
    "node/5455016705": 2991,
    "node/9525206300": 2159,
    "node/1893291870": 1124,
    "node/2445052811": 880,
    "node/2683126816": 842,
    "node/330914385": 1024,
    "node/3833349980": 408,
    "node/670707759": 1369,
    "way/41107579": 2356,
  },
  school: {
    "node/2661592964": 2496,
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
    const collider = createCollider(parseCollision(bytes("collision.bin.gz")), trees);
    const blocked = places.filter(({ visit }) => !isStandable(collider, visit.x, visit.z, RADIUS));
    expect(blocked).toEqual([]);
  });

  it("have no sign that hangs in the air past a corner of its house", () => {
    const { insideFootprint } = createCollider(parseCollision(bytes("collision.bin.gz")), []);
    const hanging = places.filter((place) => {
      const canvas = fakeCanvas({ ...fakeContext(), measureText: () => ({ width: 100 }) });
      const mesh = createShopSigns([place], {
        heightAt: () => 0,
        inHouse: insideFootprint,
        houses: [],
        canvas,
        anisotropy: 1,
      });
      // The last four corners are those of the face. The wall is 0.16 m behind it.
      const { array } = mesh.geometry.getAttribute("position");
      const { heading } = place.sign;
      return [0, 1, 2, 3].some((corner) => {
        const [x = NaN, , z = NaN] = array.slice(array.length - 12 + 3 * corner);
        return !insideFootprint(x - 0.26 * Math.cos(heading), z - 0.26 * Math.sin(heading));
      });
    });
    expect(hanging.map(({ name }) => name)).toEqual([]);
  });

  it("have no sign that stands above the wall that carries it", { timeout: 60_000 }, async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const { scene } = await loader.parseAsync(bytes("buildings.glb.gz"), "");
    const meshes: Mesh[] = [];
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const part = object as Mesh;
      if (part.geometry.index) part.geometry = part.geometry.toNonIndexed();
      meshes.push(part);
    });
    const houses = shadowCells(meshes).map(({ geometry }) => geometry);
    const field = parseTerrain(manifest.terrain, worldTerrain(manifest.terrain));
    const { insideFootprint } = createCollider(parseCollision(bytes("collision.bin.gz")), []);
    const [a, b, c, hit] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    /** The metres from a point to the first house triangle in a direction. */
    const wayToHouse = (from: Vector3, toward: Vector3) => {
      const ray = new Ray(from, toward);
      let way = Infinity;
      for (const geometry of houses) {
        if (!geometry.boundingSphere?.containsPoint(from)) continue;
        const { array } = geometry.getAttribute("position");
        for (let first = 0; first < array.length; first += 9) {
          a.fromArray(array, first);
          if (Math.abs(a.x - from.x) > 100 || Math.abs(a.z - from.z) > 100) continue;
          b.fromArray(array, first + 3);
          c.fromArray(array, first + 6);
          if (ray.intersectTriangle(a, b, c, false, hit)) way = Math.min(way, hit.distanceTo(from));
        }
      }
      return way;
    };
    const signs = places.map((place) => {
      const mesh = createShopSigns([place], {
        heightAt: (x, z) => heightAt(field, x, z),
        inHouse: insideFootprint,
        houses,
        canvas: fakeCanvas({ ...fakeContext(), measureText: () => ({ width: 100 }) }),
        anisotropy: 1,
      });
      // The last four corners are those of the face. The wall is 0.16 m behind it.
      const { array } = mesh.geometry.getAttribute("position");
      const face = [0, 1, 2, 3].map((corner) =>
        new Vector3().fromArray(array, array.length - 12 + 3 * corner),
      );
      const [first, second, third, fourth] = face as [Vector3, Vector3, Vector3, Vector3];
      const { heading } = place.sign;
      const inward = new Vector3(-Math.cos(heading), 0, -Math.sin(heading));
      // Over the whole face, its edges too: each point has the wall right behind it.
      const shares = [0.002, 0.25, 0.5, 0.75, 0.998];
      const free = shares.flatMap((along) =>
        shares.filter((up) => {
          const low = first.clone().lerp(second, along);
          const point = low.lerp(fourth.clone().lerp(third, along), up);
          return wayToHouse(point, inward) > 0.26;
        }),
      );
      const middle = first.clone().lerp(third, 0.5);
      const above = middle.y - heightAt(field, middle.x, middle.z);
      return { name: place.name, free: free.length, above };
    });
    expect(signs.filter(({ free }) => free > 0).map(({ name }) => name)).toEqual([]);
    // Two workshops have a low shed; all other signs keep the usual height.
    const lower = signs.filter(({ above }) => above < 2.7);
    expect(lower.map(({ name, above }) => [name, Math.round(10 * above) / 10])).toEqual([
      ["Autodienst Vrdoljak", 1.8],
      ["Autohaus Erwin Schott GmbH", 1.8],
    ]);
  });

  it("have a paint shop at every car repair shop", () => {
    const shops = places.filter(({ kind }) => kind === "car_repair");
    expect(shops).toHaveLength(12);
    for (const shop of shops) {
      expect(paintShopAt({ mode: "car", pogo: false, ...shop.visit, speed: 0 }, places)).toBe(shop);
    }
  });
});

describe("the car at a workshop: finding #1 of the second review", () => {
  it("can be painted on the lane nearest to the sign", () => {
    const paintedAt = places
      .filter(({ kind }) => kind === "car_repair")
      .map((shop) => {
        const { x, z } = shop.sign;
        const [nearest] = lanes
          .map((lane) => ({ lane, gap: gapTo(lane, shop.sign) }))
          .toSorted((a, b) => a.gap - b.gap);
        if (!nearest) throw new Error("No lane");
        const { s } = nearestOnLane(nearest.lane, x, z);
        // The metres that the car rolls on from the spot nearest to the sign.
        const rolled = [0, 1, -1].find((metres) => {
          const spot = lanePose(nearest.lane, s + metres);
          const car = { mode: "car", pogo: false, x: spot.x, z: spot.z, speed: 0 } as const;
          return paintShopAt(car, places) === shop;
        });
        return [shop.name, rolled === undefined ? "out of reach" : Math.abs(rolled)];
      });
    // No free lane lies within 15 m of the sign of AR, and that spot is 10.14 m from its point.
    // The A.T.U and Mahag stand 30 m back in their yards: the player drives in to their points.
    expect(Object.fromEntries(paintedAt)).toEqual({
      "Autodienst Vrdoljak": 0,
      "Automobilforum Kuttendreier": 0,
      "Sinan Medinelli": 0,
      "Nabholz Reifendienste": 0,
      "B&G Fahrzeugtechnik": 0,
      "Autohaus Erwin Schott GmbH": 0,
      AR: 1,
      "Auto- und Motorradservice Trudering": 0,
      "Autowerkstatt Kraft": 0,
      "Mandl & Dreyer GmbH": 0,
      "A.T.U": "out of reach",
      Mahag: "out of reach",
    });
  });
});

describe("the errands from the start", () => {
  const errands = errandsFrom(home, places, streets);

  it("never send a walker onto a lane or to a workshop", { timeout: 60_000 }, () => {
    const seeds = Array.from({ length: 25 }, (_, seed) => seed);
    for (const id of ERRAND_IDS) {
      for (const seed of seeds) {
        const errand = errands.choose(id, createRng(seed));
        if (!errand) throw new Error(`No errand ${id}`);
        const { place, checkpoints } = errand;
        expect(place.kind).not.toBe("car_repair");
        const [first] = checkpoints;
        expect(first).toEqual({ name: place.name, ...place.visit });
      }
    }
    const targets = places.filter(({ kind }) => kind !== "car_repair");
    const gaps = targets.map(({ visit }) => Math.min(...lanes.map((lane) => gapTo(lane, visit))));
    expect(gaps).toHaveLength(34);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1.5);
  });

  it("are bread, groceries, medicine and the way to school", () => {
    expect(ERRAND_IDS).toEqual(["bread", "groceries", "medicine", "school"]);
    expect(errands.offered).toEqual(["bread", "groceries", "medicine", "school"]);
    expect(errands.missing).toEqual([]);
  });

  it("lead a pedestrian to all three schools", () => {
    const seeds = Array.from({ length: 25 }, (_, seed) => seed);
    const schools = (start: Spot) => {
      const task = errandsFrom(start, places, streets);
      return new Set(seeds.map((seed) => task.choose("school", createRng(seed))?.place.name));
    };
    // Kreitmaier and the south of the area. The gate of the Turnerschule is too near to the start.
    expect(schools({ x: 13.7, z: -345.7 })).toEqual(
      new Set(["Turnerschule", "Markgrafenschule", "Feldbergschule"]),
    );
    expect(schools(home)).toEqual(new Set(["Markgrafenschule", "Feldbergschule"]));
  });

  it("start at home and not at the shop: finding #2 of the review", () => {
    const errand = errands.choose("bread", createRng(7));
    if (!errand) throw new Error("No errand");
    const offered = offerMission(errand);
    const at = (spot: Spot) =>
      acceptMission(offered, { mode: "walk", pogo: false, x: spot.x, z: spot.z, speed: 0 }).phase;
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
      const { mission: next, event } = stepMission(now, {
        mode,
        pogo: false,
        ...player,
        speed: pace,
      });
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
      const start = acceptMission(offerMission(errand), { mode, pogo: false, x, z, speed: 0 });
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

  const boxes = lanes.map((lane) => ({
    lane,
    minX: Math.min(...lane.xs) - 1e-6,
    maxX: Math.max(...lane.xs) + 1e-6,
    minZ: Math.min(...lane.zs) - 1e-6,
    maxZ: Math.max(...lane.zs) + 1e-6,
  }));

  /**
   * The speed limit of each leg of a route, read from the lane under it and not from the route.
   * The first and the last leg beside the street take the limit of the lane next to them.
   */
  function limitsUnder(route: readonly Spot[]): number[] {
    const under = route.slice(1).map((to, index) => {
      const from = route[index] as Spot;
      const middle = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
      const speeds = boxes
        .filter(
          ({ minX, maxX, minZ, maxZ }) =>
            middle.x >= minX && middle.x <= maxX && middle.z >= minZ && middle.z <= maxZ,
        )
        .filter(({ lane }) => [from, middle, to].every((spot) => gapTo(lane, spot) < 1e-6))
        .map(({ lane }) => lane.speed);
      return speeds.length > 0 ? Math.min(...speeds) : undefined;
    });
    const known = (index: number) =>
      under.slice(0, index + 1).findLast((speed) => speed !== undefined) ??
      under.find((speed) => speed !== undefined);
    return under.map((_, index) => known(index) as number);
  }

  /**
   * The seconds of a clean drive along a route: never above the limits of its legs in m/s, 3 m/s²
   * to speed up, 4 m/s² to brake and at most 5 m/s² to the side in the bends. It starts and ends
   * at a stop.
   */
  function cleanDrive(route: readonly Spot[], limits: readonly number[]): number {
    const spots: (Spot & { limit: number; step: number })[] = [];
    route.slice(1).forEach((to, index) => {
      const from = route[index] as Spot;
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      const parts = Math.max(1, Math.round(length));
      for (let part = 0; part < parts; part++) {
        const share = part / parts;
        spots.push({
          x: from.x + (to.x - from.x) * share,
          z: from.z + (to.z - from.z) * share,
          limit: limits[index] as number,
          step: length / parts,
        });
      }
    });
    const end = route.at(-1) as Spot;
    spots.push({ x: end.x, z: end.z, limit: limits.at(-1) as number, step: 0 });
    type Along = (typeof spots)[number];
    const spot = (index: number) => spots[Math.min(Math.max(index, 0), spots.length - 1)] as Along;
    const speeds = spots.map((here, index) => {
      if (index === 0 || index === spots.length - 1) return 0;
      const before = spot(index - 5);
      const after = spot(index + 5);
      const turn =
        Math.atan2(after.x - here.x, after.z - here.z) -
        Math.atan2(here.x - before.x, here.z - before.z);
      const bend = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / 5;
      const inBend = Math.max(4, Math.sqrt(5 / Math.max(bend, 1e-6)));
      return Math.min(spot(index - 1).limit, here.limit, inBend);
    });
    const slow = (index: number, from: number, gain: number) => {
      const reached = Math.sqrt((speeds[from] as number) ** 2 + 2 * gain);
      speeds[index] = Math.min(speeds[index] as number, reached);
    };
    for (let i = 1; i < speeds.length; i++) slow(i, i - 1, 3 * spot(i - 1).step);
    for (let i = speeds.length - 2; i >= 0; i--) slow(i, i + 1, 4 * spot(i).step);
    return speeds
      .slice(1)
      .reduce(
        (sum, speed, index) => sum + (2 * spot(index).step) / (speed + (speeds[index] as number)),
        0,
      );
  }

  const byCar = (carMetres: number) => ({ footMetres: 0, pogoMetres: 0, carMetres });

  // These figures and the ones of the next test stand in the points table of docs/tech.md B40.
  it.each([
    [30, 977, 961, 942, 933, 925],
    [50, 962, 952, 939, 932, 925],
  ])("score like a run at a limit of %d km/h on a straight street", (kmh, ...expected) => {
    const limit = kmh / 3.6;
    const points = [100, 200, 500, 1000, 3000].map((metres) => {
      const straight = [
        { x: 0, z: 0 },
        { x: metres, z: 0 },
      ];
      const seconds = 10 + cleanDrive(straight, [limit]);
      const way = { streetMetres: metres, limitSeconds: metres / limit, checkpoints: [{}] };
      return pointsFor(seconds, targetSeconds(way, byCar(metres)));
    });
    expect(points).toEqual(expected);
  });

  /** Kreitmaier, about 350 m from the gate of the Turnerschule. */
  const met = { x: 13.7, z: -345.7 };

  it.each([
    [
      "the errands from the start",
      home,
      ["bakery", "supermarket", "pharmacy"],
      1500,
      12,
      [910, 934],
      [968, 1000],
    ],
    ["the way to school from the start", home, ["school"], 3000, 2, [914, 917], [1000, 1000]],
    ["the way to school from Kreitmaier", met, ["school"], 3000, 3, [905, 908], [994, 1000]],
  ] as const)(
    "give at least 900 points for a clean drive that keeps the limits: %s",
    (_name, start, kinds, far, count, atLimits, at50) => {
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
        const limitSeconds = legs.reduce((sum, leg) => sum + leg.seconds, 0);
        // 10 s to get in and to turn round.
        const score = (limits: (route: readonly Spot[]) => number[]) => {
          const seconds = legs.reduce(
            (sum, leg) => sum + cleanDrive(leg.points, limits(leg.points)),
            10,
          );
          const way = { streetMetres: metres, limitSeconds, checkpoints: legs };
          return pointsFor(seconds, targetSeconds(way, byCar(metres)));
        };
        return [
          { kept: score(limitsUnder), fast: score((route) => route.slice(1).map(() => 50 / 3.6)) },
        ];
      });
      expect(drives).toHaveLength(count);
      const range = (points: readonly number[]) => [Math.min(...points), Math.max(...points)];
      const kept = range(drives.map((drive) => drive.kept));
      // A steady run gives 921.
      expect(kept[0]).toBeGreaterThanOrEqual(900);
      expect(kept).toEqual(atLimits);
      // At up to 50 km/h everywhere, also in the streets with a limit of 30 km/h.
      expect(range(drives.map((drive) => drive.fast))).toEqual(at50);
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
