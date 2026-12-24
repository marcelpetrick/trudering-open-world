// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-033, REQ-059, A-60: how many things stand wrong in the shipped world. A count may only change
// together with the table in docs/tech.md ("World audit").
// To list every finding: WORLD_AUDIT=/tmp/world-audit.json npx vitest run tests/unit/look/worldAudit.real.test.ts
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { barrierPieces, pointOn } from "../../../src/street/barriers";
import { emptyStreetLife } from "../../../src/street/furniture";
import { collectPosts } from "../../../src/street/posts";
import { collectThings } from "../../../src/street/things";
import type { Point } from "../../../src/game/collision";
import {
  createLaneSearch,
  doorDepth,
  drawnDoors,
  facesStreet,
  groundRange,
  hangingEdges,
  laneGap,
  loadAuditWorld,
  overlaps,
  ringArea,
  wallFronts,
  type AuditWorld,
} from "./worldAudit";

interface Finding extends Point {
  readonly check: string;
  readonly what: string;
  /** How far it is beyond the limit of the check: m, m² or a number of corners; else 1. */
  readonly size: number;
}

let world: AuditWorld;
const findings: Finding[] = [];
beforeAll(async () => {
  world = await loadAuditWorld();
}, 120_000);
// Each test checks its own counts, so the list has none and any test can run alone.
afterAll(() => {
  const path = process.env.WORLD_AUDIT;
  const sorted = findings.toSorted((a, b) => a.check.localeCompare(b.check) || b.size - a.size);
  if (path) writeFileSync(path, `${JSON.stringify(sorted, null, 1)}\n`);
});

/** Notes the findings of one check for the list and returns their number. */
function report(check: string, found: readonly Omit<Finding, "check">[]): number {
  findings.push(...found.map((finding) => ({ check, ...finding })));
  return found.length;
}

const ringOf = (index: number) => world.rings[index] as Point[];
const buildingOf = (index: number) => world.buildings[index] as AuditWorld["buildings"][number];
/** The first corner of a building, to find it on the map. */
const placeOf = (index: number) => {
  const [{ x, z }] = ringOf(index) as [Point];
  return { what: `building ${buildingOf(index).id}`, x, z };
};
const everyBuilding = (size: (index: number) => number | undefined) =>
  world.rings.flatMap((_, index) => {
    const found = size(index);
    return found === undefined ? [] : [{ ...placeOf(index), size: found }];
  });

