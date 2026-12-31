// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-028: a car that leaves its lane keeps its whole outline, straight and turned, out of walls, wrecks
// and other cars, and no two of them hold each other for good.
import { describe, expect, it } from "vitest";
import { ALL_SHAPES } from "../../../src/cars/carShapes";
import { boxGap, circleOutOfBox, type Box } from "../../../src/cars/collision";
import { createBlockages } from "../../../src/npc/blockage";
import type { Pose } from "../../../src/npc/graph";
import {
  boxAt,
  carPose,
  createCar,
  lightsOff,
  stepTraffic,
  type Obstacle,
  type TrafficCar,
} from "../../../src/npc/traffic";
import { graphOf, lane } from "./fixtures";

const DT = 1 / 30;
const LENGTH = 400;
const VARIANTS = ALL_SHAPES.map((_, variant) => variant);
const BOX_VAN = 10;
const BUS = 14;

/** Lane 0 runs north (towards -z) at x = 1.5, lane 1 comes back beside it. */
const street = () =>
  graphOf([
    lane([[1.5, 0], [1.5, -LENGTH]] as const, 50, [], { to: 0 }), // prettier-ignore
    lane([[-1.5, -LENGTH], [-1.5, 0]] as const, 50, [], { to: 1 }), // prettier-ignore
  ]);

const boxOf = ({ x, z, box }: Obstacle): Box => ({ x, z, ...(box as Omit<Box, "x" | "z">) });

function wreck(x: number, at: number, turn = 0): Obstacle {
  const box = { heading: turn, halfLength: 2.1, halfWidth: 0.9 };
  return { x, z: -at, radius: 2.1, speed: 0, wreck: true, box };
}

/** A fence along the street with its near side at x, on the side `side` of it. */
const fence = (x: number, side: number, at = 200, length = 120): Box => ({
  ...{ x: x + side * 0.1, z: -at, heading: 0 },
  ...{ halfLength: length / 2, halfWidth: 0.1 },
});

/** What the game does with walls: it moves the box of the car from one place to the next. */
function wallsOf(fences: readonly Box[]) {
  return (from: Pose, to: Pose & Partial<Box>) => {
    const steps = 1 + Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.25);
    for (let i = 0; i <= steps; i++) {
      const at = (one: number, other: number) => one + ((other - one) * i) / steps;
      const box = {
        ...{ x: at(from.x, to.x), z: at(from.z, to.z), heading: at(from.heading, to.heading) },
        ...{ halfLength: to.halfLength ?? 1.95, halfWidth: to.halfWidth ?? 0.86 },
      };
      if (fences.some((one) => boxGap(box, one) < 0)) return {};
    }
    return undefined;
  };
}

type Start = readonly [variant: number, on: number, s: number, speed?: number];

/** Runs the cars and measures how near they come (m) to the fences, the things and each other. */
function drive(
  starts: readonly Start[],
  obstacles: readonly Obstacle[],
  fences: readonly Box[],
  seconds: number,
) {
  const graph = street();
  const cars = starts.map(([variant, on, s, speed = 8], id) =>
    createCar(graph, { id, lane: on, s, speed, variant, paint: 0 }, () => 0),
  );
  const given = {
    ...{ obstacles, trafficLightState: lightsOff, pick: () => 0 },
    ...{ blockages: createBlockages(graph), wall: wallsOf(fences) },
  };
  const least = { fence: Infinity, thing: Infinity, car: Infinity };
  let live: TrafficCar[] = cars;
  const leftAt = new Map<number, number>();
  for (let step = 0; step * DT < seconds && live.length > 0; step++) {
    live = stepTraffic(graph, live, DT, given);
    const boxes = live.map((one) => boxAt(one, carPose(graph, one)));
    const near = (box: Box, others: readonly Box[]) =>
      Math.min(...others.map((other) => boxGap(box, other)));
    boxes.forEach((box, i) => {
      least.fence = Math.min(least.fence, near(box, fences));
      least.thing = Math.min(least.thing, near(box, obstacles.map(boxOf)));
      least.car = Math.min(least.car, near(box, boxes.slice(i + 1)));
    });
    for (const { id } of cars)
      if (!leftAt.has(id) && !live.some((one) => one.id === id)) leftAt.set(id, step * DT);
  }
  return { ...least, cars, left: [...leftAt.keys()].sort((a, b) => a - b) };
}

