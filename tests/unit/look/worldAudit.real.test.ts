// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059, A-60: how many things stand wrong in the shipped world. A count may only change
// together with the table in docs/tech.md ("World audit").
// To list every finding: WORLD_AUDIT=/tmp/world-audit.json npx vitest run tests/unit/look/worldAudit.real.test.ts
import { writeFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { barrierPieces, pointOn } from "../../../src/street/barriers";
import { emptyStreetLife } from "../../../src/street/furniture";
import { collectPosts } from "../../../src/street/posts";
import { collectThings } from "../../../src/street/things";
import type { Point } from "../../../src/game/collision";
import {
  createLaneSearch,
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

describe("REQ-059 the shipped buildings", () => {
  it("has one outline for each building, in the same order", () => {
    expect(world.buildings).toHaveLength(12_537);
    expect(world.rings).toHaveLength(12_537);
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
    expect([report("sunk corner", sunk), report("floating corner", floating)]).toEqual([1244, 19]);
  });

  it("draws every plinth and step down to the ground", () => {
    const edges = (plinths: AuditWorld["plain"]["plinths"]) =>
      hangingEdges(plinths, world.groundAt).map(({ x, z, gap }) => ({
        what: "plinth edge",
        x,
        z,
        size: gap,
      }));
    expect(edges(world.plain.plinths)).toHaveLength(2926);
    expect(report("hanging plinth", edges(world.drawn.plinths))).toBe(0);
  });

  it("draws every door above the ground in front of it", () => {
    const buried = (walls: AuditWorld["plain"]["walls"]) =>
      drawnDoors(walls).flatMap(({ building, x, z, nx, nz, bottom }) => {
        const depth = world.groundAt(x + nx * 0.5, z + nz * 0.5) - bottom;
        return depth > 0.5 ? [{ what: `building ${building}`, x, z, size: depth }] : [];
      });
    expect(buried(world.plain.walls)).toHaveLength(354);
    expect(report("buried door", buried(world.drawn.walls))).toBe(3);
  });

  it("hides the two buildings inside another one; two more overlap by over 1 m²", () => {
    const pairs = overlaps(world.rings, 1).map(({ a, b, area }) => ({
      ...placeOf(a),
      what: `buildings ${buildingOf(a).id} and ${buildingOf(b).id}`,
      size: area,
    }));
    expect(report("overlap", pairs)).toBe(4);
    const drawn = new Set(world.drawn.walls.getAttribute("_building").array);
    const hidden = world.buildings.filter(({ id }) => !drawn.has(id));
    expect(hidden.map(({ id }) => id).sort((a, b) => a - b)).toEqual([6_423_515, 6_632_269]);
  });

  it("has absurd sizes: lower than 2 m, higher than 40 m, or less than 6 m² of ground", () => {
    const height = (index: number) => buildingOf(index).top - buildingOf(index).base;
    const low = everyBuilding((index) => (height(index) < 2 ? 2 - height(index) : undefined));
    const high = everyBuilding((index) => (height(index) > 40 ? height(index) - 40 : undefined));
    const small = everyBuilding((index) => {
      const area = ringArea(ringOf(index));
      return area < 6 ? 6 - area : undefined;
    });
    expect([report("low", low), report("high", high), report("small", small)]).toEqual([
      55, 0, 198,
    ]);
  });

  it("draws the 23 shafts below 3 m² without a door", () => {
    const shafts = world.buildings.filter(
      ({ top, base }, index) => ringArea(ringOf(index)) < 3 && top - base >= 3.5,
    );
    expect(shafts).toHaveLength(23);
    const doors = new Set(drawnDoors(world.drawn.walls).map(({ building }) => building));
    expect(shafts.filter(({ id }) => doors.has(id))).toEqual([]);
  });

  it("stands on a lane: outlines less than 1 m from its centre line", () => {
    const search = createLaneSearch(world.lanes, 3);
    const close = everyBuilding((index) => {
      const gap = laneGap(ringOf(index), search);
      return gap < 1 ? 1 - gap : undefined;
    });
    expect(report("building on a lane", close)).toBe(10);
    const onRoad = everyBuilding((index) => {
      const corners = ringOf(index).filter(({ x, z }) => world.surfaceAt(x, z) === "carriageway");
      return corners.length > 0 ? corners.length : undefined;
    });
    expect(report("building corner on the carriageway", onRoad)).toBe(180);
  });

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
    }).toEqual({ houses: 6878, towardsStreet: 5218, none: 49, elsewhere: 1802, blocked: 49 });
    // The fit takes 20 doors away: those of shafts, of hidden buildings and in the ground.
    const noDoorInData = houses.filter(({ index }) => !world.styles[buildingOf(index).id]?.[6]);
    expect(noDoorInData).toHaveLength(29);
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

  it("keeps furniture out of houses; four trunks stand in or at a shed", () => {
    expect(tally(things({ ...emptyStreetLife(), ...world.streetData }).filter(inHouse))).toEqual({
      bench: 1,
      bin: 1,
      busShelter: 1,
    });
    expect(note("in a house", [...things(world.street), ...trees()].filter(inHouse))).toEqual({
      tree: 4,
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
      bin: 1,
      lamp: 5,
      sign: 1,
      tree: 18,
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
    expect(report("barrier on a lane", bad("lane"))).toBe(1);
  });

  it("writes the list of all findings, the worst first, when WORLD_AUDIT names a file", () => {
    const path = process.env.WORLD_AUDIT;
    const sorted = findings.toSorted((a, b) => a.check.localeCompare(b.check) || b.size - a.size);
    if (path) writeFileSync(path, `${JSON.stringify(sorted, null, 1)}\n`);
    expect(sorted).toHaveLength(3644);
  });
});
