// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-091: when the crowd may grow and when it must shrink, by times made by hand.
import { describe, expect, it, vi } from "vitest";
import type { Game } from "../../../src/game/features";
import type { Load } from "../../../src/game/frame";
import { createParts } from "../../../src/guard/parts";
import {
  createCardClock,
  createGovernor,
  createMeter,
  openGovernor,
  type Computer,
} from "../../../src/npc/governor";
import { LEVELS, type CrowdReading, type CrowdState } from "../../../src/npc/levels";
import type { SizeState } from "../../../src/look/pictureSize";
import type { QualitySetting } from "../../../src/look/quality";
import type { People } from "../../../src/npc/scene";
import { gameOfOne } from "../game/players";

const SPARE: CrowdReading = { busy: 5, card: 10, late: 0, median: 16.7 };
const FULL: CrowdReading = { busy: 10, card: 10, late: 0, median: 16.7 };
const LOAD: CrowdReading = { busy: 14, card: 10, late: 0.1, median: 16.7 };
const WINDOW = 2;

/** A governor, and a clock that moves one window at a time. */
function rule(quality: QualitySetting = "high") {
  const governor = createGovernor(3, quality);
  let at = 0;
  const windows = (count: number, reading: CrowdReading | undefined, chase = false) => {
    for (let i = 0; i < count; i++) governor.window(reading, (at += WINDOW), chase);
    return governor.level;
  };
  return { governor, windows, now: () => at };
}

