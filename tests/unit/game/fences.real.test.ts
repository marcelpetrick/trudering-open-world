// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-018, CR-09: fences stop everybody on foot, and on the shipped map nobody is locked in or out.
import { beforeAll, describe, expect, it } from "vitest";
import { VEHICLES } from "../../../src/car/spec";
import { distanceToCar, ENTER_DISTANCE, exitPlacement } from "../../../src/game/mode";
import { stepAside } from "../../../src/game/vehicleChoice";
import { RADIUS } from "../../../src/game/walker";
import { createFooting, type Footing } from "../../../src/game/walkerPlace";
import { DOOR_REACH, readDoors, type HouseDoor } from "../../../src/inside/doors";
import type { Place, Spot } from "../../../src/missions/places";
import { createClosedPaths } from "../../../src/npc/dogWalkers";
import { BIG_HEIGHT } from "../../../src/pogo/physics";
import { barrierPieces, pointOn, type BarrierPiece } from "../../../src/street/barriers";
import { createFenceBetween, type FenceBetween } from "../../../src/street/fenceBetween";
import type { BarrierRecord } from "../../../src/street/furniture";
import { loadHouses } from "../inside/houses";
import { loadRealWorld } from "../police/realWorld";
import { worldJson } from "../worldFile";

/** Side of a square of the search (m), and the state of one. */
const SQUARE = 0.5;
const [FREE, SHUT, REACHED] = [0, 1, 2];
type Line = readonly [ax: number, az: number, bx: number, bz: number];

/** The squares of the whole map that somebody reaches on foot from `from` without crossing a line. */
function search(lines: readonly Line[], from: Spot) {
  const xs = lines.flatMap(([a, , b]) => [a, b]);
  const zs = lines.flatMap(([, a, , b]) => [a, b]);
  const least = (all: readonly number[]) => all.reduce((a, b) => Math.min(a, b)) - 20;
  const most = (all: readonly number[]) => all.reduce((a, b) => Math.max(a, b)) + 20;
  const [x0, z0] = [least(xs), least(zs)];
  const columns = Math.ceil((most(xs) - x0) / SQUARE);
  const rows = Math.ceil((most(zs) - z0) / SQUARE);
  const squares = new Uint8Array(columns * rows);
  const column = (x: number) => Math.round((x - x0) / SQUARE);
  const row = (z: number) => Math.round((z - z0) / SQUARE);
  const at = (x: number, z: number) => column(x) * rows + row(z);
  const spotOf = (square: number): Spot => ({
    x: x0 + Math.floor(square / rows) * SQUARE,
    z: z0 + (square % rows) * SQUARE,
  });
  for (const [ax, az, bx, bz] of lines) {
    const [dx, dz] = [bx - ax, bz - az];
    const long = dx * dx + dz * dz || 1;
    for (let i = column(Math.min(ax, bx)) - 1; i <= column(Math.max(ax, bx)) + 1; i++) {
      for (let j = row(Math.min(az, bz)) - 1; j <= row(Math.max(az, bz)) + 1; j++) {
        const [x, z] = [x0 + i * SQUARE - ax, z0 + j * SQUARE - az];
        const t = Math.min(1, Math.max(0, (x * dx + z * dz) / long));
        if (Math.hypot(x - t * dx, z - t * dz) < RADIUS) squares[i * rows + j] = SHUT;
      }
    }
  }
  const open = [at(from.x, from.z)];
  squares[open[0] as number] = REACHED;
  for (let square = open.pop(); square !== undefined; square = open.pop()) {
    for (const next of [square - rows, square + rows, square - 1, square + 1]) {
      if (squares[next] !== FREE) continue;
      squares[next] = REACHED;
      open.push(next);
    }
  }
  return {
    squares,
    spotOf,
    /** True when somebody reaches a place within `reach` metres that `counts`. */
    isNear({ x, z }: Spot, reach: number, counts: (spot: Spot) => boolean = () => true) {
      const wide = Math.ceil(reach / SQUARE);
      for (let i = column(x) - wide; i <= column(x) + wide; i++) {
        for (let j = row(z) - wide; j <= row(z) + wide; j++) {
          if (squares[i * rows + j] !== REACHED) continue;
          const spot = spotOf(i * rows + j);
          if (Math.hypot(spot.x - x, spot.z - z) <= reach && counts(spot)) return true;
        }
      }
      return false;
    },
  };
}