describe("REQ-033 the shipped buildings", () => {
  it("has one outline for each building, in the same order", () => {
    expect(world.buildings).toHaveLength(17_494);
    expect(world.rings).toHaveLength(17_494);
  });

  it("stands on slopes: corners more than 0.5 m in or above the ground", () => {
    const range = (index: number) =>
      groundRange(ringOf(index), buildingOf(index).base, world.groundAt);
    const sunk = everyBuilding((index) => {
      const { high } = range(index);
      return high > 0.5 ? high : undefined;
    });
    const floating = everyBuilding((index) => {
      const { low } = range(index);
      return low < -0.5 ? -low : undefined;
    });
    expect([report("sunk corner", sunk), report("floating corner", floating)]).toEqual([1658, 23]);
  });

  it("draws every plinth and step down to the ground", () => {
    const edges = (plinths: AuditWorld["plain"]["plinths"]) =>
      hangingEdges(plinths, world.groundAt).map(({ x, z, gap }) => ({
        what: "plinth edge",
        x,
        z,
        size: gap,
      }));
    expect(edges(world.plain.plinths)).toHaveLength(9755);
    expect(report("hanging plinth", edges(world.drawn.plinths))).toBe(0);
  }, 60_000);

  it("draws the doors neither in the ground in front of them nor high above it", () => {
    type Walls = AuditWorld["plain"]["walls"];
    type Beyond = (depth: ReturnType<typeof doorDepth>, garage: boolean) => number;
    /** The doors that lie beyond a limit, in the data and as drawn; notes the drawn ones. */
    const count = (check: string, beyond: Beyond) => {
      const find = (walls: Walls) =>
        drawnDoors(walls).flatMap((door) => {
          const size = beyond(doorDepth(door, world.groundAt), door.garage);
          return size > 0
            ? [{ what: `building ${door.building}`, x: door.x, z: door.z, size }]
            : [];
        });
      return [find(world.plain.walls).length, report(check, find(world.drawn.walls))];
    };
    expect({
      buried: count("buried door", ({ middle }) => middle - 0.5),
      oneEdge: count("door with one edge in the ground", ({ middle, edge }) =>
        middle > 0.5 ? 0 : edge - 0.5,
      ),
      // No step hides the lower part of a garage door.
      garage: count("garage door in the ground", ({ middle }, garage) =>
        garage ? middle - 0.2 : 0,
      ),
      // No step leads up to a garage door.
      high: count(
        "door high above the ground",
        ({ middle }, garage) => -middle - (garage ? 0.5 : 1),
      ),
    }).toEqual({ buried: [426, 4], oneEdge: [19, 3], garage: [132, 3], high: [15, 15] });
  }, 60_000);

  it("hides the three buildings inside another one; three more overlap by over 1 m²", () => {
    const pairs = overlaps(world.rings, 1).map(({ a, b, area }) => ({
      ...placeOf(a),
      what: `buildings ${buildingOf(a).id} and ${buildingOf(b).id}`,
      size: area,
    }));
    expect(report("overlap", pairs)).toBe(6);
    const drawn = new Set(world.drawn.walls.getAttribute("_building").array);
    const hidden = world.buildings.filter(({ id }) => !drawn.has(id));
    expect(hidden.map(({ id }) => id).sort((a, b) => a - b)).toEqual([
      6_423_515, 6_632_269, 11_407_748,
    ]);
  }, 60_000);

  it("has absurd sizes: lower than 2 m, higher than 40 m, or less than 6 m² of ground", () => {
    const height = (index: number) => buildingOf(index).top - buildingOf(index).base;
    const low = everyBuilding((index) => (height(index) < 2 ? 2 - height(index) : undefined));
    const high = everyBuilding((index) => (height(index) > 40 ? height(index) - 40 : undefined));
    const small = everyBuilding((index) => {
      const area = ringArea(ringOf(index));
      return area < 6 ? 6 - area : undefined;
    });
    expect([report("low", low), report("high", high), report("small", small)]).toEqual([
      102, 0, 300,
    ]);
  });

  it("draws the 37 shafts below 3 m² without a door", () => {
    const shafts = world.buildings.filter(
      ({ top, base }, index) => ringArea(ringOf(index)) < 3 && top - base >= 3.5,
    );
    expect(shafts).toHaveLength(37);
    const doors = new Set(drawnDoors(world.drawn.walls).map(({ building }) => building));
    expect(shafts.filter(({ id }) => doors.has(id))).toEqual([]);
  });

  it("draws the surveyed bus shelters without a door, a step or windows", () => {
    // The stops whose own shelter is left out (STOP_REPAIRS in src/street/index.ts).
    const stops = world.streetData.busStops.filter(
      ({ shelter }, i) => shelter && !world.street.busStops[i]?.shelter,
    );
    expect(stops).toHaveLength(4);
    for (const stop of stops) {
      const shelters = world.buildings.filter((_, index) =>
        ringOf(index).some(({ x, z }) => Math.hypot(x - stop.x, z - stop.z) < 3.5),
      );
      expect(shelters).toHaveLength(1);
      const { id } = shelters[0] as (typeof shelters)[number];
      expect(world.styles[id]?.slice(3)).toEqual([0, 0, false, null]);
      expect(drawnDoors(world.drawn.walls).filter(({ building }) => building === id)).toEqual([]);
    }
  });

  it("stands on a lane: outlines less than 1 m from its centre line", () => {
    const search = createLaneSearch(world.lanes, 3);
    const close = everyBuilding((index) => {
      const gap = laneGap(ringOf(index), search);
      return gap < 1 ? 1 - gap : undefined;
    });
    expect(report("building on a lane", close)).toBe(19);
    const onRoad = everyBuilding((index) => {
      const corners = ringOf(index).filter(({ x, z }) => world.surfaceAt(x, z) === "carriageway");
      return corners.length > 0 ? corners.length : undefined;
    });
    expect(report("building corner on the carriageway", onRoad)).toBe(236);
  }, 60_000);

  it("has houses without a door towards the street, and doors that open into a wall", () => {
    const { insideFootprint } = world.collider;
    const search = createLaneSearch(world.lanes, 40);
    const doors = new Map(drawnDoors(world.drawn.walls).map((door) => [door.building, door]));
    const faces = (front: Parameters<typeof facesStreet>[0]) =>
      facesStreet(front, search, insideFootprint);
    const houses = world.buildings.flatMap(({ id, top, base }, index) => {
      const [, , , storeys, , garage] = world.styles[id] as AuditWorld["styles"][string];
      if (garage || storeys < 1 || top - base < 3.5) return [];
      const door = doors.get(id);
      const street = wallFronts(ringOf(index)).some(faces);
      return [{ index, door, street }];
    });
    const place = ({ index }: (typeof houses)[number]) => ({ ...placeOf(index), size: 1 });
    const none = houses.filter(({ door }) => !door);
    const elsewhere = houses.filter(({ door, street }) => door && street && !faces(door));
    const blocked = [...doors.values()].flatMap(({ building, x, z, nx, nz }) =>
      insideFootprint(x + nx * 0.8, z + nz * 0.8)
        ? [{ what: `building ${building}`, x, z, size: 0.8 }]
        : [],
    );
    expect({
      houses: houses.length,
      towardsStreet: houses.filter(({ street }) => street).length,
      none: report("no door", none.map(place)),
      elsewhere: report("street wall without the door", elsewhere.map(place)),
      blocked: report("door into a wall", blocked),
    }).toEqual({ houses: 9627, towardsStreet: 7284, none: 71, elsewhere: 2547, blocked: 74 });
    // The fit takes 34 doors away: those of shafts, of hidden buildings and in the ground.
    const noDoorInData = houses.filter(({ index }) => !world.styles[buildingOf(index).id]?.[6]);
    expect(noDoorInData).toHaveLength(37);
  }, 60_000);
});