describe("REQ-091 the rule", () => {
  it("adds a level after five windows in a row below the budget, up to the last one", () => {
    const { governor, windows } = rule();
    expect([governor.level, governor.reason]).toEqual([0, "start"]);
    expect(windows(4, SPARE)).toBe(0);
    expect(windows(1, SPARE)).toBe(1);
    expect([governor.reason, governor.grows]).toEqual(["spare", true]);
    expect(windows(4, SPARE)).toBe(1);
    expect(windows(1, SPARE)).toBe(2);
    expect(windows(50, SPARE)).toBe(2);
    expect(governor.changes).toEqual([
      { at: 10, from: 0, to: 1, reason: "spare" },
      { at: 20, from: 1, to: 2, reason: "spare" },
    ]);
  });

  it.each<[string, CrowdReading, boolean]>([
    ["just in the budget", { busy: 9, card: 12, late: 0.01, median: 16.7 }, true],
    ["without a time of the card", { busy: 9, card: undefined, late: 0, median: 16.7 }, true],
    ["with a busy processor", { busy: 9.1, card: 10, late: 0, median: 16.7 }, false],
    ["with a busy card", { busy: 5, card: 12.1, late: 0, median: 16.7 }, false],
    ["with late pictures", { busy: 5, card: 10, late: 0.011, median: 16.7 }, false],
  ])("%s: may the crowd grow?", (_, reading, grows) => {
    const { governor, windows } = rule();
    expect(windows(5, reading)).toBe(grows ? 1 : 0);
    expect(governor.grows).toBe(grows);
  });

  /** The clock of the display: an idle computer with a card that nobody knows. */
  const clock = (median: number): CrowdReading => ({ busy: 5, card: undefined, late: 0, median });

  it.each<[string, QualitySetting, number, boolean]>([
    ["120 pictures per second", "high", 8.3, true],
    ["59.9 pictures per second", "high", 16.69, true],
    // Some browsers tell the time in whole ms: 16, 17, 17.
    ["60 pictures per second, in whole ms", "high", 17, true],
    ["the end of the tolerance", "high", 17.53, true],
    ["just too slow", "high", 17.54, false],
    ["a display of 50 Hz", "high", 20, false],
    ["30 pictures per second", "high", 33.4, false],
    ["30 pictures per second", "low", 33.4, true],
    ["30 pictures per second, in whole ms", "low", 34, true],
    ["the end of the tolerance", "low", 35.06, true],
    ["just too slow", "low", 35.08, false],
    ["20 pictures per second", "low", 50, false],
  ])("%s on %s quality (%d ms): may the crowd grow?", (_, quality, median, grows) => {
    const { governor, windows } = rule(quality);
    expect(windows(5, clock(median))).toBe(grows ? 1 : 0);
    expect(governor.grows).toBe(grows);
  });

  it.each<[string, QualitySetting, Partial<CrowdReading>, boolean]>([
    ["an idle computer", "high", { median: 50 }, false],
    ["an idle computer whose card nobody knows", "high", { median: 50, card: undefined }, false],
    ["work at the limit", "high", { median: 50, busy: 8, card: 11 }, false],
    ["a busy processor", "high", { median: 50, busy: 8.1 }, true],
    ["a busy card", "high", { median: 50, card: 11.1 }, true],
    ["a busy card, just too slow", "high", { median: 17.54, card: 11.1 }, true],
    ["a busy card in the budget", "high", { median: 17.53, card: 12.1 }, false],
    ["a busy card in the budget", "low", { median: 33.4, card: 12.1 }, false],
    ["a busy card", "low", { median: 50, card: 11.1 }, true],
  ])("a slow clock with %s on %s quality: load? %#", (_, quality, reading, load) => {
    const { governor, windows } = rule(quality);
    windows(5, SPARE);
    expect(windows(50, { ...SPARE, card: 5, ...reading })).toBe(load ? 0 : 1);
    expect(governor.changes).toHaveLength(load ? 2 : 1);
  });

  it("lets nobody new in at the budget and begins to count again", () => {
    const { governor, windows } = rule();
    windows(5, SPARE);
    windows(4, SPARE);
    expect(windows(1, FULL)).toBe(1);
    expect(governor.grows).toBe(false);
    expect(windows(4, SPARE)).toBe(1);
    expect(governor.grows).toBe(true);
    expect(windows(1, SPARE)).toBe(2);
  });

  it("takes a level away after three windows of load, not after two", () => {
    const { governor, windows } = rule();
    windows(10, SPARE);
    expect(windows(2, LOAD)).toBe(2);
    expect(governor.grows).toBe(false);
    expect(windows(1, FULL)).toBe(2);
    expect(windows(2, LOAD)).toBe(2);
    expect(windows(1, LOAD)).toBe(1);
    expect([governor.reason, governor.grows]).toEqual(["load", false]);
    expect(windows(3, LOAD)).toBe(0);
  });

  it("never goes below the numbers of the start", () => {
    const { governor, windows } = rule();
    expect(windows(100, LOAD)).toBe(0);
    expect(governor.changes).toEqual([]);
  });

  it.each<[string, CrowdReading, boolean]>([
    ["the processor alone", { busy: 13.1, card: 5, late: 0, median: 16.7 }, true],
    ["the processor at the limit", { busy: 13, card: 5, late: 0.05, median: 16.7 }, false],
    ["late pictures and a busy processor", { busy: 8.1, card: 5, late: 0.051, median: 16.7 }, true],
    ["late pictures and a busy card", { busy: 5, card: 11.1, late: 0.051, median: 16.7 }, true],
    [
      "late pictures, and nobody knows the card",
      { busy: 5, card: undefined, late: 0.051, median: 16.7 },
      true,
    ],
    // Another program or heat: fewer people would not help.
    [
      "late pictures with little work of the game",
      { busy: 8, card: 11, late: 1, median: 16.7 },
      false,
    ],
  ])("load is %s: %#", (_, reading, load) => {
    const { windows } = rule();
    windows(5, SPARE);
    expect(windows(3, reading)).toBe(load ? 0 : 1);
  });

  it("waits a minute after a fall before anybody new comes", () => {
    const { governor, windows, now } = rule();
    windows(5, SPARE);
    windows(3, LOAD);
    const fell = now();
    while (now() < fell + 58) {
      expect(windows(1, SPARE)).toBe(0);
      expect(governor.grows).toBe(false);
    }
    expect(windows(1, SPARE)).toBe(1);
    expect(governor.grows).toBe(true);
  });

  it.each([
    // The first level uses up the spare time: it holds.
    { base: 6.5, cost: 3, steps: [1] },
    // The measured cost of a level, and room for all of them.
    { base: 6.5, cost: 0.7, steps: [1, 2] },
    // A level that costs far more than any measured one: too much twice, then it stays closed.
    { base: 3.5, cost: 5, steps: [1, 2, 1, 2, 1] },
    { base: 8.5, cost: 5, steps: [1, 0, 1, 0] },
  ])("does not swing in an hour with $base ms and $cost ms for each level", (load) => {
    const { governor, windows } = rule();
    for (let i = 0; i < 1800; i++)
      windows(1, { busy: load.base + load.cost * governor.level, card: 5, late: 0, median: 16.7 });
    expect(governor.changes.map(({ to }) => to)).toEqual(load.steps);
  });

  it("closes only the level that was too much", () => {
    const { governor, windows } = rule();
    windows(10, SPARE);
    windows(3, LOAD);
    windows(35, SPARE);
    windows(3, LOAD);
    expect(governor.level).toBe(1);
    expect(windows(200, SPARE)).toBe(1);
    // The one below was never too much twice.
    windows(3, LOAD);
    expect(windows(200, SPARE)).toBe(1);
  });

  it("does not grow in a chase, but still shrinks", () => {
    const { governor, windows } = rule();
    expect(windows(20, SPARE, true)).toBe(0);
    expect(governor.grows).toBe(false);
    windows(5, SPARE);
    expect(windows(3, LOAD, true)).toBe(0);
  });

  it("tells the animals how much time there is, also on the first level", () => {
    const { governor, windows } = rule();
    expect(governor.mood).toBe("hold");
    windows(1, SPARE);
    expect(governor.mood).toBe("rise");
    windows(1, FULL);
    expect(governor.mood).toBe("hold");
    windows(1, LOAD);
    expect(governor.mood).toBe("pause");
    windows(1, LOAD);
    expect(governor.mood).toBe("pause");
    // The third window in a row, and as long as it lasts.
    windows(1, LOAD);
    expect(governor.mood).toBe("fall");
    windows(5, LOAD);
    expect([governor.level, governor.mood]).toEqual([0, "fall"]);
    // A time that says nothing changes nothing, and the count begins again after it.
    windows(1, undefined);
    expect(governor.mood).toBe("fall");
    windows(2, LOAD);
    expect(governor.mood).toBe("pause");
    // The minute of rest after a fall is for the crowd: it does not say that time is short.
    windows(1, SPARE);
    expect(governor.mood).toBe("rise");
  });

  it("goes on with the fall of the animals after the level has fallen", () => {
    const { governor, windows } = rule();
    windows(5, SPARE);
    expect(windows(3, LOAD)).toBe(0);
    expect(governor.mood).toBe("fall");
    windows(1, LOAD);
    expect(governor.mood).toBe("fall");
    windows(1, SPARE);
    expect([governor.grows, governor.mood]).toEqual([false, "rise"]);
  });

  it("a chase is no lack of time for the animals", () => {
    const { governor, windows } = rule();
    windows(1, SPARE, true);
    expect([governor.grows, governor.mood]).toEqual([false, "rise"]);
  });

  it("does not count a time without a reading, and begins again after it", () => {
    const { windows } = rule();
    windows(4, SPARE);
    windows(1, undefined);
    expect(windows(4, SPARE)).toBe(0);
    expect(windows(1, SPARE)).toBe(1);
    windows(2, LOAD);
    windows(1, undefined);
    expect(windows(2, LOAD)).toBe(1);
  });
});