/** The place so many metres along a mapped line, and the direction of the line there. */
function gateAt(p: BarrierRecord["p"], along: number) {
  let left = along;
  for (const [i, [bx, bz]] of p.entries()) {
    const [ax, az] = p[i - 1] ?? [bx, bz];
    const length = Math.hypot(bx - ax, bz - az);
    const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
    if (length > 0 && left <= length) return { x: ax + left * ux, z: az + left * uz, ux, uz };
    left -= length;
  }
  throw new Error("the gate is past the end of its line");
}

let world: ReturnType<typeof loadRealWorld>;
let places: readonly Place[];
let doors: readonly HouseDoor[];
let pieces: readonly BarrierPiece[];
let overFence: (a: Spot, b: Spot) => boolean;
let fenceBetween: FenceBetween;
let footing: Footing;
let home: Spot;
/** What somebody reaches on foot, with the fences and as if there were none. */
let now: ReturnType<typeof search>;
let without: ReturnType<typeof search>;

beforeAll(async () => {
  world = loadRealWorld();
  const { street, rings, breakables, collider, contains } = world;
  const houses = await loadHouses();
  places = houses.places;
  doors = readDoors(houses.mesh);
  const { spawn } = worldJson("manifest.json") as { spawn: { player: number[] } };
  home = { x: spawn.player[0] as number, z: spawn.player[2] as number };
  pieces = barrierPieces({ hedges: [], fences: street.fences }).filter((one) => one.halfWidth);
  fenceBetween = createFenceBetween(street, () => []);
  overFence = (a, b) => fenceBetween(a.x, a.z, b.x, b.z, "standing", "fence");
  const { fencesNear, railings } = breakables;
  footing = createFooting({ collider, contains, fencesNear, railings });
  const walls = rings.flatMap((ring) =>
    ring.map(({ x, z }, i): Line => {
      const next = ring[(i + 1) % ring.length] ?? { x, z };
      return [x, z, next.x, next.z];
    }),
  );
  without = search(walls, home);
  now = search([...walls, ...pieces.map(({ a, b }): Line => [...a, ...b])], home);
}, 300_000);

describe("on foot from the start of the game (REQ-018, CR-09)", () => {
  it("every shop, school and errand stop is reached", () => {
    expect(places.length).toBeGreaterThan(40);
    expect(places.filter(({ visit }) => !now.isNear(visit, 1)).map(({ name }) => name)).toEqual([]);
    const schools = places.filter(({ kind }) => kind === "school");
    expect(schools).toHaveLength(3);
    // The entrance itself, too.
    expect(schools.filter(({ sign }) => !now.isNear(sign, 1.5))).toEqual([]);
  });

  it("every door that opened without the fences still opens", () => {
    const opens = (door: HouseDoor) => (spot: Spot) =>
      (door.x - spot.x) * Math.sin(door.heading) + (door.z - spot.z) * Math.cos(door.heading) > 0;
    const before = doors.filter((door) => without.isNear(door, DOOR_REACH, opens(door)));
    expect(before.length).toBeGreaterThan(15_000);
    expect(before.filter((door) => !now.isNear(door, DOOR_REACH, opens(door)))).toEqual([]);
    // The map has a fence 0.24 m and 0.32 m before the wall of two houses: these open across it.
    const across = before.filter(
      (door) =>
        !now.isNear(door, DOOR_REACH, (spot) => opens(door)(spot) && !overFence(spot, door)),
    );
    expect(across.map(({ building }) => building)).toEqual([15345767, 16420045]);
  });

  it("both sides of every open gate are reached", () => {
    const gates = world.street.fences.flatMap(({ p, gates: all = [] }) =>
      all.map(([along]) => gateAt(p, along)),
    );
    expect(gates).toHaveLength(30);
    // In the middle and 1 m before and behind it.
    const shut = gates.filter(({ x, z, ux, uz }) =>
      [-1, 0, 1].some((away) => !now.isNear({ x: x - away * uz, z: z + away * ux }, 0.5)),
    );
    expect(shut).toEqual([]);
  });

  it(
    "nothing is closed off but one yard, whose fence the pogo stick clears",
    { timeout: 30_000 },
    () => {
      const { squares: before } = without;
      expect(now.squares).toHaveLength(before.length);
      const spots: Spot[] = [];
      for (let square = 0; square < now.squares.length; square++) {
        if (now.squares[square] === FREE && before[square] === REACHED)
          spots.push(now.spotOf(square));
      }
      const yard = spots.filter(({ x, z }) => Math.hypot(x + 1028, z - 1283) < 100);
      expect(yard.length * SQUARE ** 2).toBeCloseTo(1432, -2);
      // The rest are corners of a few squares between fences and houses.
      expect((spots.length - yard.length) * SQUARE ** 2).toBeLessThan(10);
      const names = new Set(spots.map(({ x, z }) => `${x},${z}`));
      const isClosed = ({ x, z }: Spot) => names.has(`${x},${z}`);
      const around = pieces.filter((piece) =>
        Array.from({ length: Math.ceil(piece.length) + 1 }, (_, along) =>
          pointOn(piece, along),
        ).some(([x, z]) => without.isNear({ x, z }, 1.5, isClosed)),
      );
      expect(around.length).toBeGreaterThan(0);
      expect(Math.max(...around.map(({ height }) => height))).toBeLessThan(BIG_HEIGHT);
    },
  );
});

