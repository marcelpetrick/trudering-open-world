// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092: what the fawns and the wolves do. Each row of the table of the states has a test.
import { describe, expect, it } from "vitest";
import { circleOutOfBox, type Box } from "../../../src/cars/collision";
import type { Collider } from "../../../src/game/collision";
import type { Danger } from "../../../src/game/dangers";
import { createRng } from "../../../src/rng";
import { createHerd, type Animal, type HerdOptions } from "../../../src/wildlife/herd";
import type { Home } from "../../../src/wildlife/homes";
import type { Places, Spot } from "../../../src/wildlife/places";
import { gaitOf } from "../../../src/wildlife/poses";
import { squareWood, trunksAt, woodOf } from "./woods";

type Kind = Home["kind"];
const STEP = 1 / 60;
/** Where the player is while they do not matter: near enough that all homes wake. */
const AWAY = { x: 0, z: 40 };
const unseen = () => false;
const wide = squareWood(1000);
const homeAt = (kind: Kind, ...spots: Spot[]): Home => ({ ...(spots[0] as Spot), kind, spots });
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const dangerAt = (
  kind: Danger["kind"],
  x: number,
  z: number,
  more: Partial<Danger> = {},
): Danger => {
  return { kind, x, z, vx: 0, vz: 0, ...more };
};
const carAt = (x: number, z: number, heading: number, speed: number): Danger & { box: Box } => ({
  ...{ kind: "vehicle", x, z, vx: speed * Math.sin(heading), vz: speed * Math.cos(heading) },
  box: { x, z, heading, halfLength: 2.1, halfWidth: 0.9 },
});
/** The angle between two directions (rad, 0 to π). */
const between = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

interface Woods {
  readonly places?: Places;
  readonly collider?: Collider;
  readonly options?: Partial<HerdOptions>;
}
function herdOf(
  homes: readonly Home[],
  { places = wide, collider = trunksAt(), options }: Woods = {},
) {
  const herd = createHerd(
    { places, homes, collider, groundAt: (x, z) => x / 100 + z / 50 },
    { seed: 1, ...options },
  );
  /** Lets them live for so many seconds, and calls `each` in between. */
  const live = (
    seconds: number,
    dangers: readonly Danger[] | (() => readonly Danger[]) = [],
    each: () => void = () => undefined,
    player: Spot | readonly Spot[] = AWAY,
    canSee: (x: number, z: number) => boolean = unseen,
  ) => {
    for (let step = 0; step < Math.round(seconds / STEP); step++) {
      herd.step(STEP, [player].flat(), typeof dangers === "function" ? dangers() : dangers, canSee);
      each();
    }
  };
  const states = () => herd.animals.map(({ state }) => state);
  return { herd, live, states };
}
const [HERE, BESIDE] = [
  { x: 0, z: 0 },
  { x: 2.5, z: 0 },
];

