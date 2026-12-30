// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-026: where the edge of the map cuts a street, the traffic turns round to its other side.
import { describe, expect, it } from "vitest";
import { joinCutEnds } from "../../../src/npc/cutEnds";
import { lanePose, type Lane } from "../../../src/npc/graph";
import { createNpcLayer } from "../../../src/npc/index";
import { alone } from "./alone";
import { graphOf, lane } from "./fixtures";

const [STREET, YARD] = [50, 7];
type End = { to: number } | { j: number };

/** A lane along x, from `from` to `to` m at this z. */
const flat = (from: number, to: number, z: number, next: number[], end: End, kmh = STREET) =>
  lane(
    [
      [from, z],
      [to, z],
    ],
    kmh,
    next,
    end,
  );

/** A street to the east that ends at x = 200, and its other side `gap` m to the north, that starts there. */
const cut = (gap: number, { from = 0, to = -30, kmh = STREET } = {}) =>
  graphOf([flat(from, 200, 0, [], { to: 1 }, kmh), flat(200, to, -gap, [], { to: 2 })]);

const ends = ({ xs, zs }: Lane) => [xs[0], zs[0], xs.at(-1), zs.at(-1)];
const nexts = (lanes: readonly Lane[]) => lanes.map(({ next }) => next);

describe("the turn at a cut end", () => {
  it("leads to the other side, in front of the edge", () => {
    const street = cut(16);
    const { lanes, walk, nodeIds } = joinCutEnds(street);
    const [out, back, turn] = lanes as [Lane, Lane, Lane];
    expect(nexts(lanes)).toEqual([[2], [], [1]]);
    expect([turn.junction, turn.node, turn.from, turn.yieldTo]).toEqual([true, 1, 0, []]);
    // Both sides give up 3/8 of the 16 m, as far as the turn reaches out.
    expect([ends(out), ends(back)]).toEqual([
      [0, 0, 194, 0],
      [194, -16, -30, -16],
    ]);
    expect([out.length, back.length]).toEqual([194, 224]);
    expect(ends(turn)).toEqual([194, 0, 194, -16]);
    expect(Math.max(...turn.xs)).toBeCloseTo(200, 9);
    // 2 m/s² sideways on a circle of 8 m: 4 m/s.
    expect(turn.speed).toBeCloseTo(4, 9);
    // Everybody else keeps the graph without the turn.
    expect(street.lanes.map(ends)).toEqual([
      [0, 0, 200, 0],
      [200, -16, -30, -16],
    ]);
    expect(nexts(street.lanes)).toEqual([[], []]);
    expect(walk).toBe(street.walk);
    expect(nodeIds).toBe(street.nodeIds);
  });

  it("has no sharp bend, also not where it leaves and joins the street", () => {
    const [out, back, turn] = joinCutEnds(cut(16)).lanes as [Lane, Lane, Lane];
    const inTurn = Array.from({ length: 40 }, (_, i) => lanePose(turn, (i / 39) * turn.length));
    const headings = [lanePose(out, 194), ...inTurn, lanePose(back, 0)].map((at) => at.heading);
    const bends = headings.slice(1).map((one, i) => {
      const bend = one - (headings[i] as number);
      return Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend)));
    });
    expect(Math.max(...bends)).toBeLessThan(0.4);
  });

  it("is no faster than the street, and leaves 1 m of a short lane", () => {
    const [out, back, turn] = joinCutEnds(cut(16, { from: 196, to: 199.5, kmh: YARD })).lanes as [
      Lane,
      Lane,
      Lane,
    ];
    expect(turn.speed).toBeCloseTo(YARD / 3.6, 9);
    expect(ends(out)).toEqual([196, 0, 197, 0]);
    // The other side is only half a metre long: a car waits on the last metres of the turn.
    expect(ends(back).slice(2)).toEqual([199.5, -16]);
    expect(back.length).toBeCloseTo(14, 9);
  });

  it("needs the other side within 20 m and in the opposite direction", () => {
    expect(nexts(joinCutEnds(cut(20)).lanes)).toEqual([[2], [], [1]]);
    expect(nexts(joinCutEnds(cut(20.1)).lanes)).toEqual([[], []]);
    expect(nexts(joinCutEnds(cut(16, { to: 400 })).lanes)).toEqual([[], []]);
  });

  it("leads a loop back to its own start", () => {
    const loop = lane(
      [
        [0, 0],
        [300, 0],
        [300, -16],
        [0, -16],
      ],
      STREET,
      [],
      { to: 0 },
    );
    const { lanes } = joinCutEnds(graphOf([loop]));
    const [street, turn] = lanes as [Lane, Lane];
    expect(nexts(lanes)).toEqual([[1], [0]]);
    // It gives up 6 m at both ends.
    expect(ends(street)).toEqual([6, 0, 6, -16]);
    expect(street.length).toBe(604);
    expect(ends(turn)).toEqual([6, -16, 6, 0]);
    expect(turn.from).toBe(0);
  });

  it("gives its last metres to a lane behind it that is too short for a car to wait on", () => {
    // 13 m are left of the first lane behind a turn, and 14 m of the second one.
    const short = joinCutEnds(cut(16, { to: 181 })).lanes as [Lane, Lane, Lane];
    const enough = joinCutEnds(cut(16, { to: 180 })).lanes as [Lane, Lane, Lane];
    expect(ends(enough[1])).toEqual([194, -16, 180, -16]);
    expect([enough[1].length, enough[1].speed]).toEqual([14, STREET / 3.6]);
    expect(short[1].length).toBeCloseTo(14, 9);
    expect(short[2].length).toBeCloseTo(enough[2].length - 1, 9);
    // The way is the same, and nobody drives faster on it than in the rest of the turn.
    expect(ends(short[2]).slice(0, 2)).toEqual([194, 0]);
    expect(ends(short[2]).slice(2)).toEqual(ends(short[1]).slice(0, 2));
    expect(ends(short[1]).slice(2)).toEqual([181, -16]);
    const [joint, same] = [lanePose(short[1], 0), lanePose(enough[2], enough[2].length - 1)];
    expect([joint.x, joint.z]).toEqual(
      [same.x, same.z].map((at) => expect.closeTo(at, 9) as number),
    );
    expect(lanePose(short[1], 1)).toMatchObject({
      x: expect.closeTo(194, 9) as number,
      z: expect.closeTo(-16, 9) as number,
    });
    expect([short[1].speed, short[2].speed]).toEqual([short[2].speed, enough[2].speed]);
  });

  it("leaves a short lane to which other lanes lead as it is", () => {
    const { lanes } = joinCutEnds(
      graphOf([
        flat(100, 200, 0, [], { to: 1 }),
        flat(200, 195, -8, [], { to: 2 }),
        flat(205, 200, -8, [1], { j: 1 }),
      ]),
    );
    expect(ends(lanes[1] as Lane)).toEqual([200, -8, 195, -8]);
    expect(lanes[1]?.speed).toBe(STREET / 3.6);
    expect(ends(lanes[3] as Lane)).toEqual([197, 0, 200, -8]);
  });

  it("takes the nearest side, and does not move a start to which other lanes lead", () => {
    const { lanes } = joinCutEnds(
      graphOf([
        flat(100, 200, 0, [], { to: 1 }),
        flat(200, 0, -18, [], { to: 2 }),
        flat(200, 0, -8, [], { to: 2 }),
        // A street from the east comes in there.
        flat(205, 200, -8, [2], { j: 1 }),
      ]),
    );
    expect(nexts(lanes)).toEqual([[4], [], [], [2], [2]]);
    expect(lanes.slice(0, 3).map(ends)).toEqual([
      [100, 0, 197, 0],
      [200, -18, 0, -18],
      [200, -8, 0, -8],
    ]);
    expect(ends(lanes[4] as Lane)).toEqual([197, 0, 200, -8]);
  });

  it("lets those who come from another street to the same side wait 5 m farther back", () => {
    const { lanes } = joinCutEnds(
      graphOf([
        flat(100, 200, 0, [], { to: 1 }),
        flat(200, 0, -8, [], { to: 2 }),
        // A street from the east, with one way on to that side ...
        flat(300, 205, -8, [3, 4], { to: 1 }),
        flat(205, 200, -8, [1], { j: 1 }),
        // ... and one to the north.
        lane(
          [
            [205, -8],
            [205, -20],
          ],
          STREET,
          [5],
          { j: 1 },
        ),
        flat(205, 260, -20, [], { to: 2 }),
        // Another one that is only 3 m long.
        flat(208, 205, -8, [7], { to: 1 }),
        flat(205, 200, -8, [1], { j: 1 }),
      ]),
    );
    expect(ends(lanes[2] as Lane)).toEqual([300, -8, 210, -8]);
    expect(lanes[2]?.next).toEqual([3, 4]);
    expect(ends(lanes[3] as Lane)).toEqual([210, -8, 200, -8]);
    expect(lanes[3]?.length).toBe(10);
    expect(ends(lanes[4] as Lane)).toEqual([210, -8, 205, -20]);
    expect(lanes[4]?.length).toBe(17);
    expect([ends(lanes[6] as Lane), ends(lanes[7] as Lane)]).toEqual([
      [208, -8, 207, -8],
      [207, -8, 200, -8],
    ]);
    expect(ends(lanes[1] as Lane)).toEqual([200, -8, 0, -8]);
  });
});