/** Rounding of the outlines (m). */
const ROUNDING = 0.02;

describe("a way between a wreck and a fence (REQ-028)", () => {
  /** A wreck on the lane, a fence `gap` m beside it, and another one close to its other side. */
  const between = (variant: number, gap: number) => {
    const fences = [fence(1.5 + 0.9 + gap, 1), fence(1.5 - 0.9 - 1.2, -1)];
    return drive([[variant, 0, 150]], [wreck(1.5, 200)], fences, 60);
  };

  it("leads no type of car into one of them, however narrow it is", () => {
    const hits = VARIANTS.flatMap((variant) =>
      [1.9, 2.1, 2.3, 2.7, 3.1].flatMap((gap) => {
        const { fence: wall, thing } = between(variant, gap);
        return Math.min(wall, thing) < -ROUNDING ? [[variant, gap, wall, thing]] : [];
      }),
    );
    expect(hits).toEqual([]);
  }, 60_000);

  it("is taken by a small car, and by a box van and a bus only where they fit", () => {
    const passes = (variant: number, gap: number) => between(variant, gap).left.length === 1;
    expect([passes(0, 1.9), passes(0, 3.1)]).toEqual([false, true]);
    expect([passes(BOX_VAN, 2.3), passes(BOX_VAN, 4)]).toEqual([false, true]);
    expect([passes(BUS, 2.7), passes(BUS, 5)]).toEqual([false, true]);
  }, 60_000);
});

describe("turning round between fences (REQ-028)", () => {
  it("touches none of them, whatever the type of the car and the width of the street", () => {
    const seen = VARIANTS.flatMap((variant) =>
      [2.9, 3.2, 3.7, 4.2, 4.7, 5.5].map((x) => {
        // Two wrecks close the lane of the car to the fence.
        const things = [wreck(1.5, 200, Math.PI / 2), wreck(4, 206, Math.PI / 2)];
        const { fence: wall, cars } = drive(
          [[variant, 0, 150]],
          things,
          [fence(x, 1), fence(-x, -1)],
          40,
        );
        return { variant, x, wall, isClear: wall > -ROUNDING, turned: cars[0]?.lane === 1 };
      }),
    );
    expect(seen.filter(({ isClear }) => !isClear)).toEqual([]);
    expect(seen.some(({ turned }) => turned)).toBe(true);
  }, 60_000);

  it("begins at a low speed, not out of a drive", () => {
    const graph = street();
    const known = createBlockages(graph);
    known.know({ x: 1.5, z: -200 });
    known.close({ x: 1.5, z: -200 }, 0, 200);
    const item = createCar(
      graph,
      { id: 1, lane: 0, s: 170, speed: 11.7, variant: 0, paint: 0 },
      () => 0,
    );
    const given = {
      ...{ obstacles: [wreck(1.5, 200)], trafficLightState: lightsOff, pick: () => 0 },
      ...{ blockages: known, wall: wallsOf([]) },
    };
    let [most, turned] = [0, false];
    for (let i = 0; i < 20 / DT; i++) {
      const before = item.speed;
      stepTraffic(graph, [item], DT, given);
      if (item.turn) turned = true;
      most = Math.max(most, before - item.speed);
    }
    // 45 m/s² for one step: a car that stands right before something may lose its last 1.5 m/s at once.
    expect([turned, most < 1.6]).toEqual([true, true]);
  });
});

