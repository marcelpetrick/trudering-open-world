// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: when an errand is offered, started, stopped and rewarded.
import { describe, expect, it, vi } from "vitest";
import {
  CONFIRM_STEPS,
  RESULT_STEPS,
  createDirector,
  type Person,
} from "../../../src/missions/director";
import type { MissionPlayer } from "../../../src/missions/mission";
import type { Place } from "../../../src/missions/places";
import { createHighScores } from "../../../src/missions/score";
import { createRng } from "../../../src/rng";
import { taskText } from "../../../src/ui/missionText";
import { createStreets, type StreetSearches } from "../../../src/missions/streets";
import { graphOf, lane } from "../npc/fixtures";
import { longStreet, memory, place } from "./fixtures";

const BAKERY = place("bakery", 300, 0);
const PHARMACY = place("pharmacy", 400, 0);
const SCHOOL = place("school", -500, 0);
const WORKSHOP = place("car_repair", 50, 0);
const PLACES = [BAKERY, PHARMACY, SCHOOL, WORKSHOP];

const walking = (x: number, change: Partial<MissionPlayer> = {}): MissionPlayer => ({
  mode: "walk",
  pogo: false,
  x,
  z: 0,
  speed: 0,
  ...change,
});

function game(
  places: readonly Place[] = PLACES,
  people: () => readonly Person[] = () => [],
  streets: StreetSearches = longStreet(),
) {
  const storage = memory();
  const scores = createHighScores(() => storage);
  const director = createDirector({
    places,
    streets,
    home: { x: 0, z: 0 },
    rng: createRng(3),
    scores,
    people,
  });
  const stand = (player: MissionPlayer, steps = 10) => {
    for (let step = 0; step < steps; step++) director.step(player);
  };
  /** Runs along the street at 4 m/s, or at another speed in m/s. */
  const run = (from: number, to: number, change: Partial<MissionPlayer> = {}) => {
    const speed = change.speed ?? 4;
    const steps = Math.ceil((Math.abs(to - from) * 60) / speed);
    for (let step = 1; step <= steps; step++) {
      director.step(walking(from + ((to - from) * step) / steps, { speed, ...change }));
    }
  };
  return { director, scores, storage, stand, run };
}

describe("the offer at the start place", () => {
  it("shows with its text only while the player is within 6 m on foot", () => {
    const { director, stand } = game();
    expect(director.view).toMatchObject({ phase: "idle", news: undefined });
    stand(walking(5.9), 1);
    const { view } = director;
    expect(view.phase).toBe("offered");
    expect(view.from).toBe("home");
    expect(view.errand && taskText(view.errand)).toBe("Buy bread at bakery 300 and bring it home.");
    expect(view.news).toEqual({ kind: "offer", errand: view.errand });
    stand(walking(6.1));
    expect(director.view).toMatchObject({ phase: "idle", errand: undefined, from: undefined });
  });

  it("works in the car within 10 m below 10 km/h, and not in the fly view", () => {
    const { director, stand } = game();
    stand(walking(9.9, { mode: "car", speed: 2.7 }));
    expect(director.view.phase).toBe("offered");
    stand(walking(9.9, { mode: "car", speed: 2.8 }));
    expect(director.view.phase).toBe("idle");
    stand(walking(0, { mode: "fly" }));
    expect(director.view.phase).toBe("idle");
  });

  it("stays the same until it is accepted, then the next errand takes its turn", () => {
    const { director, stand } = game();
    stand(walking(0));
    const first = director.view.errand;
    stand(walking(20));
    stand(walking(0));
    expect(director.view.errand).toBe(first);
    const ids: (string | undefined)[] = [];
    for (let turn = 0; turn < 3; turn++) {
      ids.push(director.view.errand?.id);
      director.press();
      director.press();
      director.press();
      stand(walking(0));
    }
    // There is no supermarket, and the way to school is only a task of a pedestrian.
    expect(ids).toEqual(["bread", "medicine", "bread"]);
  });

  it("offers nothing without a place in reach", () => {
    const { director, stand } = game([WORKSHOP]);
    stand(walking(0));
    expect(director.view).toMatchObject({ phase: "idle", goal: undefined });
    director.press();
    expect(director.view.phase).toBe("idle");
  });
});