describe("a street that ends for good", () => {
  /** A lane with links to a street that ends, and to these others. */
  const fork = (...others: number[]) =>
    graphOf([
      flat(0, 95, 0, [1, ...others], { to: 0 }),
      flat(95, 105, 0, [2], { j: 0 }),
      flat(105, 300, 0, [], { to: 1 }),
      flat(95, 105, 5, [4], { j: 0 }),
      flat(105, 300, 40, [0], { to: 2 }),
    ]);

  it("gets no traffic where there is another way", () => {
    expect(nexts(joinCutEnds(fork(3)).lanes)).toEqual([[3], [2], [], [4], [0]]);
  });

  it("keeps the only way into it", () => {
    expect(nexts(joinCutEnds(fork()).lanes)).toEqual([[1], [2], [], [4], [0]]);
  });
});

it("the traffic of the game turns round there, and no car vanishes in view", () => {
  const layer = createNpcLayer(cut(16, { to: 0 }), { heightAt: () => 0, seed: 1 });
  const turned = new Set<number>();
  let before = new Set<number>();
  let lost = 0;
  for (let i = 0; i < 60 * 30; i++) {
    layer.simulation.step(1 / 30, alone({ x: 100, z: 30, canSeeCar: () => true }));
    const { cars } = layer.simulation;
    const here = new Set(cars.map(({ id }) => id));
    lost += [...before].filter((id) => !here.has(id)).length;
    for (const { id, lane: on } of cars) if (on >= 2) turned.add(id);
    before = here;
  }
  expect(turned.size).toBeGreaterThan(0);
  expect(lost).toBe(0);
});