describe("REQ-091 the times", () => {
  type Sums = { -readonly [K in keyof Load]: Load[K] };
  /** `count` pictures of `ms` with `work` ms of work each. */
  const play = (load: Sums, count: number, ms: number, work: number) => {
    load.busy += count * work;
    load.drawn += count;
    load.intervals = [...load.intervals, ...Array<number>(count).fill(ms)].slice(-120);
  };
  const empty = (): Sums => ({ busy: 0, drawn: 0, refused: 0, intervals: [] });

  it("tells the work for each 1/60 s, whatever the clock of the display", () => {
    for (const [rate, work, busy] of [
      [60, 6, 6],
      [120, 6, 12],
      // Half the pictures: the work of one of them counts, or a game that is too slow would look idle.
      [30, 18, 18],
    ] as const) {
      const load = empty();
      const meter = createMeter(load);
      play(load, 50, 1000 / rate, 99);
      meter.start();
      play(load, 2 * rate, 1000 / rate, work);
      const reading = meter.read(2, 4);
      expect(reading.busy).toBeCloseTo(busy, 9);
      expect(reading.card).toBeCloseTo(rate === 120 ? 8 : 4, 9);
      expect(reading.late).toBe(0);
    }
  });

  it("knows nothing of the card without its time", () => {
    const load = empty();
    const meter = createMeter(load);
    play(load, 120, 16.7, 5);
    expect(meter.read(2, undefined).card).toBeUndefined();
  });

  it("takes a single long picture for no load, and several ones for late", () => {
    const load = empty();
    const meter = createMeter(load);
    play(load, 119, 16.7, 5);
    play(load, 1, 400, 5);
    expect(meter.read(2, 5).late).toBe(0);
    play(load, 6, 33.4, 5);
    expect(meter.read(2, 5).late).toBeCloseTo(6 / 120, 9);
  });

  it("takes 1.5 times the clock of the display as the border", () => {
    const load = empty();
    const meter = createMeter(load);
    play(load, 100, 10, 1);
    play(load, 10, 15, 1);
    expect(meter.read(1, 1).late).toBe(0);
    play(load, 10, 15.1, 1);
    expect(meter.read(1, 1).late).toBeCloseTo(9 / 120, 9);
  });

  it("REQ-073 tells the time for each picture that was drawn, whoever held the others up", () => {
    for (const [rate, drawn, refused, pace] of [
      [60, 120, 0, 1000 / 60],
      [240, 480, 0, 1000 / 240],
      [60, 10, 110, 200],
      [240, 20, 460, 100],
      // Not one picture in the whole window.
      [60, 0, 120, 2000],
    ] as const) {
      const load = empty();
      const meter = createMeter(load);
      play(load, 7, 5, 1);
      meter.start();
      play(load, drawn, 1000 / rate, 1);
      load.refused += refused;
      expect(meter.read(2, 4).pace).toBeCloseTo(pace, 9);
    }
  });

  it("counts the pictures that the card has refused", () => {
    const load = empty();
    const meter = createMeter(load);
    load.refused = 7;
    meter.start();
    play(load, 90, 16.7, 5);
    load.refused += 30;
    expect(meter.read(2, 5).late).toBeCloseTo(30 / 120, 9);
  });

  it("reads nothing out of a time without a picture", () => {
    const meter = createMeter(empty());
    expect(meter.read(2, 5)).toEqual({ busy: 0, card: 5, late: 0, median: 0, pace: 2000 });
  });

  it("tells the time between two pictures that half of them keep", () => {
    const load = empty();
    const meter = createMeter(load);
    play(load, 61, 16.7, 5);
    play(load, 59, 400, 5);
    expect(meter.read(2, 5).median).toBe(16.7);
    play(load, 120, 33.4, 5);
    expect(meter.read(2, 5).median).toBe(33.4);
  });
});