describe("cars that go round things from both sides (REQ-028)", () => {
  it.each([24, 32, 40])(
    "all get past two wrecks on both lanes, %s m apart",
    (apart) => {
      for (let late = 0; late <= 20; late += 4) {
        const things = [wreck(1.5, 200 - apart / 2), wreck(-1.5, 200 + apart / 2)];
        const starts: Start[] = [
          ...[130, 118].map((s): Start => [0, 0, s]),
          ...[130, 118].map((s): Start => [4, 1, s - late]),
        ];
        const { left, thing, car } = drive(starts, things, [], 120);
        expect([late, left, thing > -ROUNDING, car > -ROUNDING]).toEqual([
          late,
          [0, 1, 2, 3],
          true,
          true,
        ]);
      }
    },
    60_000,
  );

  it("leave a bus that finds no way, and drive back", () => {
    // Beside the wreck there is room for no bus, and behind it for a car that turns round.
    const fences = [fence(4, 1, 200, 20), fence(-4, -1, 200, 20)];
    const things = [wreck(1.5, 200), wreck(-1.3, 203, 0.2)];
    const starts: Start[] = [
      [BUS, 0, 160],
      [0, 0, 145],
      [4, 0, 132],
    ];
    const { cars, left } = drive(starts, things, fences, 120);
    expect([cars[0]?.lane, left]).toEqual([0, [1, 2]]);
  }, 60_000);

  it("get past one that was hit while it went round a wreck on their lane", () => {
    const graph = street();
    const hit = createCar(
      graph,
      { id: 1, lane: 0, s: 200, speed: 0, variant: 0, paint: 0 },
      () => 0,
    );
    const pass = { width: 3, until: 210, onward: true as const };
    Object.assign(hit, { stalled: Infinity, shift: 3, pass });
    const comes = createCar(
      graph,
      { id: 2, lane: 1, s: 150, speed: 8, variant: 0, paint: 0 },
      () => 0,
    );
    let live = [hit, comes];
    let least = Infinity;
    const given = {
      ...{ obstacles: [], trafficLightState: lightsOff, pick: () => 0 },
      ...{ blockages: createBlockages(graph), wall: wallsOf([]) },
    };
    for (let i = 0; i < 60 / DT && live.length > 1; i++) {
      live = stepTraffic(graph, live, DT, given);
      const boxes = live.map((one) => boxAt(one, carPose(graph, one)));
      if (boxes[0] && boxes[1]) least = Math.min(least, boxGap(boxes[0], boxes[1]));
    }
    expect([live, least > -ROUNDING]).toEqual([[hit], true]);
  });

  it("keep to a way straight on until its end", () => {
    const graph = street();
    const item = createCar(
      graph,
      { id: 1, lane: 0, s: 100, speed: 0, variant: 0, paint: 0 },
      () => 0,
    );
    Object.assign(item, { pass: { width: 0, until: 103, onward: true, slow: true } });
    const given = { obstacles: [], trafficLightState: lightsOff, pick: () => 0 };
    let end = 0;
    for (let i = 0; i < 4 / DT; i++) {
      stepTraffic(graph, [item], DT, given);
      if (item.pass) end = item.s;
    }
    expect([end > 102.8, end < 103.1, item.state]).toEqual([true, true, "drive"]);
  });

  it("stay where they are between a car beside them and a wreck right before them", () => {
    const graph = street();
    const place = { speed: 3, variant: 0, paint: 0 };
    const item = createCar(graph, { ...place, id: 1, lane: 0, s: 100 }, () => 0);
    const beside = createCar(graph, { ...place, id: 2, lane: 1, s: LENGTH - 100 }, () => 0);
    // 1 cm to the wreck, and 8 cm to the car on the other lane.
    Object.assign(item, { shift: 1.2, pass: { width: 3, until: 120, onward: true, slow: true } });
    const thing = wreck(0.3, 100 + ALL_SHAPES[0].length / 2 + 2.1 + 0.01);
    beside.stalled = Infinity;
    const given = { obstacles: [thing], trafficLightState: lightsOff, pick: () => 0 };
    stepTraffic(graph, [item, beside], DT, given);
    expect(item).toMatchObject({ s: 100, shift: 1.2, drift: 0, speed: 0 });
  });

  it("wait for the whole arc of one that turns round before them", () => {
    const graph = street();
    const known = createBlockages(graph);
    known.know({ x: 1.5, z: -200 });
    known.close({ x: 1.5, z: -200 }, 0, 200);
    // Houses beside the wreck: nobody gets past it.
    const wall = (_: Pose, { z }: Pose) => (Math.abs(z + 200) < 6 ? {} : undefined);
    const turned = [0, 3, 6, 9, 12].map((more) => {
      const item = createCar(
        graph,
        { id: 1, lane: 0, s: 188, speed: 0, variant: 0, paint: 0 },
        () => 0,
      );
      const comes = createCar(
        graph,
        { id: 2, lane: 1, s: LENGTH - 230 - more, speed: 10, variant: 4, paint: 0 },
        () => 0,
      );
      let live = [item, comes];
      let least = Infinity;
      for (let i = 0; i < 40 / DT; i++) {
        live = stepTraffic(graph, live, DT, {
          ...{ obstacles: [wreck(1.5, 200)], trafficLightState: lightsOff, pick: () => 0 },
          ...{ blockages: known, wall },
        });
        const boxes = live.map((one) => boxAt(one, carPose(graph, one)));
        if (boxes[0] && boxes[1]) least = Math.min(least, boxGap(boxes[0], boxes[1]));
      }
      return [
        item.lane,
        item.turn,
        least > -ROUNDING,
        live.some((one) => one === comes && one.speed === 0),
      ];
    });
    expect(turned).toEqual(turned.map(() => [1, undefined, true, false]));
  });
});

