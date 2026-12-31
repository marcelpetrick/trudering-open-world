// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: each kind of obstacle on both sides of its limit, a stretch of a fence, and what is
// free after a break. The houses hold at 200 km/h.
import { describe, expect, it } from "vitest";
import { collideCar, createCarCollisionGrid, withPosts } from "../../../src/car/collision";
import { buggy, CAR_LENGTH, redHatchback, tank } from "../../../src/car/spec";
import { createBreakables, type Hitter } from "../../../src/street/breakables";
import { circleOutOfBox } from "../../../src/cars/collision";
import { clearOfWalls } from "../../../src/police/space";
import { emptyStreetLife, type StreetLifeData } from "../../../src/street/furniture";
import type { BreakKind } from "../../../src/street/breakRules";

const { mass, width } = redHatchback;
const flat = () => 0;
const stop = { shelter: false, bench: false, bin: false };

/** One obstacle of each kind around (0, 0), which a car from the south hits square. */
const street: Partial<Record<BreakKind, Partial<StreetLifeData>>> = {
  fence: {
    fences: [
      {
        p: [
          [-20, 0],
          [20, 0],
        ],
        h: 1,
      },
    ],
  },
  hedge: {
    hedges: [
      {
        p: [
          [-20, 0],
          [20, 0],
        ],
        h: 1.2,
      },
    ],
  },
  bench: { benches: [[0, 0]] },
  bin: { bins: [[0, 0]] },
  busShelter: { busStops: [{ x: 0, z: 0, heading: Math.PI / 2, ...stop, shelter: true }] },
  bikeStand: { bikeStands: [[0, 0, 0]] },
  postBox: { postBoxes: [[0, 0, 0]] },
  camera: {
    speedTraps: [{ x: 9, z: 9, heading: 0, limit: 50, reach: 5, camera: [0, 0] }],
  },
  play: { play: [[0, 0, 0, "beam"]] },
  mat: { play: [[0, 0, 0, "matWhite"]] },
};
const LIMITS: readonly (readonly [BreakKind, number])[] = [
  ["fence", 2],
  ["hedge", 2],
  ["bench", 15],
  ["bin", 10],
  ["busShelter", 35],
  ["bikeStand", 25],
  ["postBox", 25],
  ["camera", 35],
  ["play", 35],
  ["mat", 10],
  ["smallTree", 35],
  ["bigTree", 50],
];

function world(kind: BreakKind) {
  const trees =
    kind === "smallTree"
      ? [{ x: 0, z: 0, height: 8.9 }]
      : kind === "bigTree"
        ? [{ x: 0, z: 0, height: 9 }]
        : [];
  const trunks = trees.map(({ x, z }) => ({ x, z, radius: 0.25 }));
  return createBreakables({
    grid: createCarCollisionGrid([], trunks),
    street: { ...emptyStreetLife(), ...street[kind] },
    trees,
    groundAt: flat,
  });
}

/** Drives square at (x, 0) from the south at `kmh` and strikes what the car meets first. */
function hit(field: ReturnType<typeof world>, kmh: number, x = 0, heavy = mass) {
  const speed = kmh / 3.6;
  const from = { x, z: -4, heading: 0, speed, steerAngle: 0 };
  const result = collideCar(field.grid, from, { ...from, z: 4 });
  if (!result.contact) return { result, done: undefined };
  const car: Hitter = { ...result.car, speed, mass: heavy, width };
  return { result, done: field.strike(result.obstacle, result.contact, car) };
}
const free = (field: ReturnType<typeof world>, x = 0) => {
  const from = { x, z: -4, heading: 0, speed: 5, steerAngle: 0 };
  return collideCar(field.grid, from, { ...from, z: 4 }).contact === undefined;
};

