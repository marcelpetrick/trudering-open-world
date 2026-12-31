// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-028: what a car minds while it goes round a thing: a light that turns red, walls beside its way, how
// fast it turns, two things close behind each other, and a bus that does not get past.
import { describe, expect, it } from "vitest";
import { boxGap, type Box } from "../../../src/cars/collision";
import { createBlockages } from "../../../src/npc/blockage";
import type { Pose, RoadGraph } from "../../../src/npc/graph";
import {
  boxAt,
  carPose,
  createCar,
  lightsOff,
  stepTraffic,
  type Obstacle,
  type TrafficCar,
  type TrafficInput,
} from "../../../src/npc/traffic";
import { turnLength, turnPose } from "../../../src/npc/turnRound";
import { graphOf, lane } from "./fixtures";

const DT = 1 / 30;
const LENGTH = 400;
const BUS = 14;
/** Rounding of the outlines (m). */
const ROUNDING = 0.02;

/** Lane 0 runs north (towards -z) at x = 1.5, lane 1 comes back beside it. */
const street = () =>
  graphOf([
    lane([[1.5, 0], [1.5, -LENGTH]] as const, 50, [], { to: 0 }), // prettier-ignore
    lane([[-1.5, -LENGTH], [-1.5, 0]] as const, 50, [], { to: 1 }), // prettier-ignore
  ]);

const boxOf = ({ x, z, box }: Obstacle): Box => ({ x, z, ...(box as Omit<Box, "x" | "z">) });

function wreck(x: number, at: number): Obstacle {
  const box = { heading: 0, halfLength: 2.1, halfWidth: 0.9 };
  return { x, z: -at, radius: 2.1, speed: 0, wreck: true, box };
}

/** Fences this far (m) from the middle of the street on both sides. */
const fences = (x: number): Box[] =>
  [x + 0.1, -x - 0.1].map((x) => ({ x, z: -200, heading: 0, halfLength: 60, halfWidth: 0.1 }));

/** What the game does with walls: it moves the box of the car from one place to the next. */
const wallsOf = (boxes: readonly Box[]) => (_: Pose, to: Pose & Partial<Box>) =>
  boxes.some((one) => boxGap({ halfLength: 1.95, halfWidth: 0.86, ...to }, one) < 0)
    ? {}
    : undefined;

function car(graph: RoadGraph, change: Partial<TrafficCar> = {}): TrafficCar {
  const { variant = 0, lane = 0, s = 100, speed = 0, id = 1 } = change;
  return Object.assign(
    createCar(graph, { id, lane, s, speed, variant, paint: 0 }, () => 0),
    change,
  );
}

const input = (change: Partial<TrafficInput> = {}): TrafficInput => ({
  ...{ obstacles: [], trafficLightState: lightsOff, pick: () => 0 },
  ...change,
});

describe("a car between two wrecks on both lanes (REQ-028)", () => {
  /** Where one car is after 100 s, and how near it came to the wrecks and the fences. */
  function between(first: number, second: number, fence: number) {
    const graph = street();
    const item = car(graph, { s: 150, speed: 8 });
    const obstacles = [wreck(first, 195), wreck(second, 205)];
    const walls = fences(fence);
    const given = input({ obstacles, blockages: createBlockages(graph), wall: wallsOf(walls) });
    let [live, least] = [[item], Infinity];
    for (let i = 0; i < 100 / DT && live.length > 0; i++) {
      live = stepTraffic(graph, live, DT, given);
      const box = boxAt(item, carPose(graph, item));
      least = Math.min(
        least,
        ...[...obstacles.map(boxOf), ...walls].map((one) => boxGap(box, one)),
      );
    }
    return { isGone: live.length === 0, on: item.lane, isClear: least > -ROUNDING };
  }

  it("takes no way that ends right before the second one", () => {
    expect(between(1.5, -1.5, 6.5)).toEqual({ isGone: true, on: 0, isClear: true });
  });

  it("drives back past the first one and turns round where there is no way", () => {
    expect(between(-1.5, 1.5, 4.2)).toEqual({ isGone: true, on: 1, isClear: true });
  });

  it("drops a way on which it does not move, and goes back to its lane without another one", () => {
    const graph = street();
    const blockages = createBlockages(graph);
    blockages.know({ x: 1.5, z: -106.5 });
    // Nothing in front lets it go on, and then there is no wall any more on its left side.
    const item = car(graph, { shift: 0.5, blocked: 6, s: 100 });
    const walls = {
      ...{ place: "0 100.0 0.5", lane: 0, s: 100 },
      ways: new Map(),
      tried: new Set<string>(),
      looks: 9,
    };
    const pass = {
      width: 3,
      until: 120,
      onward: true as const,
      from: walls.place,
      name: "3.0 20.0",
    };
    Object.assign(item, { walls, pass });
    const wall = (_: Pose, { z }: Pose) => (z < -101 ? {} : undefined);
    stepTraffic(graph, [item], DT, input({ obstacles: [wreck(1.5, 106.5)], blockages, wall }));
    expect([item.pass, [...walls.tried]]).toEqual([undefined, ["3.0 20.0"]]);
    for (let i = 0; i < 1 / DT; i++)
      stepTraffic(graph, [item], DT, input({ obstacles: [wreck(1.5, 106.5)], blockages, wall }));
    expect(item.shift).toBe(0);
  });
});