describe("REQ-092 who is awake", () => {
  const row = [100, 159, 161, 199].map((x) => homeAt("fawn", { x, z: 0 }));
  const awake = ({ herd }: ReturnType<typeof herdOf>) => herd.animals.map(({ x }) => Math.round(x));

  it("wakes the homes within 160 m, on a slow device within 110 m, the nearest first", () => {
    const [high, low] = [herdOf(row), herdOf(row, { options: { wake: 110 } })];
    high.live(STEP, [], undefined, HERE);
    low.live(STEP, [], undefined, HERE);
    expect(awake(high)).toEqual([100, 159]);
    expect(awake(low)).toEqual([100]);
    const [first] = high.herd.animals;
    expect(first).toMatchObject({ kind: "fawn", x: 100, y: 1, z: 0, state: "graze" });
  });

  it("wakes those near each of two players, and nobody sleeps while one is near (REQ-104)", () => {
    const pair = [
      { x: 0, z: 0 },
      { x: 1000, z: 0 },
    ];
    for (const players of [pair, pair.toReversed()]) {
      const world = herdOf([homeAt("fawn", { x: 100, z: 0 }), homeAt("fawn", { x: 1100, z: 0 })]);
      world.live(1, [], undefined, players);
      expect(awake(world).sort((a, b) => a - b)).toEqual([100, 1100]);
      // One of them goes: only the herd near them does so too.
      world.live(1, [], undefined, [{ x: 0, z: 0 }, AWAY]);
      expect(awake(world)).toEqual([100]);
      // Only the one who was put there fills the homes in view.
      const seen = () => true;
      world.live(
        1,
        [],
        undefined,
        [
          { x: 20, z: 0 },
          { x: 1090, z: 0 },
        ],
        seen,
      );
      expect(awake(world).sort((a, b) => a - b)).toEqual([100, 1100]);
    }
  });

  it("fills no home in view near a player who only walks, while the other one is put elsewhere", () => {
    const world = herdOf([homeAt("fawn", { x: 0, z: 100 })]);
    const seen = () => true;
    const go = (...players: Spot[]) => {
      world.live(0.5, [], undefined, players, seen);
      return world.herd.animals.length;
    };
    expect(go({ x: 0, z: -70 }, { x: 900, z: 0 })).toBe(0);
    expect(go({ x: 0, z: -30 }, { x: 900, z: 900 })).toBe(0);
    expect(go({ x: 0, z: 90 }, { x: 900, z: 900 })).toBe(1);
  });

  it("puts them to sleep beyond 200 m, and at home again", () => {
    const world = herdOf([homeAt("fawn", HERE, BESIDE)]);
    world.live(1, [dangerAt("walker", 5, 0)]);
    world.live(20);
    expect(apart(world.herd.animals[0] as Spot, HERE)).toBeGreaterThan(20);
    const [fawn] = world.herd.animals as readonly [Animal];
    world.live(1, [], undefined, { x: fawn.x, z: fawn.z + 199 });
    expect(world.herd.animals).toHaveLength(2);
    world.live(1, [], undefined, { x: fawn.x, z: fawn.z + 201 });
    expect(world.herd.animals).toHaveLength(0);
    world.live(0.3, [], undefined, AWAY);
    const [one, other] = world.herd.animals as readonly [Animal, Animal];
    expect(Math.max(apart(one, HERE), apart(other, BESIDE))).toBeLessThan(0.2);
  });

  it("wakes nobody in view nearer than 140 m, but at the start and after a jump", () => {
    const seen = () => true;
    const homes = [
      { x: 0, z: 0 },
      { x: 0, z: 500 },
    ].map((spot) => homeAt("fawn", spot));
    const world = herdOf(homes);
    const go = (player: Spot, canSee = seen) => {
      world.live(0.5, [], undefined, player, canSee);
      return world.herd.animals.length;
    };
    // The start: the first one is there at once. A jump of 480 m: so is the second one.
    expect(go({ x: 0, z: 30 })).toBe(1);
    expect(go({ x: 0, z: 510 })).toBe(1);
    expect(world.herd.animals[0]?.z).toBeCloseTo(500, 0);
    // Step by step out of reach of both, and back.
    for (let z = 510; z > 250; z -= 10) go({ x: 0, z });
    expect(go({ x: 0, z: 250 })).toBe(0);
    for (let z = 250; z > 162; z -= 10) go({ x: 0, z });
    expect(go({ x: 0, z: 139 })).toBe(0);
    expect(go({ x: 0, z: 141 })).toBe(1);
  });

  it("wakes them in view only out of view once the player is near", () => {
    const world = herdOf([homeAt("fawn", { x: 0, z: 0 })]);
    world.live(0.5, [], undefined, { x: 0, z: 165 });
    world.live(1, [], undefined, { x: 0, z: 135 }, () => true);
    expect(world.herd.animals).toHaveLength(0);
    world.live(1, [], undefined, { x: 0, z: 135 }, unseen);
    expect(world.herd.animals).toHaveLength(1);
  });

  /** Herds of three in a circle round the player, each a little farther away, then the wolves. */
  const crowd = [
    ...Array.from({ length: 12 }, (_, i) => {
      const [x, z] = [(100 + i) * Math.sin(i / 2), (100 + i) * Math.cos(i / 2)];
      return homeAt("fawn", { x, z }, { x: x + 2, z }, { x, z: z + 2 });
    }),
    ...[0, 2, 4].map((i) => homeAt("wolf", { x: 60 * Math.sin(i), z: 60 * Math.cos(i) })),
  ];
  const count = ({ herd }: ReturnType<typeof herdOf>) =>
    (["fawn", "wolf"] as const).map(
      (kind) => herd.animals.filter((one) => one.kind === kind).length,
    );

  it("has at most 24 fawns and 2 wolves awake, so 26 animals are drawn", () => {
    const world = herdOf(crowd);
    world.live(1, [], undefined, HERE);
    expect(count(world)).toEqual([24, 2]);
    expect(Math.max(...world.herd.animals.map((spot) => apart(spot, HERE)))).toBeLessThan(115);
  });

  it("wakes nobody new while the time is short, and afterwards the fawns first", () => {
    const world = herdOf(crowd);
    world.herd.limit("pause");
    world.live(2, [], undefined, HERE);
    expect(count(world)).toEqual([0, 0]);
    world.herd.limit("hold");
    world.live(9.7, [], undefined, HERE);
    expect(count(world)).toEqual([24, 0]);
    world.live(0.6, [], undefined, HERE);
    expect(count(world)).toEqual([24, 2]);
    // Who is awake stays.
    world.herd.limit("pause");
    world.live(1, [], undefined, HERE);
    expect(count(world)).toEqual([24, 2]);
  });

  it("still wakes up to 12 fawns, but no wolf, on a computer that never has time", () => {
    const world = herdOf(crowd);
    world.herd.limit("fall");
    world.live(12, [], undefined, HERE);
    expect(count(world)).toEqual([12, 0]);
  });

  it("keeps 12 fawns and 1 wolf when the time stays short, and takes nobody in view or near", () => {
    const world = herdOf(crowd, { options: { wake: 160 } });
    const from = { x: 0, z: 15 };
    world.live(1, [], undefined, from);
    world.herd.limit("fall");
    world.live(1, [], undefined, from, () => true);
    expect(count(world)).toEqual([24, 2]);
    world.live(1, [], undefined, from);
    // Nearer than 110 m nobody goes: the wolves and some of the fawns.
    expect(count(world)[1]).toBe(2);
    expect(count(world)[0]).toBeGreaterThan(12);
    expect(count(world)[0]).toBeLessThan(24);
    world.live(1, [], undefined, { x: 0, z: -100 });
    expect(count(world)[0]).toBe(12);
    // Nobody new comes before the mood is better.
    world.herd.limit("hold");
    world.live(11, [], undefined, HERE);
    expect(count(world)[0]).toBe(12);
    world.herd.limit("rise");
    world.live(1, [], undefined, HERE);
    expect(count(world)).toEqual([24, 2]);
  });
});