describe("a running errand", () => {
  it("does not start before the first step or away from the start", () => {
    const { director, stand } = game();
    director.press();
    expect(director.view.phase).toBe("idle");
    stand(walking(0), 2);
    // The offer still shows for up to ten steps, but the start is out of reach.
    director.step(walking(30));
    expect(director.view.phase).toBe("offered");
    director.press();
    expect(director.view.phase).toBe("offered");
  });

  it("shows the target, the distance along the streets, the route and the game time", () => {
    const { director, stand } = game();
    stand(walking(0));
    expect(director.view.goal).toEqual({ x: 0, z: 0 });
    director.press();
    expect(director.view).toMatchObject({
      phase: "running",
      target: { name: "bakery 300", x: 300, z: 0 },
      goal: { name: "bakery 300", x: 300, z: 0 },
      reached: 0,
      seconds: 0,
      metres: undefined,
      route: undefined,
      confirming: false,
      news: { kind: "start", target: { name: "bakery 300" } },
    });
    stand(walking(0), 90);
    expect(director.view.seconds).toBe(1.5);
    expect(director.view.metres).toBeCloseTo(303, 6);
    expect(director.view.route?.at(-1)).toEqual({ x: 300, z: 0 });
  });

  it("counts each checkpoint, then shows the result and stores it", () => {
    const { director, stand, run, scores, storage } = game();
    stand(walking(0));
    director.press();
    const errand = director.view.errand;
    run(0, 300);
    expect(director.view).toMatchObject({
      phase: "running",
      reached: 1,
      target: { name: "Home" },
      news: { kind: "checkpoint", name: "bakery 300", next: { name: "Home" } },
    });
    run(300, 0);
    const { result, news } = director.view;
    expect(director.view).toMatchObject({
      phase: "finished",
      ended: "finished",
      target: undefined,
      route: undefined,
      metres: undefined,
    });
    expect(news).toEqual({ kind: "finished", result });
    expect(result?.errand).toBe(errand);
    // 300 m to the shop and 294 m back at 4 m/s: home counts 6 m before the start.
    expect(result?.seconds).toBeCloseTo(148.5, 1);
    expect(result?.targetSeconds).toBeCloseTo(198, 1);
    expect(result?.points).toBe(921);
    expect(result?.rank).toBe(1);
    expect(scores.list).toEqual([
      {
        errand: "bread",
        place: "bakery 300",
        points: 921,
        seconds: result?.seconds,
        targetSeconds: result?.targetSeconds,
      },
    ]);
    expect(storage.values.size).toBe(1);
  });

  it("runs on in the fly view", () => {
    const { director, stand } = game();
    stand(walking(0));
    director.press();
    stand(walking(0, { mode: "fly" }), 60);
    expect(director.view).toMatchObject({ phase: "running", seconds: 1 });
  });
});

describe("the result", () => {
  function finished() {
    const played = game();
    played.stand(walking(0));
    played.director.press();
    // An open question to stop the errand ends with it.
    played.director.press();
    played.stand(walking(300), 1);
    expect(played.director.view.confirming).toBe(true);
    played.stand(walking(0), 1);
    expect(played.director.view).toMatchObject({ phase: "finished", confirming: false });
    return played;
  }

  it("has no rank and no stored score when the player only jumped", () => {
    const { director, scores } = finished();
    expect(director.view.result).toMatchObject({ points: 0, targetSeconds: 0, rank: undefined });
    expect(scores.list).toEqual([]);
  });

  it("closes by itself, and only then the next errand is offered", () => {
    const { director, stand } = finished();
    stand(walking(0), RESULT_STEPS - 1);
    expect(director.view.phase).toBe("finished");
    stand(walking(0), 1);
    expect(director.view).toMatchObject({ phase: "idle", result: undefined });
    stand(walking(0));
    expect(director.view.errand?.id).toBe("medicine");
  });

  it("closes with closeResult and with the errand key", () => {
    const { director, stand } = finished();
    director.closeResult();
    expect(director.view.phase).toBe("idle");
    stand(walking(0));
    expect(director.view.phase).toBe("offered");
    const other = finished();
    other.director.press();
    expect(other.director.view.phase).toBe("idle");
  });
});