describe("REQ-091 the clock of the card", () => {
  const TIMER = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
  /** A card that finishes a query when the test says so. */
  function card(timer: typeof TIMER | null = TIMER) {
    const done = new Map<object, number>();
    const state = { disjoint: false, lost: false, next: 0 };
    const gl = {
      ...{ QUERY_RESULT: 1, QUERY_RESULT_AVAILABLE: 2 },
      getExtension: vi.fn(() => timer),
      isContextLost: () => state.lost,
      createQuery: vi.fn(() => ({ id: state.next++ })),
      ...{
        beginQuery: vi.fn<(kind: number) => void>(),
        endQuery: vi.fn(),
        deleteQuery: vi.fn<(query: object) => void>(),
      },
      getParameter: () => state.disjoint,
      getQueryParameter: (query: object, what: number) =>
        what === 2 ? done.has(query) : (done.get(query) as number),
    };
    const clock = createCardClock(gl as unknown as WebGL2RenderingContext);
    const pictures = (count: number) => {
      for (let i = 0; i < count; i++) {
        clock.begin();
        clock.end();
      }
    };
    /** The card is done with the query of this number after `ms`. */
    const finish = (index: number, ms: number) =>
      done.set(gl.createQuery.mock.results[index]?.value as object, ms * 1e6);
    return { gl, clock, state, pictures, finish };
  }

  it("asks for the time of every eighth picture and gives the mean of those that are done", () => {
    const { gl, clock, pictures, finish } = card();
    pictures(17);
    expect(gl.beginQuery.mock.calls.map(([kind]) => kind)).toEqual(Array(3).fill(0x88bf));
    expect(gl.endQuery).toHaveBeenCalledTimes(3);
    expect(clock.take()).toBeUndefined();
    finish(0, 8);
    finish(1, 12);
    expect(clock.take()).toBeCloseTo(10, 9);
    expect(gl.deleteQuery).toHaveBeenCalledTimes(2);
    // Each time counts once.
    expect(clock.take()).toBeUndefined();
    finish(2, 5);
    expect(clock.take()).toBeCloseTo(5, 9);
  });

  it("knows no time without the timer of the card", () => {
    const { gl, clock, pictures } = card(null);
    pictures(20);
    expect(gl.createQuery).not.toHaveBeenCalled();
    expect(clock.take()).toBeUndefined();
  });

  it("drops the times during which the card changed its clock", () => {
    const { gl, clock, state, pictures, finish } = card();
    pictures(1);
    finish(0, 8);
    state.disjoint = true;
    expect(clock.take()).toBeUndefined();
    expect(gl.deleteQuery).toHaveBeenCalledTimes(1);
  });

  it("forgets the pictures of a time that does not count", () => {
    const { gl, clock, pictures, finish } = card();
    pictures(1);
    finish(0, 50);
    clock.forget();
    expect(gl.deleteQuery).toHaveBeenCalledTimes(1);
    expect(clock.take()).toBeUndefined();
  });

  /** The numbers of the deleted questions, in their order. */
  const deleted = ({ gl }: ReturnType<typeof card>) =>
    gl.deleteQuery.mock.calls.map(([query]) => (query as { id: number }).id);

  it("counts every question of a window, and deletes each one once", () => {
    const all = card();
    for (let i = 0; i < 15; i++) {
      all.pictures(8);
      all.finish(i, i + 1);
    }
    expect(deleted(all)).toEqual([...Array(14).keys()]);
    expect(all.clock.take()).toBeCloseTo(8, 9);
    expect(deleted(all)).toEqual([...Array(15).keys()]);
    // The same context: no question was dropped.
    expect(all.gl.getExtension).toHaveBeenCalledTimes(1);
    all.clock.forget();
    expect(deleted(all)).toHaveLength(15);
  });

  it("deletes the questions that it drops", () => {
    const all = card();
    all.pictures(8 * 4);
    expect(deleted(all)).toEqual([]);
    all.pictures(1);
    expect(deleted(all)).toEqual([0, 1, 2, 3]);
    all.clock.forget();
    expect(deleted(all)).toEqual([0, 1, 2, 3, 4]);
  });

  it("drops the whole window when the card changed its clock in it", () => {
    const all = card();
    all.pictures(8);
    all.finish(0, 8);
    all.pictures(1);
    all.state.disjoint = true;
    expect(all.clock.take()).toBeUndefined();
    expect(deleted(all)).toEqual([0, 1]);
    all.state.disjoint = false;
    expect(all.clock.take()).toBeUndefined();
  });

  it("forgets the times that it has collected, too", () => {
    const all = card();
    all.pictures(8);
    all.finish(0, 50);
    all.pictures(1);
    all.clock.forget();
    expect(all.clock.take()).toBeUndefined();
    expect(deleted(all)).toEqual([0, 1]);
  });

  it("ends and deletes the question of a picture that broke off", () => {
    const all = card();
    all.clock.begin();
    all.clock.forget();
    expect(all.gl.endQuery).toHaveBeenCalledTimes(1);
    expect(deleted(all)).toEqual([0]);
    all.clock.end();
    expect(all.gl.endQuery).toHaveBeenCalledTimes(1);
  });

  it("asks nothing of a lost card", () => {
    const { gl, state, pictures } = card();
    state.lost = true;
    pictures(20);
    expect(gl.createQuery).not.toHaveBeenCalled();
  });

  it("begins again with a new context, whose old questions never get an answer", () => {
    const { gl, clock, pictures, finish } = card();
    pictures(8 * 4);
    expect(gl.createQuery).toHaveBeenCalledTimes(4);
    expect(gl.getExtension).toHaveBeenCalledTimes(1);
    pictures(1);
    expect(gl.getExtension).toHaveBeenCalledTimes(2);
    expect(gl.createQuery).toHaveBeenCalledTimes(5);
    finish(4, 7);
    expect(clock.take()).toBeCloseTo(7, 9);
  });

  it("knows no time any more when the new context has no timer", () => {
    const { gl, clock, pictures } = card();
    pictures(8 * 4);
    gl.getExtension.mockReturnValue(null);
    pictures(20);
    expect(gl.createQuery).toHaveBeenCalledTimes(4);
    expect(clock.take()).toBeUndefined();
  });

  it("ends no question that it did not ask", () => {
    const { gl, clock, pictures } = card();
    pictures(3);
    clock.end();
    expect(gl.endQuery).toHaveBeenCalledTimes(1);
  });
});