describe("REQ-092 at peace", () => {
  it.each([
    ["fawn", 6, 0.6, ["graze", "look", "walk"]],
    ["wolf", 20, 1, ["graze", "look", "walk"]],
  ] as const)(
    "a %s stays within %i m of its home and walks at %f m/s",
    (kind, range, pace, poses) => {
      const { herd, live } = herdOf([homeAt(kind, HERE)]);
      const gaits = (["graze", "look", "walk"] as const).map((pose) => gaitOf(kind, pose));
      const seen = new Set<string>();
      let last: { x: number; z: number } = HERE;
      let [fastest, farthest, softest] = [0, 0, 0];
      let head = 0;
      live(300, [], () => {
        const [one] = herd.animals as readonly [Animal];
        expect(one.state).toBe("graze");
        gaits.forEach((gait, i) => {
          if (one.gait.head === gait.head && one.gait.swing === gait.swing)
            seen.add(poses[i] as string);
        });
        fastest = Math.max(fastest, apart(one, last) / STEP);
        farthest = Math.max(farthest, apart(one, HERE));
        softest = Math.max(softest, Math.abs(one.gait.head - head));
        expect(one.y).toBeCloseTo(one.x / 100 + one.z / 50, 6);
        last = { x: one.x, z: one.z };
        head = one.gait.head;
      });
      expect([...seen].sort()).toEqual(poses);
      expect(fastest).toBeCloseTo(pace, 1);
      expect(farthest).toBeLessThan(range + 0.3);
      expect(farthest).toBeGreaterThan(range / 3);
      // The head goes from the ground to the top in 0.3 s: 2 x (1 / 60) / 0.3 for each step.
      expect(softest).toBeLessThan(0.12);
    },
  );

  it("the fawns of a herd do not walk into each other", () => {
    const { herd, live } = herdOf([homeAt("fawn", HERE, BESIDE, { x: 1, z: 2 })]);
    live(300, [], () => {
      const [a, b, c] = herd.animals as readonly [Animal, Animal, Animal];
      expect(Math.min(apart(a, b), apart(b, c), apart(a, c))).toBeGreaterThan(0.6);
    });
  });

  it("the same visit gives the same life", () => {
    const lives = [1, 1, 2].map((seed) => {
      const { herd, live } = herdOf([homeAt("fawn", HERE)], { options: { seed } });
      live(60);
      return { ...(herd.animals[0] as Spot) };
    });
    expect(lives[0]).toEqual(lives[1]);
    expect(lives[0]).not.toEqual(lives[2]);
  });

  it("they stand still when there is no way to walk", () => {
    const ring = Array.from({ length: 12 }, (_, i) => ({
      x: Math.sin((i * Math.PI) / 6),
      z: Math.cos((i * Math.PI) / 6),
    }));
    const { herd, live } = herdOf([homeAt("fawn", HERE)], { collider: trunksAt(...ring) });
    live(60);
    expect(herd.animals[0]).toMatchObject({ ...HERE, state: "graze" });
  });
});