describe("stopping an errand", () => {
  it("needs a second press within 3 s", () => {
    const { director, stand } = game();
    stand(walking(0));
    director.press();
    director.press();
    expect(director.view).toMatchObject({ confirming: true, news: { kind: "confirm" } });
    stand(walking(0), CONFIRM_STEPS);
    expect(director.view).toMatchObject({ phase: "running", confirming: false });
    director.press();
    expect(director.view.phase).toBe("running");
    stand(walking(0), CONFIRM_STEPS - 1);
    expect(director.view.confirming).toBe(true);
    director.press();
    expect(director.view).toMatchObject({
      phase: "idle",
      ended: "aborted",
      confirming: false,
      news: { kind: "aborted" },
    });
  });

  it("fails at once for the police, and only a running errand does (REQ-100)", () => {
    const { director, stand } = game();
    director.fail();
    stand(walking(0));
    director.fail();
    expect(director.view.phase).toBe("offered");
    director.press();
    stand(walking(0));
    director.fail();
    expect(director.view).toMatchObject({
      ...{ phase: "idle", ended: "aborted", confirming: false, news: { kind: "aborted" } },
    });
  });

  it("starts the next errand without a question", () => {
    const { director, stand } = game();
    stand(walking(0));
    for (let press = 0; press < 3; press++) director.press();
    stand(walking(0));
    director.press();
    expect(director.view).toMatchObject({ phase: "running", confirming: false, ended: undefined });
  });
});

describe("the task of a pedestrian", () => {
  const at = (x: number, change: Partial<Person> = {}): Person => ({
    id: 7,
    x,
    z: 0,
    busy: false,
    ...change,
  });

  it("is offered within 3 m of someone and starts there", () => {
    let people = [at(103.1)];
    const { director, stand } = game(PLACES, () => people);
    stand(walking(100));
    expect(director.view.phase).toBe("idle");
    people = [at(200, { id: 1 }), at(102.9), at(102, { id: 8, busy: true })];
    stand(walking(100));
    expect(director.view).toMatchObject({
      phase: "offered",
      from: "person",
      errand: {
        id: "school",
        start: { x: 102.9, z: 0 },
        checkpoints: [{ name: "school -500", x: -500, z: 0 }],
      },
    });
    director.press();
    expect(director.view.phase).toBe("running");
    stand(walking(-500), 1);
    expect(director.view.phase).toBe("finished");
    // The errand at the start place still waits.
    director.closeResult();
    stand(walking(0));
    expect(director.view.errand?.id).toBe("bread");
  });

  it("asks the nearest one", () => {
    const { director, stand } = game(PLACES, () => [at(102, { id: 1 }), at(101, { id: 2 })]);
    stand(walking(100));
    expect(director.view.errand?.start).toEqual({ x: 101, z: 0 });
  });

  it("needs a player who stands on foot, off the pogo stick", () => {
    const { director, stand } = game(PLACES, () => [at(101)]);
    for (const change of [
      { speed: 0.5 },
      { pogo: true },
      { mode: "car" },
      { mode: "fly" },
    ] as const) {
      stand(walking(100, change));
      expect(director.view.phase, JSON.stringify(change)).toBe("idle");
    }
    stand(walking(100, { speed: 0.4 }));
    expect(director.view.phase).toBe("offered");
  });

  it("stays while the pedestrian walks on, and ends when one jumps aside, is far away or gone", () => {
    let people = [at(101)];
    const { director, stand } = game(PLACES, () => people);
    const again = () => {
      people = [at(101)];
      stand(walking(100));
      expect(director.view.phase).toBe("offered");
    };
    again();
    const { errand } = director.view;
    people = [at(109.9)];
    stand(walking(100, { speed: 1 }));
    expect(director.view.errand).toBe(errand);
    people = [at(110.1)];
    stand(walking(100));
    expect(director.view.phase).toBe("idle");
    again();
    people = [at(101, { busy: true })];
    stand(walking(100));
    expect(director.view.phase).toBe("idle");
    again();
    people = [];
    stand(walking(100));
    expect(director.view.phase).toBe("idle");
    again();
    // Out of reach of the start, next to the same person.
    people = [at(110)];
    stand(walking(108, { speed: 1 }));
    expect(director.view.phase).toBe("idle");
  });

  it("asks each person once when there is no school in reach", () => {
    const { director, stand } = game([BAKERY], () => [at(101)]);
    stand(walking(100), 100);
    expect(director.view.phase).toBe("idle");
  });

  it("gives way to the errand at the start place and to a running one", () => {
    const people = vi.fn(() => [at(1)]);
    const { director, stand } = game(PLACES, people);
    stand(walking(0));
    expect(director.view.from).toBe("home");
    director.press();
    stand(walking(100), 100);
    expect(people).not.toHaveBeenCalled();
  });
});

