// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-050: the missions on the shipped map: real shops, street distances and a whole errand.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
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
import { parseShops } from "../../../src/missions/places";
import { createStreets } from "../../../src/missions/streets";
import { createCollider, parseCollision } from "../../../src/game/collision";
import { isStandable } from "../../../src/game/mode";
import { parseTrees } from "../../../src/game/trees";
import { repackTrees } from "../../../src/look/format2";
import { parseRoadGraph } from "../../../src/npc/graph";
import { createRng } from "../../../src/npc/rng";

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
const streets = createStreets(parseRoadGraph(read(manifest.files.roadgraph)).lanes);

/** Metres along the streets to the start by map ID, with the map data of 2026-12-14. */
const DISTANCES = {
  bakery: {
    "node/11190413637": 996,
    "node/270507125": 2003,
    "node/457351088": 1032,
    "node/4881999481": 734,
    "node/5293609076": 412,
    "node/7650309441": 566,
    "node/7658830935": 1219,
  },
  supermarket: {
    "node/1659326795": 707,
    "node/270586993": 859,
    "node/7640345091": 1210,
    "node/9826327499": 916,
  },
  pharmacy: {
    "node/1559355042": 880,
    "node/270586935": 663,
  },
  car_repair: {
    "node/1893291870": 1129,
    "node/2445052811": 880,
    "node/2683126816": 842,
    "node/330914385": 1012,
    "node/3833349980": 395,
    "node/670707759": 1367,
    "way/41107579": 2356,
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

  it("are bread, groceries and medicine; the school task has no named school", () => {
    expect(ERRAND_IDS).toEqual(["bread", "groceries", "medicine", "school"]);
    expect(errands.offered).toEqual(["bread", "groceries", "medicine"]);
    expect(errands.missing).toEqual(["school"]);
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
    ["bread", "by car at 50 km/h", "car", 50 / 3.6],
    ["groceries", "by car at 50 km/h", "car", 50 / 3.6],
    ["medicine", "by car at 50 km/h", "car", 50 / 3.6],
  ] as const)(
    "can be finished with the guide: %s %s",
    { timeout: 60_000 },
    (id, _name, mode, speed) => {
      const errand = errands.choose(id, createRng(7));
      if (!errand) throw new Error(`No errand ${id}`);
      const { mission, events } = follow(acceptMission(offerMission(errand)), mode, speed);
      expect(events).toEqual(["checkpoint", "finished"]);
      expect(mission).toMatchObject({ phase: "finished", points: 1000 });
    },
  );
});

describe("the cost of the search", () => {
  it("is small: one search per target, then short look-ups", () => {
    const clock = (runs: number, work: (run: number) => void) => {
      const started = performance.now();
      for (let run = 0; run < runs; run++) work(run);
      return (performance.now() - started) / runs;
    };
    const search = clock(20, (run) =>
      streets.toward((places[run] ?? places[0] ?? { visit: home }).visit),
    );
    const toHome = streets.toward(home);
    const lookUp = clock(200, (run) => toHome.from(-1500 + run * 12, run));
    console.log(`Street search ${search.toFixed(2)} ms, route ${lookUp.toFixed(2)} ms`);
    // Generous limits for a busy CI runner.
    expect(search).toBeLessThan(150);
    expect(lookUp).toBeLessThan(30);
  });
});