describe("REQ-091 the governor in the game", () => {
  type Step = Parameters<Game["frame"]["give"]>[2];
  /** A game with a made-up clock: each picture takes 1/60 s and `work` ms. */
  function game(driven = false, browser = false, nobody = false, quality: QualitySetting = "high") {
    const load = { busy: 0, drawn: 0, refused: 0, intervals: [] as number[] };
    const now = { ticks: 0 };
    const clock = { ms: 1000 };
    const at = { x: 0, z: 0, speed: 0, height: 0, state: "foot" };
    const mode = { ground: "walk", flying: false };
    const eye = { x: 0, y: 3, z: 0 };
    const police = { phase: "idle" as string | undefined };
    const computer = {
      quality,
      // A card that needs 9 ms for each picture and knows it at once.
      gl: {
        ...{ QUERY_RESULT: 1, QUERY_RESULT_AVAILABLE: 2 },
        getExtension: () => ({ TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }),
        isContextLost: () => false,
        createQuery: vi.fn(() => ({})),
        ...{ beginQuery: vi.fn(), endQuery: vi.fn(), deleteQuery: vi.fn() },
        getParameter: () => false,
        getQueryParameter: (_: object, what: number) => (what === 2 ? true : 9e6),
      } as unknown as WebGL2RenderingContext,
      menu: false,
      rests: () => computer.menu,
      begin: (): void => undefined,
      end: (): void => undefined,
      mood: undefined as Computer["mood"],
      ...{ smooth: () => true, share: 1 },
    };
    let slot: Step | undefined;
    const seen: { crowd?: CrowdState; pictureSize?: SizeState } = {};
    const errors: unknown[] = [];
    const parts = createParts((_, error) => errors.push(error));
    let listener: ((people: People) => void) | undefined;
    const layer = () => {
      const want = vi.fn();
      const isProtected = vi.fn((id: number) => id === 7);
      const people = { simulation: { want }, protection: { isProtected } } as unknown as People;
      return { want, isProtected, people };
    };
    const first = layer();
    openGovernor(
      gameOfOne({
        ...{ computer: computer as Computer, guard: parts },
        frame: {
          ...{ now, load },
          give: (list: string, name: string, work: Step) => {
            expect([list, name]).toEqual(["step", "governor"]);
            expect(slot).toBeUndefined();
            slot = work;
            return () => (slot = undefined);
          },
        },
        view: {
          add: (values: typeof seen) => {
            Object.defineProperties(seen, Object.getOwnPropertyDescriptors(values));
          },
        },
        onPeople: (next: (people: People) => void) => {
          listener = next;
          if (!nobody) next(first.people);
        },
        place: () => at,
        camera: { position: eye, quaternion: { x: 0, y: 0, z: 0, w: 1 } },
        play: { mode, session: { wreck: undefined }, car: {} },
        police: {
          get patrol() {
            return police.phase && { phase: police.phase };
          },
        },
      }),
      ...(browser ? [] : [{ driven, now: () => clock.ms }]),
    );
    const picture = (work: number, ms = 1000 / 60) => {
      clock.ms += ms;
      now.ticks += 1;
      load.busy += work;
      load.drawn += 1;
      load.intervals.push(ms);
      if (load.intervals.length > 120) load.intervals.shift();
      const { guard, run } = slot ?? {};
      if (run) guard?.run(() => run(now as Parameters<typeof run>[0]), undefined);
    };
    const seconds = (time: number, work: number) => {
      for (let i = 0; i < time * 60; i++) picture(work);
    };
    return {
      ...{ load, mode, clock, at, eye, police, computer, parts, errors, first, layer, picture },
      seconds,
      get size() {
        return seen.pictureSize as NonNullable<typeof seen.pictureSize>;
      },
      get crowd() {
        return seen.crowd as NonNullable<typeof seen.crowd>;
      },
      get slot() {
        return slot;
      },
      restart: (people: People) => listener?.(people),
    };
  }
  /** Until the first level: 5 s to settle and five windows of 2 s; and a little for rounding. */
  const FIRST = 15.2;

  it("raises the crowd while there is time, and tells what it saw", () => {
    const g = game();
    expect(g.first.want).toHaveBeenLastCalledWith(LEVELS.high[0], true, expect.any(Function));
    g.seconds(14.5, 5);
    expect(g.crowd).toMatchObject({ level: 0, levels: 3, most: LEVELS.high[0], reason: "start" });
    g.seconds(FIRST - 14.5, 5);
    expect(g.crowd).toMatchObject({ level: 1, most: LEVELS.high[1], reason: "spare", grows: true });
    expect(g.crowd.reading?.busy).toBeCloseTo(5, 0);
    expect(g.crowd.reading).toMatchObject({ card: undefined, late: 0 });
    expect(g.crowd.changes).toHaveLength(1);
    expect(g.first.want).toHaveBeenLastCalledWith(LEVELS.high[1], true, expect.any(Function));
    // Whoever takes part in something stays.
    const stays = g.first.want.mock.lastCall?.[2] as (id: number) => boolean;
    expect([stays(7), stays(8)]).toEqual([true, false]);
  });

  it.each<[QualitySetting, number, number]>([
    ["high", 1000 / 30, 0],
    ["high", 50, 0],
    ["low", 1000 / 30, 2],
    ["low", 50, 0],
  ])("on %s quality with a steady %d ms the level is %d after a minute", (quality, ms, level) => {
    const g = game(false, false, false, quality);
    for (let i = 0; i < 60_000 / ms; i++) g.picture(6, ms);
    expect(g.crowd).toMatchObject({ level, reading: { late: 0 } });
    expect(g.crowd.reading?.median).toBeCloseTo(ms, 6);
  });

  it.each([
    { work: 6, level: 1, reason: "spare" },
    { work: 12, level: 0, reason: "load" },
  ])("a clock that gets slow with $work ms of work leaves level $level", ({ work, ...left }) => {
    const g = game();
    g.seconds(FIRST, 5);
    expect(g.crowd.level).toBe(1);
    for (let i = 0; i < 20 * 60; i++) g.picture(work, 50);
    expect(g.crowd).toMatchObject({ ...left, grows: false, reading: { late: 0 } });
    expect(g.crowd.reading?.median).toBeCloseTo(50, 6);
  });

  it("keeps the rule of the quality after an error", () => {
    const g = game(false, false, false, "low");
    g.parts.breakNext("crowd governor");
    for (let i = 0; i < 30 * 30; i++) g.picture(6, 1000 / 30);
    expect(g.errors).toHaveLength(1);
    expect(g.crowd.level).toBe(2);
  });

  it("tells its mood to other parts, and nothing once it is off", () => {
    const g = game();
    g.seconds(FIRST, 5);
    expect(g.computer.mood?.()).toBe("rise");
    g.seconds(3, 15);
    expect(g.computer.mood?.()).toBe("pause");
    for (let i = 0; i < 3; i++) {
      g.parts.breakNext("crowd governor");
      g.picture(5);
    }
    expect(g.slot).toBeUndefined();
    expect(g.computer.mood).toBeUndefined();
  });

  it("lowers it under lasting load", () => {
    const g = game();
    g.seconds(FIRST, 5);
    g.seconds(8.2, 15);
    expect(g.crowd).toMatchObject({ level: 0, reason: "load", grows: false });
    expect(g.first.want).toHaveBeenLastCalledWith(LEVELS.high[0], false, expect.any(Function));
  });

  it.each<[string, (g: ReturnType<typeof game>, on: boolean) => void]>([
    ["a menu or a part that loads", (g, on) => (g.computer.menu = on)],
    ["a house", (g, on) => (g.at.state = on ? "inside" : "foot")],
    ["the airplane", (g, on) => (g.mode.flying = on)],
  ])("%s is no load and no spare time, and 5 s after it do not count, either", (_, set) => {
    const g = game();
    g.seconds(FIRST, 5);
    set(g, true);
    g.seconds(60, 15);
    expect(g.crowd.level).toBe(1);
    set(g, false);
    // The slow pictures of the first seconds after it.
    g.seconds(4.8, 15);
    g.seconds(9.5, 5);
    expect(g.crowd.level).toBe(1);
    g.seconds(1, 5);
    expect(g.crowd.level).toBe(2);
  });

  it("a hidden page is no load", () => {
    const g = game();
    g.seconds(14, 5);
    g.picture(5, 600_000);
    g.seconds(14, 5);
    expect(g.crowd.level).toBe(0);
    g.seconds(1.5, 5);
    expect(g.crowd.level).toBe(1);
  });

  it("a jump of the player begins a new count, a fast drive does not", () => {
    const g = game();
    // 200 km/h
    for (let i = 0; i < 14 * 60; i++) {
      g.at.x += 200 / 3.6 / 60;
      g.picture(5);
    }
    g.at.x += 61;
    g.seconds(14, 5);
    expect(g.crowd.level).toBe(0);
    g.at.x += 59;
    g.seconds(1.5, 5);
    expect(g.crowd.level).toBe(1);
  });

  it("pictures that are all very long are load, not breaks", () => {
    const g = game();
    g.seconds(FIRST, 5);
    for (let i = 0; i < 30; i++) g.picture(550, 600);
    expect(g.crowd.level).toBe(0);
  });

  it("does not grow in a chase", () => {
    const g = game();
    g.police.phase = "chasing";
    g.seconds(40, 5);
    expect(g.crowd.level).toBe(0);
    g.police.phase = undefined;
    g.seconds(10.5, 5);
    expect(g.crowd.level).toBe(1);
  });

  it("gives a new layer of people the numbers of now", () => {
    const g = game();
    g.seconds(FIRST, 5);
    const next = g.layer();
    g.restart(next.people);
    expect(next.want).toHaveBeenCalledExactlyOnceWith(LEVELS.high[1], true, expect.any(Function));
    g.first.want.mockClear();
    g.seconds(3, 5);
    expect(g.first.want).not.toHaveBeenCalled();
    expect(next.want.mock.calls.length).toBeGreaterThan(1);
  });

  it("waits for people who are away for a moment", () => {
    const g = game(false, false, true);
    g.seconds(FIRST, 5);
    expect(g.crowd.level).toBe(1);
    const next = g.layer();
    g.restart(next.people);
    expect(next.want).toHaveBeenCalledExactlyOnceWith(LEVELS.high[1], true, expect.any(Function));
  });

  it("starts again after an error, and leaves the numbers of the start when it goes off", () => {
    const g = game();
    const clock = g.computer.begin;
    g.seconds(FIRST, 5);
    g.parts.breakNext("crowd governor");
    g.picture(5);
    expect(g.errors).toHaveLength(1);
    expect(g.crowd.level).toBe(0);
    expect(g.first.want).toHaveBeenLastCalledWith(LEVELS.high[0], true, expect.any(Function));
    g.seconds(FIRST, 5);
    expect(g.crowd.level).toBe(1);
    for (let i = 0; i < 2; i++) {
      g.parts.breakNext("crowd governor");
      g.picture(5);
    }
    expect(g.slot).toBeUndefined();
    expect(g.first.want).toHaveBeenLastCalledWith(LEVELS.high[0], true, expect.any(Function));
    expect(g.computer.begin).not.toBe(clock);
    expect(g.crowd).toMatchObject({ level: 0, reason: "start" });
    // A new layer of people needs nothing: it begins with the numbers of the start.
    const next = g.layer();
    g.restart(next.people);
    expect(next.want).not.toHaveBeenCalled();
  });

  it("measures the card around each picture", () => {
    const g = game();
    const gl = g.computer.gl as unknown as { createQuery: ReturnType<typeof vi.fn> };
    for (let i = 0; i < 9; i++) {
      g.computer.begin();
      g.computer.end();
    }
    expect(gl.createQuery).toHaveBeenCalledTimes(2);
    // Those pictures came before the times count; the next ones do.
    g.seconds(6, 5);
    for (let i = 0; i < 9; i++) {
      g.computer.begin();
      g.computer.end();
    }
    g.seconds(2, 5);
    expect(g.crowd.reading?.card).toBeCloseTo(9, 0);
  });

  it("leaves no question on the card when it stops", () => {
    const g = game();
    const gl = g.computer.gl as unknown as Record<string, ReturnType<typeof vi.fn>>;
    g.seconds(6, 5);
    g.computer.begin();
    g.computer.end();
    expect(gl.deleteQuery).not.toHaveBeenCalled();
    g.parts.breakNext("crowd governor");
    g.picture(5);
    expect(gl.deleteQuery).toHaveBeenCalledExactlyOnceWith(gl.createQuery?.mock.results[0]?.value);
  });

  it("asks the browser for the time and whether a test drives it", () => {
    vi.stubGlobal("navigator", { webdriver: true });
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const g = game(false, true);
    expect(g.crowd.pretend).toBeTypeOf("function");
    const play = (from: number, to: number) => {
      for (let ms = from; ms < to; ms += 16) {
        now.mockReturnValue(ms);
        g.picture(5);
      }
    };
    // 5 s from the start, and then a window of 2 s.
    play(1016, 7900);
    expect(g.crowd.reading).toBeUndefined();
    play(7900, 8200);
    expect(g.crowd.reading?.busy).toBeCloseTo(5, 0);
    now.mockRestore();
    vi.unstubAllGlobals();
  });

  it("takes made-up times only from a test, on the clock of the steps", () => {
    expect(game().crowd.pretend).toBeUndefined();
    const g = game(true);
    // The real times of a test computer say nothing.
    g.crowd.pretend?.({ busy: 4, card: undefined, late: 0 });
    for (let i = 0; i < FIRST * 60; i++) g.picture(900, 1000);
    expect(g.crowd).toMatchObject({ level: 1, reading: { busy: 4, late: 0 } });
    g.crowd.pretend?.({ busy: 20, card: undefined, late: 0.5 });
    for (let i = 0; i < 8.2 * 60; i++) g.picture(1, 1000);
    expect(g.crowd).toMatchObject({ level: 0, reason: "load" });
  });

  it("takes a made-up time without a clock for one in the budget, and else its own", () => {
    const g = game(true);
    g.crowd.pretend?.({ busy: 4, card: undefined, late: 0 });
    g.seconds(8, 5);
    expect(g.crowd).toMatchObject({ grows: true, reading: { median: 16.7 } });
    g.crowd.pretend?.({ busy: 4, card: undefined, late: 0, median: 33.4 });
    g.seconds(4, 5);
    expect(g.crowd).toMatchObject({ grows: false, reading: { median: 33.4 } });
  });

  /** From now on each window shows a card that needs so many ms for a picture. */
  const slowCard = (g: ReturnType<typeof game>, card: number) =>
    g.crowd.pretend?.({ busy: 5, card, late: 0, median: Math.max(16.7, card) });
  /** The player goes on for so many seconds. */
  function walk(g: ReturnType<typeof game>, time: number) {
    for (let i = 0; i < time * 60; i++) {
      g.eye.x += 0.05;
      g.picture(5);
    }
    return g.computer.share;
  }

  it("REQ-073 the picture gets smaller after the crowd, and is sharp again before it grows", () => {
    const g = game(true);
    slowCard(g, 8);
    walk(g, FIRST);
    expect(g.crowd.level).toBe(1);
    slowCard(g, 30);
    while (g.crowd.level > 0) expect(walk(g, 1)).toBe(1);
    expect(walk(g, 8)).toBe(0.85);
    expect(g.size).toMatchObject({ share: 0.85, changes: [{ from: 1, to: 0.85, reason: "load" }] });
    // The smaller picture helps, and the minute of rest after the fall of the crowd goes by.
    slowCard(g, 19);
    expect(walk(g, 70)).toBe(0.85);
    // Time enough again, also for new people, but the picture comes first.
    slowCard(g, 8);
    let seconds = 0;
    while (walk(g, 1) < 1) {
      expect([g.crowd.level, g.crowd.grows]).toEqual([0, false]);
      if (++seconds > 100) throw new Error("the picture stays small");
    }
    // Ten seconds with room would be enough for the next level.
    expect(seconds).toBeGreaterThan(12);
    walk(g, 80);
    expect([g.computer.share, g.crowd.level]).toEqual([1, 2]);
  });

  it("REQ-073 new people come when the load goes while the player stands", () => {
    const g = game(true);
    slowCard(g, 30);
    expect(walk(g, 14)).toBe(0.85);
    g.seconds(60, 5);
    expect([g.computer.share, g.crowd.grows]).toEqual([1, false]);
    slowCard(g, 8);
    g.seconds(20, 5);
    expect(g.crowd).toMatchObject({ grows: true, level: 1 });
  });

  it("REQ-073 a menu counts for the size of the picture, too", () => {
    const g = game(true);
    slowCard(g, 30);
    walk(g, 9);
    g.computer.menu = true;
    walk(g, 60);
    g.computer.menu = false;
    expect(walk(g, 10)).toBe(1);
    expect(walk(g, 4)).toBe(0.85);
  });

  it("REQ-073 the picture has its full size again when this part goes off", () => {
    const g = game(true);
    slowCard(g, 30);
    expect(walk(g, 14)).toBe(0.85);
    g.parts.breakNext("crowd governor");
    g.picture(5);
    expect(g.computer.share).toBe(1);
    expect(g.size).toEqual({ share: 1, changes: [] });
  });
});