describe("REQ-092 listening", () => {
  it.each([
    ["fawn", 24],
    ["wolf", 40],
  ] as const)("a %s looks at a walker from %i m on, and grazes again after 4 s", (kind, reach) => {
    const { herd, live, states } = herdOf([homeAt(kind, HERE)]);
    live(1, [dangerAt("walker", reach + 6, 0)]);
    expect(states()).toEqual(["graze"]);
    live(2, () => [dangerAt("walker", (herd.animals[0]?.x ?? 0) + reach - 1, 0)]);
    expect(states()).toEqual(["look"]);
    const [one] = herd.animals as readonly [Animal];
    expect(one.gait.head).toBe(1);
    expect(between(one.heading, Math.PI / 2)).toBeLessThan(0.1);
    live(3.9);
    expect(states()).toEqual(["look"]);
    live(0.2);
    expect(states()).toEqual(["graze"]);
  });
});

const REACH = {
  fawn: { walker: 14, runner: 26, vehicle: 40, noise: 60 },
  wolf: { walker: 25, runner: 32, vehicle: 45, noise: 60 },
} as const;
const cases = (["fawn", "wolf"] as const).flatMap((kind) =>
  (["walker", "runner", "vehicle", "noise"] as const).map(
    (danger) => [kind, danger, REACH[kind][danger]] as const,
  ),
);