describe("REQ-059 every kind on both sides of its limit", () => {
  it.each(LIMITS)("%s holds below %d km/h and gives way from there", (kind, kmh) => {
    const field = world(kind);
    const soft = hit(field, kmh - 0.05);
    expect(soft.result.contact).toBeDefined();
    expect(soft.done).toBeUndefined();
    expect(free(field)).toBe(false);
    expect(field.breaks).toEqual([]);

    const hard = hit(field, kmh);
    expect(hard.done).toMatchObject({ kind, travel: [0, 1] });
    expect(hard.done?.speed).toBeCloseTo(kmh / 3.6, 9);
    expect(free(field)).toBe(true);
    expect(field.breaks).toEqual([hard.done]);
  });

  // Only traffic, parked cars ("building" at their outline) and posts count (REQ-051, main.ts).
  it.each(LIMITS)("a broken %s never counts for a police chase", (kind) => {
    const { contact } = hit(world(kind), 100).result;
    expect(["fence", "tree"]).toContain(contact?.kind);
  });

  it("breaks a big tree from 7.3 km/h with the tank, and not at 64 with the buggy (REQ-058)", () => {
    expect(hit(world("bigTree"), 7.3, 0, tank.mass).done?.keep).toBeGreaterThan(0.94);
    expect(hit(world("bigTree"), 7.2, 0, tank.mass).done).toBeUndefined();
    expect(hit(world("bigTree"), 64, 0, buggy.mass).done).toBeUndefined();
  });

  it("judges the second obstacle of a step by the speed before the first", () => {
    const strike = (earlier: number) => {
      const field = world("bench");
      const from = { x: 0, z: -4, heading: 0, speed: 14.5 / 3.6, steerAngle: 0 };
      const { contact, obstacle, car } = collideCar(field.grid, from, { ...from, z: 4 });
      if (!contact) throw new Error("The car must meet the bench");
      return field.strike(obstacle, contact, { ...car, speed: from.speed, mass, width }, earlier);
    };
    expect(strike(1)).toBeUndefined();
    expect(strike(0.95)).toMatchObject({ kind: "bench" });
  });
});

describe("CR-09 an open gate", () => {
  it("lets a car through, and beside it the fence and its open leaves stop the car", () => {
    const [fence] = street.fence?.fences ?? [];
    if (!fence) throw new Error("The street needs a fence");
    const field = createBreakables({
      grid: createCarCollisionGrid([]),
      street: { ...emptyStreetLife(), fences: [{ ...fence, gates: [[20, 3, 1]] }] },
      trees: [],
      groundAt: flat,
    });
    expect(free(field)).toBe(true);
    // The leaves stand at x = -1.5 and 1.5, from the line to z = -1.5.
    expect(free(field, 0.65)).toBe(false);
    expect(hit(field, 1.9, 8)).toMatchObject({ result: { contact: {} }, done: undefined });
    const leaf = hit(field, 40, 1.5);
    expect(leaf.done?.barrier?.from[1]).toBeCloseTo(0, 9);
    expect(leaf.done?.barrier?.to[1]).toBeCloseTo(-1.5, 9);
    // The fence beside the gate still stands.
    expect(free(field, 8)).toBe(false);
  });
});

describe("REQ-067 the railing of a bridge", () => {
  it("stops a walker until a car has torn it open; the other fences have a list of their own", () => {
    const p = [
      [-20, 0],
      [20, 0],
    ] as const;
    const railing = { p, h: 1.1, look: "mesh", rail: true } as const;
    const field = createBreakables({
      grid: createCarCollisionGrid([], []),
      street: { ...emptyStreetLife(), fences: [{ p, h: 1.1, look: "mesh" }, railing] },
      trees: [],
      groundAt: flat,
    });
    const passes = (x: number) =>
      field.standingCars().every((box) => !circleOutOfBox(x, 0.1, 0.3, box));
    expect(field.standingCars()).toHaveLength(1);
    expect([-19.9, 0, 19.9].map(passes)).toEqual([false, false, false]);
    expect(passes(20.5)).toBe(true);
    // The first fence lies at the same place, so the car needs two hits. The railing holds at 14 km/h,
    // also right after that fence was torn and for a car that pushes on.
    expect(hit(field, 14).done).toMatchObject({ kind: "fence" });
    for (let step = 0; step < 60; step++) expect(hit(field, 14).done).toBeUndefined();
    const { kind, keep } = hit(field, 60).done ?? {};
    expect([kind, keep?.toFixed(6)]).toEqual(["fence", "0.950000"]);
    expect(free(field)).toBe(true);
    expect([-10, 0, 10].map(passes)).toEqual([false, true, false]);
  });
});