describe("a way beside the lanes round a corner (REQ-028)", () => {
  type Points = [number, number][];
  /** North for 20 m, then on to this place, on one lane or on two that follow each other. */
  const corner = (to: readonly [number, number], isOne = true) => {
    const [first, then]: Points[] = [
      [[0, 0], [0, -20]], // prettier-ignore
      [[0, -20], [...to]], // prettier-ignore
    ];
    const one = [...(first as Points), ...(then as Points).slice(1)];
    return isOne
      ? graphOf([lane(one, 30, [], { to: 0 })])
      : graphOf([
          lane(first as Points, 30, [1], { to: 0 }),
          lane(then as Points, 30, [], { to: 1 }),
        ]);
  };
  const given = (obstacles: Obstacle[] = []) => ({
    ...{ obstacles, trafficLightState: lightsOff, pick: () => 0, wall: () => undefined },
  });
  const goesRound = (graph: ReturnType<typeof corner>, width: number) => {
    const item = createCar(
      graph,
      { id: 1, lane: 0, s: 8, speed: 3, variant: 0, paint: 0 },
      () => 0,
    );
    const pass = { width, until: 40, slow: true as const, onward: true as const };
    return Object.assign(item, { shift: width, pass });
  };

  it.each([
    ["a corner of a lane", true],
    ["the place where a lane goes on into the next", false],
  ])("does not jump at %s", (_, isOne) => {
    const most = [-3, 3, 6].map((width) => {
      const graph = corner([40, -60], isOne);
      const item = goesRound(graph, width);
      let farthest = 0;
      for (let i = 0; i < 6 / DT; i++) {
        const from = carPose(graph, item);
        stepTraffic(graph, [item], DT, given());
        const to = carPose(graph, item);
        farthest = Math.max(farthest, Math.hypot(to.x - from.x, to.z - from.z));
      }
      const past = item.s + (item.lane === 1 ? 20 : 0);
      return [past > 22, farthest < 0.5];
    });
    expect(most).toEqual([[true, true], [true, true], [true, true]]); // prettier-ignore
  });

  it.each([
    [[60, -20], -1.4, [[1.5, -19], [2, -18.5], [2.5, -20], [3, -20.5]]], // prettier-ignore
    [[60, -20], -3, [[0, -18], [0, -17.5], [0, -16]]], // prettier-ignore
    [[40, -60], -3, [[1, -17.5], [3, -19.5], [3.5, -20]]], // prettier-ignore
  ] as [[number, number], number, Points][])(
    "never leads over somebody who stands there: to %j, %s m aside",
    (to, width, places) => {
      const graph = corner(to);
      const over = places.filter(([x, z]) => {
        const person = { x, z, radius: 0.3, heading: 0, pace: 0, crosses: false as const };
        const item = goesRound(graph, width);
        for (let i = 0; i < 8 / DT; i++) {
          stepTraffic(graph, [item], DT, given([person]));
          if (circleOutOfBox(x, z, 0.3, boxAt(item, carPose(graph, item)))) return true;
        }
        return false;
      });
      expect(over).toEqual([]);
    },
  );

  it("is not run into while it stands before another car and asks for another way", () => {
    const graph = street();
    const place = { variant: 0, paint: 0, speed: 0 };
    const stands = createCar(graph, { ...place, id: 1, lane: 0, s: 100 }, () => 0);
    // Bumper to bumper, as near as it ever comes, on the lane of the other one.
    const s = LENGTH - 100 - ALL_SHAPES[0].length + 0.049;
    const comes = createCar(graph, { ...place, id: 2, lane: 1, s }, () => 0);
    const pass = { width: 3, until: 90, slow: true as const, onward: true as const };
    const asksWay = { ...pass, width: -0.8, until: 130 };
    const against = { x: -1.5, z: s - LENGTH, radius: 2, speed: 0, wreck: true, owner: 2 };
    const waits = { shift: 2.3, pass, asksWay, against, held: 6, blocked: 9, looks: 60 };
    Object.assign(stands, waits);
    let least = Infinity;
    for (let i = 0; i < 6 / DT; i++) {
      stepTraffic(graph, [stands, comes], DT, given());
      const [one, other] = [stands, comes].map((each) => boxAt(each, carPose(graph, each)));
      least = Math.min(least, boxGap(one as Box, other as Box));
    }
    expect([least > -0.06, stands.asksWay, comes.speed]).toEqual([true, asksWay, 0]);
  });

  it("looks for another way at once when it touches a thing beside its way", () => {
    const graph = street();
    const item = createCar(
      graph,
      { id: 1, lane: 0, s: 100, speed: 0, variant: 0, paint: 0 },
      () => 0,
    );
    // The wreck lies along its side: its middle is behind the car, so it is not ahead on the way.
    const thing = wreck(-2.3, 99.5, 0.1);
    const pass = { width: 2, until: 140, slow: true as const, onward: true as const };
    Object.assign(item, { shift: 2, pass, against: thing, held: 6, blocked: 9 });
    stepTraffic(graph, [item], DT, given([thing]));
    expect([item.pass === pass, item.against]).toEqual([false, undefined]);
  });

  it("does not turn round into the way of one that goes round a thing there", () => {
    const turns = [true, false].map((goes) => {
      const graph = street();
      const known = createBlockages(graph);
      known.know({ x: 1.5, z: -200 });
      known.close({ x: 1.5, z: -200 }, 0, 200);
      const place = { speed: 0, variant: 0, paint: 0 };
      const item = createCar(graph, { ...place, id: 1, lane: 0, s: 188 }, () => 0);
      const other = createCar(graph, { ...place, id: 2, lane: 1, s: LENGTH - 225 }, () => 0);
      const pass = { width: -1, until: LENGTH - 180, slow: true as const, onward: true as const };
      Object.assign(other, { stalled: Infinity, shift: -1, ...(goes ? { pass } : {}) });
      // Houses beside the wreck: nobody gets past it.
      const wall = (_: Pose, { z }: Pose) => (Math.abs(z + 200) < 6 ? {} : undefined);
      let turned = false;
      for (let i = 0; i < 15 / DT; i++) {
        stepTraffic(graph, [item, other], DT, {
          ...given([wreck(1.5, 200)]),
          ...{ blockages: known, wall },
        });
        turned ||= item.turn !== undefined;
      }
      return turned;
    });
    expect(turns).toEqual([false, true]);
  });

  it("keeps in mind for whom it waits, so that no two of them wait for each other for good", () => {
    const graph = street();
    const place = { variant: 0, paint: 0, speed: 0 };
    const passes = createCar(graph, { ...place, id: 1, lane: 0, s: 100 }, () => 0);
    const comes = createCar(graph, { ...place, id: 2, lane: 1, s: LENGTH - 107 }, () => 0);
    const pass = { width: 3, until: 130, slow: true as const, onward: true as const };
    for (let i = 0; i < 12 / DT; i++) {
      // The first one stands there, as at a stop line.
      Object.assign(passes, { shift: 3, pass, s: 100, speed: 0 });
      stepTraffic(graph, [passes, comes], DT, given());
    }
    expect([comes.speed < 0.1, comes.waitsFor, comes.stood > 5]).toEqual([true, 1, true]);
  });
});