describe("REQ-092 running off", () => {
  it.each(cases)("a %s runs from a %s nearer than %i m", (kind, danger, reach) => {
    const near = (gap: number) => {
      const { herd, live, states } = herdOf([homeAt(kind, HERE)]);
      live(STEP);
      const { x, z } = herd.animals[0] as Spot;
      live(STEP, [dangerAt(danger, x + reach + gap, z, { vx: -1 })]);
      return states()[0];
    };
    expect(near(0.5)).toBe("look");
    expect(near(-0.5)).toBe("flee");
  });

  it.each([
    ["fawn", 9, 0.35, undefined],
    ["fawn", 9, 0.1, 0.1],
    ["wolf", 5, 0, undefined],
  ] as const)("a %s runs at %f m/s, %f m high, 35 to 50 m far", (kind, pace, lift, leap) => {
    const world = herdOf([homeAt(kind, HERE, BESIDE)], leap ? { options: { leap } } : {});
    const { herd, live, states } = world;
    const player = [dangerAt("walker", 0, 10)];
    let [fastest, highest] = [0, 0];
    let last = [HERE, BESIDE] as Spot[];
    live(STEP, player);
    expect(states()).toEqual(["flee", "flee"]);
    expect(herd.takeFled()).toEqual([{ x: 0, z: 0 }]);
    expect(herd.takeFled()).toEqual([]);
    live(14, player, () => {
      herd.animals.forEach((one, i) => {
        fastest = Math.max(fastest, apart(one, last[i] as Spot) / STEP);
        highest = Math.max(highest, one.gait.lift);
      });
      last = herd.animals.map(({ x, z }) => ({ x, z }));
    });
    expect(fastest).toBeCloseTo(pace, 1);
    expect(highest).toBe(lift);
    expect(states()).toEqual(["wait", "wait"]);
    for (const one of herd.animals) {
      expect(apart(one, HERE)).toBeGreaterThan(33);
      expect(apart(one, HERE)).toBeLessThan(55);
      expect(one.z).toBeLessThan(0);
      // It stands with its head up and looks back.
      expect(one.gait).toEqual(gaitOf(kind, "look"));
      const back = Math.atan2(-one.x, 10 - one.z);
      expect(between(one.heading, back)).toBeLessThan(0.1);
    }
    expect(herd.takeFled()).toEqual([]);
  });

  it("they go softly over into the run, also in the middle of another change", () => {
    const { herd, live } = herdOf([homeAt("fawn", HERE)]);
    let [head, swing] = [0, 0];
    let begun = false;
    let steps = 0;
    const soft = () => {
      const { gait } = herd.animals[0] as Animal;
      if (begun) {
        expect(Math.abs(gait.head - head)).toBeLessThan(0.12);
        expect(Math.abs(gait.swing - swing)).toBeLessThan(0.75 * 0.06);
      }
      [head, swing, begun] = [gait.head, gait.swing, true];
      steps++;
    };
    live(5, [], soft);
    // The head is on its way up when the walker comes too near.
    live(0.1, [dangerAt("walker", 0, 20)], soft);
    expect(head).toBeGreaterThan(-1);
    expect(head).toBeLessThan(1);
    live(2, [dangerAt("walker", 0, 10)], soft);
    expect(swing).toBe(0.75);
    expect(steps).toBe(300 + 6 + 120);
  });

  it("they are calm again when nobody was within 40 m for 40 s", () => {
    const { herd, live, states } = herdOf([homeAt("fawn", HERE)]);
    live(1, [dangerAt("walker", 0, 10)]);
    live(8);
    const [fawn] = herd.animals as readonly [Animal];
    expect(states()).toEqual(["wait"]);
    const at = (metres: number) => [dangerAt("walker", fawn.x, fawn.z + metres)];
    live(60, at(39));
    expect(states()).toEqual(["wait"]);
    live(39.5, at(41));
    expect(states()).toEqual(["wait"]);
    live(1, at(41));
    expect(states()).toEqual(["graze"]);
    // It lives on where it is now.
    const there = { x: fawn.x, z: fawn.z };
    live(60);
    expect(apart(fawn, there)).toBeLessThan(6.3);
  });

  it("they run on when somebody follows them", () => {
    const { herd, live, states } = herdOf([homeAt("fawn", HERE)]);
    const [seen, runner] = [new Set<string>(), { x: 0, z: 10 }];
    const follow = () => {
      const [fawn] = herd.animals as readonly [Animal];
      const way = Math.atan2(fawn.x - runner.x, fawn.z - runner.z);
      runner.x += 4 * STEP * Math.sin(way);
      runner.z += 4 * STEP * Math.cos(way);
      return [dangerAt("runner", runner.x, runner.z)];
    };
    live(STEP);
    const check = () => {
      seen.add(states()[0] as string);
      expect(apart(herd.animals[0] as Spot, runner)).toBeGreaterThan(9);
    };
    live(60, follow, check, runner);
    expect([...seen].sort()).toEqual(["flee", "wait"]);
  });

  it("a noise that is over at once frightens all within 60 m", () => {
    const { herd, live, states } = herdOf([
      homeAt("fawn", { x: 0, z: 0 }),
      homeAt("wolf", { x: 130, z: 0 }),
      homeAt("fawn", { x: -15, z: 0 }),
    ]);
    live(STEP);
    herd.alarm({ x: 40, z: 0 });
    live(STEP);
    expect(states()).toEqual(["flee", "graze", "flee"]);
    // It is over: nobody else is frightened.
    live(5);
    expect(herd.animals.filter(({ state }) => state === "graze")).toHaveLength(1);
  });

  it("a car that stands frightens nobody, and nobody waits for it to go", () => {
    const { live, states } = herdOf([homeAt("fawn", HERE)]);
    live(5, [carAt(0, 20, 0, 0)]);
    expect(states()).toEqual(["graze"]);
    live(1, [carAt(0, 20, 0, 1)]);
    expect(states()).toEqual(["flee"]);
    live(50, [carAt(0, 20, 0, 0)]);
    expect(states()).toEqual(["graze"]);
  });
});