describe("CR-09 the fences near a walker", () => {
  const fence = (z: number, h = 1.1, rail = false) => {
    const p = [
      [-20, z],
      [20, z],
    ] as const;
    return { p, h, look: "mesh", rail } as const;
  };
  const field = () =>
    createBreakables({
      grid: createCarCollisionGrid([], []),
      street: {
        ...emptyStreetLife(),
        fences: [fence(0), fence(3, 2), fence(6, 1.1, true), fence(9, 0.19)],
        hedges: [fence(1)],
      },
      trees: [],
      groundAt: flat,
    });
  const heights = (near: readonly { readonly height: number }[]) =>
    near.map(({ height }) => height).sort();

  it("are the ones within reach, each once: no railing, no hedge and nothing low", () => {
    const { fencesNear } = field();
    const [one] = fencesNear(1, -0.5, 0.6);
    expect(one).toMatchObject({ x: 0, z: 0, halfLength: 20, halfWidth: 0, height: 1.1 });
    expect(fencesNear(1, -0.5, 0.5)).toEqual([]);
    expect(heights(fencesNear(1, 1.5, 1.6))).toEqual([1.1, 2]);
    expect(heights(fencesNear(1, 6, 4))).toEqual([2]);
    // Over many cells of the grid, and past the end of the lines.
    expect(heights(fencesNear(0, 0, 40))).toEqual([1.1, 2]);
    expect(fencesNear(20.5, 0, 0.6)).toHaveLength(1);
    expect(fencesNear(20.7, 0, 0.6)).toEqual([]);
  });

  it("are the rests of a fence that a car has torn", () => {
    const torn = field();
    hit(torn, 60);
    expect(torn.fencesNear(0, 0, 0.5)).toEqual([]);
    expect(torn.fencesNear(0, 0, 2.5)).toHaveLength(2);
    expect(torn.fencesNear(10, 0, 0.5)).toHaveLength(1);
  });
});

describe("REQ-059 what holds", () => {
  it("stays as it is when something is taken out where the grid is empty", () => {
    const field = world("fence");
    const far = { bounds: { minX: 900, minZ: 900, maxX: 901, maxZ: 901 } };
    expect(field.drop(far)).toBeUndefined();
    expect(free(field)).toBe(false);
  });

  const house = [
    [-20, 0],
    [20, 0],
    [20, 9],
    [-20, 9],
  ] as const;
  it("no house, garage or post breaks here, not even at 200 km/h with a tank", () => {
    const grid = withPosts(createCarCollisionGrid([house]), [{ x: 40, z: 0, radius: 0.07 }]);
    const field = createBreakables({ grid, street: emptyStreetLife(), trees: [], groundAt: flat });
    for (const x of [0, 40]) {
      expect(hit(field, 200, x, tank.mass).result.contact).toBeDefined();
      expect(hit(field, 200, x, tank.mass).done).toBeUndefined();
      expect(free(field, x)).toBe(false);
    }
    // A post leaves the grid by its own rules (REQ-041), and the rest stays.
    field.dropPost(40, 0);
    expect(free(field, 40)).toBe(true);
    expect(free(field, 0)).toBe(false);
  });

  it("knows what gives way, and takes out what the tank rolled over in a new grid (REQ-058)", () => {
    const item = (field: ReturnType<typeof world>) => {
      const from = { x: 0, z: -4, heading: 0, speed: 5, steerAngle: 0 };
      return collideCar(field.grid, from, { ...from, z: 4 }).obstacle ?? {};
    };
    for (const [kind] of LIMITS) {
      const field = world(kind);
      expect(field.gives(item(field))).toBe(true);
    }
    const posts = withPosts(createCarCollisionGrid([house]), [{ x: 0, z: -2, radius: 0.07 }]);
    const field = createBreakables({
      grid: posts,
      street: emptyStreetLife(),
      trees: [],
      groundAt: flat,
    });
    const post = item(field);
    const { grid } = field;
    expect(field.gives(post)).toBe(false);
    field.drop(post);
    expect(field.grid).not.toBe(grid);
    // The house behind the post is next, and it does not give way either.
    expect(item(field)).not.toBe(post);
    expect(field.gives(item(field))).toBe(false);
  });

  it("a trunk that is not in the list of trees holds", () => {
    const grid = createCarCollisionGrid([], [{ x: 0, z: 0, radius: 0.25 }]);
    const field = createBreakables({ grid, street: emptyStreetLife(), trees: [], groundAt: flat });
    expect(hit(field, 200).done).toBeUndefined();
  });

  it("barriers under 0.2 m do not stop a car", () => {
    const low = {
      ...emptyStreetLife(),
      hedges: [
        {
          p: [
            [-5, 0],
            [5, 0],
          ] as const,
          h: 0.1,
        },
      ],
    };
    const field = createBreakables({
      grid: createCarCollisionGrid([]),
      street: low,
      trees: [],
      groundAt: flat,
    });
    expect(free(field)).toBe(true);
  });
});