describe("the searches of the street network (REQ-073)", () => {
  /** A street from x = -3000 to 3000 in lanes of 10 m, one after the other: 601 corners. */
  function counted() {
    const lanes = Array.from({ length: 600 }, (_, k) =>
      lane(
        [
          [10 * k - 3000, 0],
          [10 * k - 2990, 0],
        ],
        30,
        k < 599 ? [k + 1] : [],
        { to: 0 },
      ),
    );
    const streets = createStreets(graphOf(lanes).lanes);
    /** Whole searches, and the corners that each search in parts may follow in one go. */
    const work = { whole: [] as number[], parts: [] as number[] };
    const counting: StreetSearches = {
      toward(target) {
        work.whole.push(target.x);
        return streets.toward(target);
      },
      search(target) {
        const search = streets.search(target);
        return {
          run(corners) {
            if (corners === Infinity) work.whole.push(target.x);
            else work.parts.push(corners);
            return search.run(corners);
          },
        };
      },
    };
    return { counting, work };
  }
  const SECOND_SCHOOL = place("school", 900, 0);
  const all = [BAKERY, PHARMACY, SCHOOL, SECOND_SCHOOL];

  it("are done once per school while the world loads, and never when people ask", () => {
    const { counting, work } = counted();
    let people: Person[] = [];
    const { director, stand } = game(all, () => people, counting);
    // The start place, both schools, and the shop of the first errand.
    expect(work.whole.toSorted((a, b) => a - b)).toEqual([-500, 0, 300, 900]);
    work.whole.length = 0;
    const schools = new Set<string | undefined>();
    for (const [id, x] of [100, 200, 1500, 350, -120].entries()) {
      people = [{ id, x, z: 0, busy: false }];
      stand(walking(x));
      expect(director.view.errand?.start).toEqual({ x, z: 0 });
      schools.add(director.view.errand?.place.name);
    }
    expect([...schools].toSorted()).toEqual(["school -500", "school 900"]);
    // The way shows in the next steps, from the search that is there.
    director.press();
    stand(walking(-120), 40);
    expect(director.view.metres).toBeGreaterThan(300);
    expect(work).toEqual({ whole: [], parts: [] });
  });

  it("go on in small parts for the next errand of the start place", () => {
    const { counting, work } = counted();
    const { director, stand } = game(all, undefined, counting);
    work.whole.length = 0;
    const ids: (string | undefined)[] = [];
    for (let round = 0; round < 3; round++) {
      stand(walking(0), 20);
      ids.push(director.view.errand?.id);
      expect(director.view.goal).toEqual({ x: 0, z: 0 });
      director.press();
      // The search runs beside the errand: one part per step.
      for (let step = 0; step < 20; step++) {
        const before = work.parts.length;
        stand(walking(0), 1);
        expect(work.parts.length - before).toBeLessThanOrEqual(1);
      }
      stand(walking(director.view.target?.x ?? NaN));
      stand(walking(0));
      expect(director.view.phase).toBe("finished");
      director.closeResult();
    }
    expect(ids).toEqual(["bread", "medicine", "bread"]);
    expect(work.whole).toEqual([]);
    expect(Math.max(...work.parts)).toBeLessThanOrEqual(200);
    // 601 corners take four parts; a shop that is still known takes none.
    expect(work.parts.length).toBeGreaterThanOrEqual(4);
  });

  it("keep the start on the map while the next errand is not ready", () => {
    const { counting } = counted();
    const { director, stand } = game(all, undefined, counting);
    stand(walking(0));
    for (let press = 0; press < 3; press++) director.press();
    expect(director.view).toMatchObject({ phase: "idle", ended: "aborted", goal: { x: 0, z: 0 } });
    stand(walking(0), 20);
    expect(director.view.errand?.id).toBe("medicine");
  });
});

describe("a workshop", () => {
  it("shows while the car stands there, also during an errand", () => {
    const { director, stand } = game();
    stand(walking(45, { mode: "car" }));
    expect(director.view.workshop).toBe(WORKSHOP);
    expect(director.view.news).toEqual({ kind: "workshop", place: WORKSHOP });
    const { news } = director.view;
    stand(walking(46, { mode: "car" }));
    expect(director.view.news).toBe(news);
    stand(walking(45));
    expect(director.view.workshop).toBeUndefined();
    stand(walking(0));
    director.press();
    stand(walking(50, { mode: "car" }));
    expect(director.view).toMatchObject({ phase: "running", workshop: { id: WORKSHOP.id } });
  });
});