describe("REQ-092 the way of the flight", () => {
  it.each([2, 8, 15, 30])("leads at least 60° beside the way of a car at %i m/s", (speed) => {
    for (const heading of [0, 1, 2, 3, 4, 5, 6]) {
      const { herd, live } = herdOf([homeAt("fawn", HERE)]);
      live(STEP, [], undefined, AWAY);
      const [x, z] = [-38 * Math.sin(heading), -38 * Math.cos(heading)];
      live(1.2, [carAt(x, z, heading, speed)]);
      const [fawn] = herd.animals as readonly [Animal];
      expect(between(Math.atan2(fawn.x, fawn.z), heading)).toBeGreaterThan(Math.PI / 3 - 0.15);
    }
  });

  it("goes round the trunks and never leaves the wood", () => {
    // A wood of 120 m x 120 m with a clearing, and a trunk each 5 m, a little out of line.
    const rows = Array.from({ length: 30 }, (_, row) =>
      Array.from({ length: 30 }, (_, column) =>
        Math.hypot(row - 12, column - 18) < 4 ? "." : "#",
      ).join(""),
    );
    const places = woodOf(rows, [-60, -60]);
    const rng = createRng(3);
    const trunks = Array.from({ length: 24 * 24 }, (_, i) => ({
      x: -58 + 5 * (i % 24) + rng.range(-1, 1),
      z: -58 + 5 * Math.floor(i / 24) + rng.range(-1, 1),
    }));
    const collider = trunksAt(...trunks);
    let far = 0;
    for (let visit = 0; visit < 40; visit++) {
      const kind = visit % 2 ? "wolf" : "fawn";
      const index = rng.int(places.count);
      const spot = places.at(index);
      if (collider.clearance(spot.x, spot.z, 1.5) < 1.5) continue;
      const { herd, live } = herdOf([homeAt(kind, spot)], { places, collider });
      const angle = rng.range(0, 2 * Math.PI);
      const walker = [
        dangerAt("walker", spot.x + 8 * Math.sin(angle), spot.z + 8 * Math.cos(angle)),
      ];
      live(12, walker, () => {
        for (const { x, z } of herd.animals) {
          expect(places.has(x, z)).toBe(true);
          expect(collider.clearance(x, z, 0.34)).toBe(0.34);
        }
      });
      if (apart(herd.animals[0] as Spot, walker[0] as Spot) > REACH[kind].walker) far++;
    }
    expect(far).toBeGreaterThanOrEqual(12);
  });

  it("a wolf comes nearer to nobody while it has room", () => {
    const rng = createRng(8);
    for (let visit = 0; visit < 60; visit++) {
      const { herd, live } = herdOf([homeAt("wolf", HERE)], { options: { seed: visit } });
      const [angle, away] = [rng.range(0, 2 * Math.PI), rng.range(3, 24)];
      const player = dangerAt("walker", away * Math.sin(angle), away * Math.cos(angle));
      let least = away;
      live(20, [player], () => (least = Math.min(least, apart(herd.animals[0] as Spot, player))));
      expect(least).toBeGreaterThan(away - 0.1);
      expect(apart(herd.animals[0] as Spot, player)).toBeGreaterThan(35);
    }
  });

  it("runs past a walker who has it in a corner", () => {
    // A strip of 8 m x 200 m with its end in the south.
    const places = woodOf(Array.from({ length: 50 }, () => "##"));
    const { herd, live } = herdOf([homeAt("fawn", { x: 4, z: 196 })], { places });
    live(20, [dangerAt("walker", 4, 190)], undefined, { x: 4, z: 150 });
    expect((herd.animals[0] as Spot).z).toBeLessThan(171);
  });

  it("a wolf in a corner stands and looks at the walker, and runs when there is a way", () => {
    const places = woodOf(Array.from({ length: 50 }, () => "##"));
    const { herd, live, states } = herdOf([homeAt("wolf", { x: 4, z: 190 })], { places });
    const from = { x: 4, z: 150 };
    let least = Infinity;
    live(
      20,
      [dangerAt("walker", 4, 175)],
      () => {
        least = Math.min(least, apart(herd.animals[0] as Spot, { x: 4, z: 175 }));
      },
      from,
    );
    expect(least).toBeGreaterThan(14.9);
    expect(herd.animals[0]?.gait).toEqual(gaitOf("wolf", "look"));
    expect(between(herd.animals[0]?.heading ?? 0, Math.PI)).toBeLessThan(0.5);
    const { z } = herd.animals[0] as Spot;
    live(3, [dangerAt("walker", 4, 175)], undefined, from);
    expect(herd.animals[0]?.z).toBe(z);
    // The walker goes to the other side of it.
    live(25, [dangerAt("walker", 4, 199)], undefined, from);
    expect(herd.animals[0]?.z).toBeLessThan(165);
    expect(states()).toEqual(["wait"]);
  });

  it("a wolf in a corner looks the same way and gets calm when the walker is gone", () => {
    const places = woodOf(Array.from({ length: 50 }, () => "##"));
    const { herd, live, states } = herdOf([homeAt("wolf", { x: 4, z: 190 })], { places });
    const from = { x: 4, z: 150 };
    live(20, [dangerAt("walker", 4, 175)], undefined, from);
    const [wolf] = herd.animals as readonly [Animal];
    expect([states(), wolf.gait]).toEqual([["flee"], gaitOf("wolf", "look")]);
    const { x, z, heading } = wolf;
    live(STEP, [], undefined, from);
    expect(states()).toEqual(["flee"]);
    live(3, [], undefined, from);
    expect(states()).toEqual(["wait"]);
    expect(herd.animals[0]).toMatchObject({ x, z, heading });
  });
});