describe("what a standing car remembers of its ways (REQ-028, REQ-073)", () => {
  /** The way that a car 5 m before a wreck takes with this memory and these walls. */
  function chooses(change: Partial<TrafficCar>, wall: NonNullable<TrafficInput["wall"]>) {
    const graph = street();
    const item = car(graph, { blocked: 6, ...change });
    stepTraffic(graph, [item], DT, input({ obstacles: [wreck(1.5, 109)], wall }));
    return item.pass;
  }
  const place = "0 100.0 0.0";
  const open = () => undefined;
  const memory = (ways: [string, number][]) => ({
    walls: {
      ...{ place, lane: 0, s: 100 },
      ways: new Map(ways),
      tried: new Set<string>(),
      looks: 9,
    },
  });

  it("takes the next way when it did not move on the first one", () => {
    const first = chooses({}, open);
    expect(first).toMatchObject({ from: place });
    const next = chooses({ ...memory([]), pass: first }, open);
    expect(next).toMatchObject({ from: place });
    expect(next?.name).not.toBe(first?.name);
  });

  it("looks once more before it drives off on a way that it knows, as a gate may have closed", () => {
    const name = chooses({}, open)?.name as string;
    expect(chooses(memory([[name, 2]]), open)?.name).toBe(name);
    expect(chooses(memory([[name, 2]]), () => ({}))).toBeUndefined();
  });
});

describe("a light that turns red on the way round a thing (REQ-028)", () => {
  /** A car that has claimed the junction 100 m along its lane, and where it is after 6 s of this light. */
  function comes(gap: number, light: "red" | "amber" | "green") {
    const graph = graphOf([
      lane([[1.5, 0], [1.5, -100]] as const, 50, [1], { to: 0 }), // prettier-ignore
      lane([[1.5, -100], [1.5, -110]] as const, 50, [2], { j: 0 }), // prettier-ignore
      lane([[1.5, -110], [1.5, -300]] as const, 50, [], { to: 1 }), // prettier-ignore
    ]);
    const pass = { width: 1, until: 130, onward: true as const };
    const start = { s: 100 - 1.95 - gap, speed: 8, shift: 1, reserved: 0, byLight: true, pass };
    const item = car(graph, start);
    for (let i = 0; i < 6 / DT; i++)
      stepTraffic(graph, [item], DT, input({ trafficLightState: () => light }));
    return [item.lane > 0, item.reserved];
  }

  it("stops the car while it still can, and then others may have the junction", () => {
    expect([comes(20, "red"), comes(20, "amber")]).toEqual([
      [false, undefined],
      [false, undefined],
    ]);
  });

  it("lets it go on when it cannot stop any more, or at green", () => {
    expect([comes(3, "red")[0], comes(20, "green")[0]]).toEqual([true, true]);
  });
});

describe("walls beside a car that moves sideways (REQ-028)", () => {
  const pass = { width: 2, until: 120, onward: true as const, slow: true as const };

  it("are not touched at any speed, also between a creep and the full one", () => {
    const seen = [0.8, 1.5, 2.2, 3].map((speed) => {
      const graph = street();
      const item = car(graph, { speed, pass: { ...pass } });
      // A post close to its left side, 1.5 m before its front.
      const post = { x: 0.3, z: -103.5, heading: 0, halfLength: 0.1, halfWidth: 0.1 };
      let least = Infinity;
      for (let i = 0; i < 5 / DT; i++) {
        stepTraffic(graph, [item], DT, input({ wall: wallsOf([post]) }));
        least = Math.min(least, boxGap(boxAt(item, carPose(graph, item)), post));
      }
      return [least >= 0, item.shift > 0.5, item.speed];
    });
    expect(seen).toEqual(seen.map(() => [true, true, 0]));
  });

  it("hold it for 5 s at most, as it cannot stand there for good", () => {
    const graph = street();
    const item = car(graph, { speed: 2, pass: { ...pass } });
    // The walls refuse each move, but not the place where it stands.
    const wall = (from: Pose, to: Pose) => (from.x === to.x && from.z === to.z ? undefined : {});
    const at = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / DT); i++)
        stepTraffic(graph, [item], DT, input({ wall }));
      return item.s;
    };
    expect(at(4.9)).toBe(100);
    expect(at(3)).toBeGreaterThan(100.5);
  });
});