describe("REQ-059 a stretch of a fence", () => {
  it("opens 2.6 m where it is hit; the rest stands and breaks on its own", () => {
    const field = world("fence");
    const first = hit(field, 50);
    expect(first.done?.barrier?.ref).toBe(0);
    expect(first.done?.barrier?.from[0]).toBeCloseTo(-1.3, 9);
    expect(first.done?.barrier?.to[0]).toBeCloseTo(1.3, 9);
    expect(first.done?.barrier?.standing.flat().map((m) => +m.toFixed(9))).toEqual([
      0, 18.7, 21.3, 40,
    ]);
    expect([0, 0.2, 3, -3, 15].map((x) => free(field, x))).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    const second = hit(field, 50, 10);
    expect(second.done?.barrier?.standing).toHaveLength(3);
    // Right at the edge the stretch opens to its end, without a stump.
    const third = hit(field, 50, -2.5);
    expect(third.done?.barrier?.standing).toHaveLength(3);
    expect(third.done?.barrier?.to[0]).toBeCloseTo(-1.3, 9);
    expect([-2.5, -1, 0, 10].every((x) => free(field, x))).toBe(true);
    expect([-6, 5, 15].some((x) => free(field, x))).toBe(false);
  });

  it("leaves a gap that the police car sees too, although it has looked there before", () => {
    const field = world("fence");
    const across = { x: 0, z: 0, heading: 0 };
    expect(clearOfWalls(field.grid, across, 0)).toBe(false);
    hit(field, 50);
    expect(clearOfWalls(field.grid, across, 0)).toBe(true);
    expect(clearOfWalls(field.grid, { ...across, x: 8 }, 0)).toBe(false);
  });

  it("falls as a whole when it is short", () => {
    const short = {
      ...emptyStreetLife(),
      fences: [
        {
          p: [
            [-1, 0],
            [1, 0],
          ] as const,
          h: 1,
        },
      ],
    };
    const field = createBreakables({
      grid: createCarCollisionGrid([]),
      street: short,
      trees: [],
      groundAt: flat,
    });
    expect(hit(field, 50).done?.barrier).toEqual({
      ref: 0,
      from: [-1, 0],
      to: [1, 0],
      standing: [],
    });
  });

  it.each([
    ["fence", {}, 3],
    ["railing", { rail: true }, 1],
  ] as const)("scratches the car once along one %s, and again after a while", (_, more, clear) => {
    const [fence] = street.fence?.fences ?? [];
    if (!fence) throw new Error("The street needs a fence");
    const field = createBreakables({
      grid: createCarCollisionGrid([]),
      street: { ...emptyStreetLife(), fences: [{ ...fence, ...more }] },
      trees: [],
      groundAt: flat,
    });
    const impact = (x: number) => hit(field, 50, x).done?.impact;
    expect(impact(-10)).toBeGreaterThan(0);
    expect(impact(-5)).toBe(0);
    field.step(clear - 0.01);
    expect(impact(0)).toBe(0);
    field.step(clear);
    expect(impact(5)).toBeGreaterThan(0);
  });

  it("a line that was just torn gives way at any speed for 3 s and costs no speed", () => {
    const again = (kind: "hedge" | "fence", seconds: number, heavy = mass) => {
      const field = world(kind);
      expect(hit(field, 50, -10).done?.keep).toBeLessThan(1);
      field.step(seconds);
      return hit(field, 1, 5, heavy).done;
    };
    for (const kind of ["hedge", "fence"] as const) {
      expect(again(kind, 2.99)).toMatchObject({ kind, keep: 1, impact: 0 });
      expect(again(kind, 3)).toBeUndefined();
    }
    // A bicycle follows a car through a hedge, but not through a fence.
    expect(again("hedge", 0, 90)).toMatchObject({ kind: "hedge", keep: 1 });
    expect(again("fence", 0, 90)).toBeUndefined();
  });

  it.each(["hedge", "fence"] as const)("a %s gives way to a push of 3 steps in a row", (kind) => {
    const field = world(kind);
    const push = (steps: number, kmh = 0.3) =>
      Array.from({ length: steps }, () => {
        field.step(1 / 60);
        return hit(field, kmh).done !== undefined;
      });
    expect(push(2)).toEqual([false, false]);
    // A pause begins the push anew, and a touch without any speed into it is none.
    field.step(0.2);
    expect(push(2)).not.toContain(true);
    expect(push(3, 0)).not.toContain(true);
    expect(push(1)).toEqual([true]);
    expect(field.breaks).toHaveLength(1);
  });

  it("the hedge next to a torn one still holds a slow car", () => {
    const line = (z: number) => ({
      p: [
        [-20, z],
        [20, z],
      ] as const,
      h: 1.2,
    });
    const field = createBreakables({
      grid: createCarCollisionGrid([]),
      street: { ...emptyStreetLife(), hedges: [line(0), line(6)] },
      trees: [],
      groundAt: flat,
    });
    expect(hit(field, 10).done).toMatchObject({ kind: "hedge" });
    const from = { x: 0, z: 2, heading: 0, speed: 0.5, steerAngle: 0 };
    const { contact, obstacle, car } = collideCar(field.grid, from, { ...from, z: 8 });
    if (!contact) throw new Error("The car must meet the second hedge");
    expect(field.strike(obstacle, contact, { ...car, speed: 0.5, mass, width })).toBeUndefined();
  });

  describe("CR-14 a fence beside a hedge", () => {
    const line = (...p: [number, number][]) => ({ p, h: 1.2 });
    const HEDGE = line([-20, 0], [20, 0]);
    const garden = (fence: ReturnType<typeof line>, hedge = HEDGE) =>
      createBreakables({
        grid: createCarCollisionGrid([]),
        street: { ...emptyStreetLife(), hedges: [hedge], fences: [fence] },
        trees: [],
        groundAt: flat,
      });
    /** Drives north through everything at x, as the game does; what broke and where the car stops. */
    function cross(field: ReturnType<typeof garden>, kmh = 10, x = 0, heavy = mass) {
      const kinds: BreakKind[] = [];
      let speed = kmh / 3.6;
      let z = -6;
      for (;;) {
        const from = { x, z, heading: 0, speed, steerAngle: 0 };
        const { contact, obstacle, car } = collideCar(field.grid, from, { ...from, z: 6 });
        if (!contact) return { kinds, passes: true };
        const done = field.strike(obstacle, contact, { ...car, speed, mass: heavy, width });
        if (!done) return { kinds, passes: false };
        kinds.push(done.kind);
        speed *= done.keep;
        z = car.z;
      }
    }

    it.each([
      ["behind", 1.49, ["hedge", "fence"]],
      ["before", -1.49, ["fence", "hedge"]],
    ] as const)("%s the hedge gives way with it from 2 km/h", (_side, z, kinds) => {
      const fence = line([-20, z], [20, z]);
      expect(cross(garden(fence))).toEqual({ kinds, passes: true });
      expect(cross(garden(fence), 2)).toEqual({ kinds, passes: true });
      expect(cross(garden(fence), 1.9)).toEqual({ kinds: [], passes: false });
      // The fence stops a bicycle, also beside a hedge that it has torn.
      const before = kinds[0] === "hedge" ? ["hedge"] : [];
      expect(cross(garden(fence), 14, 0, 90)).toEqual({ kinds: before, passes: false });
    });

    it("costs speed only once, whichever comes first", () => {
      const keeps = (fence: ReturnType<typeof line>, x = 0, hedge = HEDGE) => {
        const field = garden(fence, hedge);
        cross(field, 50, x);
        return field.breaks.map(({ keep }) => +keep.toFixed(2));
      };
      for (const z of [1.49, -1.49]) expect(keeps(line([-20, z], [20, z]))).toEqual([0.97, 1]);
      // Farther than 1.5 m from the hedge, across it, or past its end, the fence is a line of its own.
      expect(keeps(line([-20, 1.6], [20, 1.6]))).toEqual([0.97, 0.97]);
      expect(keeps(line([-1.2, 1.2], [1.2, 3.6]))).toEqual([0.97, 0.97]);
      expect(keeps(line([-20, 1], [40, 1]), 30)).toEqual([0.97]);
      // A hedge that is too low to stop a car is none.
      expect(keeps(line([-20, 1], [20, 1]), 0, { ...HEDGE, h: 0.1 })).toEqual([0.97]);
    });
  });

  it("scratches the car at each mapped line, but once at the corner of one line", () => {
    const line = (...p: [number, number][]) => ({ p, h: 1 });
    const impacts = (street: Partial<StreetLifeData>) => {
      const field = createBreakables({
        grid: createCarCollisionGrid([]),
        street: { ...emptyStreetLife(), ...street },
        trees: [],
        groundAt: flat,
      });
      return [0, 6].map((z) => {
        const from = { x: 0, z: z - 4, heading: 0, speed: 100 / 3.6, steerAngle: 0 };
        const { contact, obstacle, car } = collideCar(field.grid, from, { ...from, z });
        if (!contact) throw new Error("The car must meet the line");
        const done = field.strike(obstacle, contact, { ...car, speed: from.speed, mass, width });
        return done?.impact ?? NaN;
      });
    };
    const [near, far] = [line([-9, 0], [9, 0]), line([-9, 6], [9, 6])];
    const scratch = 7 / 3.6;
    expect(impacts({ fences: [near, far] })).toEqual([scratch, scratch]);
    // A hedge costs none.
    expect(impacts({ hedges: [near], fences: [far] })).toEqual([0, scratch]);
    // One fence around a corner: the second side is the same line.
    expect(impacts({ fences: [line([-9, 0], [9, 0], [9, 6], [-9, 6])] })).toEqual([scratch, 0]);
  });

  it("falls as a whole up to the longest opening and a short rest on each side", () => {
    // At 15 degrees the opening is 3.5 m, its longest; rests under 0.5 m fall too.
    const left = (length: number) => {
      const field = createBreakables({
        grid: createCarCollisionGrid([]),
        street: {
          ...emptyStreetLife(),
          hedges: [
            {
              p: [
                [0, 0],
                [length, 0],
              ] as const,
              h: 1.2,
            },
          ],
        },
        trees: [],
        groundAt: flat,
      });
      const [item] = [...field.grid.cells.values()].flat();
      if (!item) throw new Error("The hedge must be in the grid");
      const middle = length / 2;
      const contact = { kind: "fence", point: [middle, -0.4], normal: [0, -1] } as const;
      const heading = (75 * Math.PI) / 180;
      const car = { x: middle, z: 0, heading, speed: 20, mass, width };
      return field.strike(item, { ...contact, impactSpeed: 5.2 }, car)?.barrier?.standing;
    };
    expect(left(4.48)).toEqual([]);
    expect(left(4.52)).toHaveLength(2);
  });

  /** 1,001 lines of 10 m; a cut in the middle of each takes one of the 1,000 spare boxes. */
  const manyLines = (kind: "fences" | "hedges") => {
    const lines = Array.from({ length: 1001 }, (_, i) => ({
      p: [
        [i * 12, 0],
        [i * 12 + 10, 0],
      ] as const,
      h: 1,
    }));
    const field = createBreakables({
      grid: createCarCollisionGrid([]),
      street: { ...emptyStreetLife(), [kind]: lines },
      trees: [],
      groundAt: flat,
    });
    // Cuts straight at the obstacle that covers x; a full drive at each hedge would take seconds.
    const cut = (x: number) => {
      const near = field.grid.cells.get(`${Math.floor(x / field.grid.cellSize)},0`) ?? [];
      const item = near.find(({ bounds: b }) => b.minX < x && x < b.maxX && b.minZ < 0);
      if (!item) throw new Error("Nothing stands there");
      const contact = { kind: "fence", point: [x, -0.4], normal: [0, -1] } as const;
      const car = { x, z: -2.5, heading: 0, speed: 14, mass, width };
      return field.strike(item, { ...contact, impactSpeed: 14 }, car);
    };
    return { cut, cuts: lines.map((_, i) => cut(i * 12 + 5)) };
  };

  it("a piece that is gone for good gives its spare box back", () => {
    const { cut, cuts } = manyLines("fences");
    expect(cuts[1000]?.barrier?.standing).toHaveLength(1);
    expect(cut(1)?.barrier?.standing).toHaveLength(2);
    expect(cut(3)?.barrier?.standing).toHaveLength(1);
    // The rest of the last fence is 3.7 m long: a cut in its middle leaves two pieces now.
    const [[start, end] = [0, 0]] = cuts[1000]?.barrier?.standing ?? [];
    expect(cut(1000 * 12 + (start + end) / 2)?.barrier?.standing).toHaveLength(2);
  });

  it.each(["hedges", "fences"] as const)(
    "%s give way also without a spare box: then the shorter rest falls too",
    (kind) => {
      const { cut, cuts } = manyLines(kind);
      expect(cuts).not.toContain(undefined);
      expect(cuts[999]?.barrier?.standing).toHaveLength(2);
      const { from, to, standing } = cuts[1000]?.barrier ?? {};
      // Of the two halves of 3.7 m one stands, and the opening goes on to the end of the hedge.
      expect(standing?.map(([start, end]) => +(end - start).toFixed(6))).toEqual([3.7]);
      expect((to?.[0] ?? 0) - (from?.[0] ?? 0)).toBeCloseTo(6.3, 6);
      // Of two uneven rests, 0.5 and 0.6 m, the longer one stands.
      const [[start, end] = [0, 0], ...more] = cut(1000 * 12 + 1.8)?.barrier?.standing ?? [];
      expect([+start.toFixed(6), +end.toFixed(6), more]).toEqual([3.1, 3.7, []]);
    },
  );
});