describe("REQ-092 nobody touches an animal", () => {
  const touches = (spot: Spot, box: Box) => circleOutOfBox(spot.x, spot.z, 0.35, box) !== undefined;

  it("not in 200 drives right through a herd", () => {
    const rng = createRng(5);
    const collider = trunksAt(
      ...Array.from({ length: 200 }, () => ({ x: rng.range(-50, 50), z: rng.range(-50, 50) })),
    );
    let aside = 0;
    for (let drive = 0; drive < 200; drive++) {
      const spot = { x: rng.range(-30, 30), z: rng.range(-30, 30) };
      if (collider.clearance(spot.x, spot.z, 1.5) < 1.5) continue;
      const { herd, live } = herdOf([homeAt(drive % 4 ? "fawn" : "wolf", spot)], { collider });
      live(STEP);
      const [heading, speed] = [rng.range(0, 2 * Math.PI), rng.range(5, 55)];
      let metres = -35;
      let last = { ...(herd.animals[0] as Spot) };
      const car = () => {
        metres += speed * STEP;
        const { x, z } = spot;
        return carAt(
          x + metres * Math.sin(heading),
          z + metres * Math.cos(heading),
          heading,
          speed,
        );
      };
      let now = car();
      live(
        70 / speed,
        () => [(now = car())],
        () => {
          const one = herd.animals[0] as Spot;
          expect(touches(one, now.box)).toBe(false);
          expect(collider.clearance(one.x, one.z, 0.34)).toBe(0.34);
          if (apart(one, last) > 0.3) aside++;
          last = { x: one.x, z: one.z };
        },
      );
    }
    // Some cars are so fast that they push an animal aside.
    expect(aside).toBeGreaterThan(5);
  });

  it("puts it aside where there is room: not into a trunk, another car or out of the wood", () => {
    const places = woodOf(["##", "##", "##"], [-2, -6]);
    // The car stands over the home. In the west the wood ends, in the east stands a trunk.
    const collider = trunksAt({ x: 2.3, z: 0 }, { x: 2.3, z: 1.2 }, { x: 2.3, z: -1.2 });
    const { herd, live } = herdOf([homeAt("fawn", HERE)], { places, collider });
    const cars = [carAt(0, 0, 0, 0), carAt(0, 3.8, Math.PI / 2, 0)];
    live(STEP, cars);
    const [fawn] = herd.animals as readonly [Animal];
    for (const { box } of cars) expect(touches(fawn, box)).toBe(false);
    expect(places.has(fawn.x, fawn.z)).toBe(true);
    expect(collider.clearance(fawn.x, fawn.z, 0.34)).toBe(0.34);
  });

  it("leaves it where it is when the whole wood is under the car", () => {
    const { herd, live } = herdOf([homeAt("fawn", { x: 1, z: 1 })], { places: woodOf(["#"]) });
    const under: Danger = {
      ...carAt(2, 2, 0, 0),
      box: { x: 2, z: 2, heading: 0, halfLength: 9, halfWidth: 9 },
    };
    live(1, [under]);
    expect(herd.animals[0]).toMatchObject({ x: 1, z: 1 });
  });
});