describe("REQ-059 the things in the street", () => {
  /** Everything with a round foot or an outline: posts, furniture and trees. */
  function things(street: AuditWorld["street"]) {
    const posts = collectPosts(street, world.names).map(({ kind, ref, x, z, radius }) => ({
      kind,
      what: `${kind}:${ref}`,
      x,
      z,
      radius,
      corners: [] as Point[],
    }));
    const furniture = collectThings(street).map(({ kind, name, x, z, footprint }) => ({
      kind,
      what: name,
      x,
      z,
      radius: typeof footprint === "number" ? footprint : 0,
      corners: typeof footprint === "number" ? [] : footprint.map(([cx, cz]) => ({ x: cx, z: cz })),
    }));
    return [...posts, ...furniture];
  }
  const trees = () =>
    world.trees.map(({ x, z }, i) => ({
      kind: "tree",
      what: `tree:${i}`,
      x,
      z,
      radius: 0.25,
      corners: [] as Point[],
    }));
  type Thing = ReturnType<typeof trees>[number];
  const inHouse = ({ x, z, radius, corners }: Thing) =>
    [{ x, z }, ...corners].some((point) => world.collider.insideFootprint(point.x, point.z)) ||
    (radius > 0 && world.collider.clearance(x, z, radius) < radius);
  const tally = (found: readonly Thing[]) =>
    Object.fromEntries(
      [...new Set(found.map(({ kind }) => kind))]
        .sort()
        .map((kind) => [kind, found.filter((thing) => thing.kind === kind).length]),
    );
  const note = (check: string, found: readonly Thing[]) => {
    report(
      check,
      found.map(({ what, x, z }) => ({ what, x, z, size: 1 })),
    );
    return tally(found);
  };

  it("keeps furniture out of houses; six trunks stand in or at a shed", () => {
    expect(tally(things({ ...emptyStreetLife(), ...world.streetData }).filter(inHouse))).toEqual({
      bench: 2,
      bin: 1,
      busShelter: 3,
    });
    expect(note("in a house", [...things(world.street), ...trees()].filter(inHouse))).toEqual({
      tree: 6,
    });
  });

  it("stands less than 1 m beside the centre line of a lane", () => {
    const search = createLaneSearch(world.lanes, 3);
    const close = ({ x, z, radius, corners }: Thing) =>
      [{ x, z }, ...corners].some(
        (point) => (search(point.x, point.z)?.distance ?? Infinity) < 1 + radius,
      );
    const all = [...things(world.street), ...trees()];
    expect(note("on a lane", all.filter(close))).toEqual({
      bench: 1,
      bikeStand: 1,
      bin: 1,
      lamp: 15,
      sign: 1,
      tree: 24,
    });
    // None of them stands on the drawn carriageway: the lane cuts the corner there.
    const onRoad = ({ x, z }: Thing) => world.surfaceAt(x, z) === "carriageway";
    expect(note("on the carriageway", all.filter(onRoad))).toEqual({});
    const data = things({ ...emptyStreetLife(), ...world.streetData });
    expect(data.filter(onRoad).map(({ what }) => what)).toEqual(["stopBin:27"]);
  });

  it("keeps fences and hedges out of houses; one fence ends beside a lane", () => {
    const search = createLaneSearch(world.lanes, 3);
    const found = barrierPieces(world.street).flatMap((piece, ref) => {
      const half = piece.halfWidth ?? 0;
      const count = Math.max(1, Math.ceil(piece.length / 0.25));
      const points = Array.from({ length: count }, (_, k) =>
        pointOn(piece, ((k + 0.5) / count) * piece.length),
      );
      const house = points.filter(([x, z]) => world.collider.insideFootprint(x, z)).length;
      const lane = points.filter(
        ([x, z]) => (search(x, z)?.distance ?? Infinity) < 1 + half,
      ).length;
      const [x, z] = piece.a;
      return [{ kind: piece.kind, what: `${piece.kind}:${ref}`, x, z, house, lane }];
    });
    const bad = (key: "house" | "lane") =>
      found
        .filter((piece) => piece[key] > 0)
        .map(({ what, x, z, ...piece }) => ({ what, x, z, size: piece[key] * 0.25 }));
    expect(report("barrier in a house", bad("house"))).toBe(0);
    expect(report("barrier on a lane", bad("lane"))).toBe(2);
  });
});