describe("where the player is put on the shipped map", () => {
  it("is beside every vehicle at its start place, on the side of the start", () => {
    const [x = NaN, , z = NaN] = world.carSpawn;
    const car = { x, z, heading: (worldJson("manifest.json") as Start).spawn.car[3] };
    for (const spec of VEHICLES) {
      const isFree = footing.canReach(car);
      const spot = stepAside(home, car, spec, RADIUS, isFree, ENTER_DISTANCE);
      expect(spot, spec.id).toBeDefined();
      expect(now.isNear(spot as Spot, 0.5), spec.id).toBe(true);
      expect(distanceToCar(spot as Spot, car, spec)).toBeGreaterThanOrEqual(RADIUS);
      expect(exitPlacement(car, RADIUS, isFree, spec), spec.id).toBeDefined();
    }
  });

  it("is never across or in a fence for a vehicle that stands beside one", () => {
    let [exits, turned] = [0, 0];
    for (const piece of pieces) {
      const [ux, uz] = [
        (piece.b[0] - piece.a[0]) / piece.length,
        (piece.b[1] - piece.a[1]) / piece.length,
      ];
      const [px, pz] = pointOn(piece, piece.length / 2);
      for (const spec of VEHICLES) {
        for (const side of [-1, 1]) {
          const off = side * (spec.width / 2 + 0.1);
          const heading = Math.atan2(ux, uz) + (side > 0 ? 0 : Math.PI);
          for (const turn of [0, Math.PI]) {
            const car = { x: px + off * uz, z: pz - off * ux, heading: heading + turn };
            const spot = exitPlacement(car, RADIUS, footing.canReach(car), spec);
            if (!spot) continue;
            exits++;
            if (overFence(car, spot)) throw new Error(`across the fence at ${px}, ${pz}`);
            expect(world.breakables.fencesNear(spot.x, spot.z, RADIUS)).toEqual([]);
            const first = exitPlacement(car, RADIUS, () => true, spec) as Spot;
            if (first.x !== spot.x || first.z !== spot.z) turned++;
          }
        }
      }
    }
    expect(exits).toBeGreaterThan(5_000);
    // Beside a fence every other vehicle has its door on the wrong side.
    expect(turned).toBeGreaterThan(1_000);
  });
});

describe("the paths of the people on the shipped map", () => {
  it("few are closed, and only two lead through a fence", () => {
    const { walk } = world.graph;
    const closed = createClosedPaths(walk, fenceBetween);
    const shut = walk.edges.flatMap((edge, i) => (closed(i, false) ? [{ ...edge, i }] : []));
    expect(shut).toHaveLength(23);
    // Every crossing of a street stays open.
    expect(shut.filter(({ crossing }) => crossing)).toEqual([]);
    const spot = (vertex: number) => ({
      x: walk.xs[vertex] as number,
      z: walk.zs[vertex] as number,
    });
    const through = shut.filter(({ a, b }) => overFence(spot(a), spot(b)));
    expect(through.map(({ i }) => i)).toEqual([7202, 11600]);
  });
});

interface Start {
  readonly spawn: { readonly car: readonly [number, number, number, number] };
}