describe("REQ-059 falling", () => {
  const settle = (field: ReturnType<typeof world>) => {
    let landed = 0;
    let steps = 0;
    for (; steps < 1200; steps++) {
      const step = field.step(1 / 60);
      landed += step.landed.length;
      if (step.moved.length === 0) break;
    }
    return { landed, seconds: steps / 60 };
  };

  it("a tree falls 50 degrees beside the way of the car, within 3 s, and lies there", () => {
    const field = world("bigTree");
    const tree = hit(field, 70).done?.fallen;
    expect(tree).toMatchObject({ kind: "bigTree", tree: 0, height: 9 });
    expect(tree?.state.toward[1]).toBeCloseTo(Math.cos((50 * Math.PI) / 180), 9);
    const { landed, seconds } = settle(field);
    expect(landed).toBeGreaterThan(0);
    expect(seconds).toBeLessThan(3);
    expect(tree?.state).toMatchObject({ tilt: Math.PI / 2, resting: true, slide: 0 });
    expect(tree?.lying).toBeCloseTo((85 * Math.PI) / 180, 9);
    expect(field.step(1 / 60)).toEqual({
      moved: [],
      leaning: [],
      landed: [],
      slid: [],
      knocks: [],
    });
  });

  it("furniture turns up to 25 degrees to the side of the car on which it stands", () => {
    const toward = (x: number) => hit(world("bin"), 90, x).done?.fallen?.state.toward ?? [0, 0];
    const degrees = ([x, z]: readonly [number, number]) => (Math.atan2(x, z) * 180) / Math.PI;
    expect(degrees(toward(0))).toBeCloseTo(0, 9);
    // The bin stands to the left (+x) or to the right of the middle of the car.
    expect(degrees(toward(-0.45))).toBeCloseTo(12.5, 9);
    expect(degrees(toward(0.45))).toBeCloseTo(-12.5, 9);
    expect(degrees(toward(0.89))).toBeGreaterThan(-25);
  });

  it.each([57, -57, 80])("follows the way of a car that slides at %d degrees", (degrees) => {
    // The heading turns away from the way of the car by the slip angle (see collideCar).
    const slipAngle = (degrees * Math.PI) / 180;
    const field = world("bin");
    const from = { x: 0, z: -4, heading: slipAngle, speed: 14, steerAngle: 0 };
    const { contact, obstacle, car } = collideCar(
      field.grid,
      from,
      { ...from, z: 4 },
      undefined,
      slipAngle,
    );
    if (!contact) throw new Error("The car must meet the bin");
    const tyres = { slipAngle } as NonNullable<Hitter["tyres"]>;
    const done = field.strike(obstacle, contact, { ...car, speed: 14, mass, width, tyres });
    expect(done?.travel[0]).toBeCloseTo(0, 9);
    expect(done?.travel[1]).toBeCloseTo(1, 9);
  });

  it("falls backwards when the car reverses into it", () => {
    const field = world("bin");
    const from = { x: 0, z: 4, heading: 0, speed: -4, steerAngle: 0 };
    const { contact, obstacle, car } = collideCar(field.grid, from, { ...from, z: -4 });
    if (!contact) throw new Error("The car must meet the bin");
    const done = field.strike(obstacle, contact, { ...car, speed: -4, mass, width });
    expect(done?.travel[1]).toBe(-1);
    expect(done?.fallen?.state.toward[1]).toBeCloseTo(-1, 9);
  });

  it("lies along a slope", () => {
    const slope = (_x: number, z: number) => -z * 0.1;
    const trees = [{ x: 0, z: 0, height: 10 }];
    const grid = createCarCollisionGrid([], [{ x: 0, z: 0, radius: 0.25 }]);
    const field = createBreakables({ grid, street: emptyStreetLife(), trees, groundAt: slope });
    expect(hit(field, 70).done?.fallen?.lying).toBeCloseTo(
      (85 * Math.PI) / 180 + Math.atan(0.1 * Math.cos((50 * Math.PI) / 180)),
      9,
    );
  });

  it("a trunk is in the way of people along its whole length, of the traffic on the street only", () => {
    const pieces = (onStreet: (x: number, z: number) => boolean) => {
      const trees = [{ x: 0, z: 0, height: 16 }];
      const grid = createCarCollisionGrid([], [{ x: 0, z: 0, radius: 0.25 }]);
      const street = emptyStreetLife();
      const field = createBreakables({ grid, street, trees, groundAt: flat, onStreet });
      hit(field, 70);
      settle(field);
      return field.lying();
    };
    const all = pieces(() => true);
    expect(all.length).toBeGreaterThan(4);
    expect(all.some(({ offStreet }) => offStreet)).toBe(false);
    const middle = all[2];
    if (!middle) throw new Error("no trunk");
    const reach = Math.hypot(middle.x, middle.z) + 0.1;
    const part = pieces((x, z) => Math.hypot(x, z) < reach);
    // The same pieces, and those beside the street carry a mark for the traffic.
    const place = ({ x, z }: { x: number; z: number }) => [x, z];
    expect(part.map(place)).toEqual(all.map(place));
    expect(part.map(({ offStreet }) => offStreet === true)).toEqual(all.map((_, i) => i > 2));
    expect(pieces(() => false).every(({ offStreet }) => offStreet)).toBe(true);
  });

  it("a car on the ground pushes a trunk away, and one in the air over it does not (REQ-067)", () => {
    const moved = (above?: number) => {
      const field = world("bigTree");
      const tree = hit(field, 70).done?.fallen;
      settle(field);
      if (!tree?.shift) throw new Error("no trunk");
      const { x, z, shift, state } = tree;
      const [dx, dz] = state.toward;
      for (let step = -20; step <= 20; step++)
        field.step(1 / 60, {
          x: x + shift[0] + 3 * dx + step * 0.4,
          z: z + shift[1] + 3 * dz,
          heading: Math.PI / 2,
          ...{ length: 4.1, width },
          ...(above !== undefined && { flight: { above } }),
        });
      return Math.hypot(tree.shift[0] - shift[0], tree.shift[1] - shift[1]);
    };
    expect(moved()).toBeGreaterThan(1);
    expect(moved(1.5)).toBe(moved());
    expect(moved(1.51)).toBe(0);
  });

  it("furniture slides on and lies flat", () => {
    const field = world("bench");
    const bench = hit(field, 40).done?.fallen;
    expect(bench).toMatchObject({ name: "bench:0", face: Math.PI / 2 });
    expect(bench).not.toHaveProperty("lying");
    settle(field);
    expect(bench?.state).toMatchObject({ tilt: Math.PI / 2, resting: true });
    expect(bench?.state.slide).toBeGreaterThan(0.5);
  });
});

it("stops the car at the outline of the furniture, not before", () => {
  const front = (kind: BreakKind) => hit(world(kind), 5).result.car.z + CAR_LENGTH / 2;
  expect(front("bench")).toBeCloseTo(-0.22, 4);
  expect(front("bin")).toBeCloseTo(-0.2, 4);
  expect(front("busShelter")).toBeCloseTo(0.26 - 0.66, 4);
  expect(front("bikeStand")).toBeCloseTo(-0.41, 4);
  expect(front("postBox")).toBeCloseTo(-0.26, 4);
  expect(front("camera")).toBeCloseTo(-0.08, 4);
});