describe("the outline of a car beside its lane (REQ-028)", () => {
  it("turns by 0.1 rad in one step at most, also round a corner", () => {
    const graph = graphOf([
      lane([[0, 0], [0, -20], [20, -30], [60, -30]] as const, 30, [], { to: 0 }), // prettier-ignore
    ]);
    const pass = { width: 2, until: 45, onward: true as const, slow: true as const };
    const item = car(graph, { s: 6, speed: 3, pass });
    let [before, most, moved] = [carPose(graph, item).heading, 0, 0];
    for (let i = 0; i < 20 / DT && item.s < 50; i++) {
      stepTraffic(graph, [item], DT, input());
      const { heading } = carPose(graph, item);
      const turn = Math.abs(Math.atan2(Math.sin(heading - before), Math.cos(heading - before)));
      [before, most, moved] = [heading, Math.max(most, turn), Math.max(moved, item.shift)];
    }
    expect([most <= 0.1 + 1e-9, most > 0.05, moved, item.s >= 50]).toEqual([true, true, 2, true]);
  });
});

describe("the arc of a car that turns round (REQ-028)", () => {
  it("is left free by one that arrives in the middle of it, so that both go on", () => {
    // The front of the other car is so far (m) before the outermost place of the arc, at this speed (m/s).
    const starts = [
      [1, 2],
      [1, 3],
      [2, 4],
      [2, 5],
      [3, 7],
    ] as const;
    const seen = starts.map(([before, speed]) => {
      const graph = street();
      const from = { x: 1.5, z: -200, heading: Math.PI };
      const to = { x: -1.5, z: -200, heading: 0 };
      const turn = { lane: 1, s: LENGTH - 200, back: 0, from, to, radius: 4.5, done: 0 };
      const item = car(graph, { id: 1, s: 200, turn });
      const comes = car(graph, { id: 2, lane: 1, s: LENGTH - 206 - 2 - before, speed });
      let least = Infinity;
      for (let i = 0; i < 8 / DT && item.turn; i++) {
        stepTraffic(graph, [item, comes], DT, input());
        const box = boxAt(comes, carPose(graph, comes));
        for (let done = turn.done; done <= turnLength(turn); done += 0.5)
          least = Math.min(least, boxGap(box, boxAt(item, turnPose(turn, done))));
      }
      return [least > 0.3, item.turn];
    });
    expect(seen).toEqual(starts.map(() => [true, undefined]));
  });
});

describe("a bus that gets past nowhere (REQ-028)", () => {
  it("stays known in each step, so that the street before it stays closed", () => {
    const graph = street();
    const blockages = createBlockages(graph);
    const obstacles = [wreck(1.5, 200), wreck(-1.5, 200)];
    const bus = car(graph, { id: 1, variant: BUS, s: 188 });
    const next = car(graph, { id: 2, s: 178 });
    const given = input({ obstacles, blockages, wall: wallsOf(fences(3)) });
    let live = [bus, next];
    const known: boolean[] = [];
    for (let i = 0; i < 60 / DT; i++) {
      live = stepTraffic(graph, live, DT, given);
      known.push(blockages.isKnown(carPose(graph, bus)));
    }
    const first = known.indexOf(true);
    expect([first * DT > 20, first * DT < 30, known.slice(first).every(Boolean)]).toEqual([
      true,
      true,
      true,
    ]);
  });
});

describe("the end of a turn (REQ-028)", () => {
  it("does not jump aside when the car began to turn beside its lane", () => {
    const graph = street();
    const turn = {
      ...{ lane: 1, s: 200, back: 0, radius: 3.6, done: 0 },
      from: { x: 0, z: -200, heading: Math.PI },
      to: { x: -1.5, z: -200, heading: 0 },
    };
    const against = wreck(1.5, 210);
    const item = car(graph, { s: 200, shift: 1.5, lean: 0.2, turn, against, held: 6 });
    let [last, jump] = [carPose(graph, item), 0];
    for (let i = 0; i < 12 / DT; i++) {
      stepTraffic(graph, [item], DT, input());
      const pose = carPose(graph, item);
      jump = Math.max(jump, Math.abs(pose.x - last.x));
      last = pose;
    }
    expect([item.turn, item.lane, item.shift, jump < 0.3]).toEqual([undefined, 1, 0, true]);
    // Nor does it remember the wall that held it before.
    expect([item.against, item.held]).toEqual([undefined, 0]);
  });
});
