// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: when the picture gets smaller and when it is sharp again, on made-up computers.
import { describe, expect, it } from "vitest";
import { createFramesInFlight } from "../../../src/look/framesInFlight";
import { createPictureSize, SHARES } from "../../../src/look/pictureSize";
import type { QualitySetting } from "../../../src/look/quality";
import { createMeter } from "../../../src/npc/governor";
import type { Reading } from "../../../src/npc/levels";

/** What one picture costs (ms): the card for its pixels at the full size and for the rest. */
interface Machine {
  readonly pixels: number;
  readonly rest: number;
  readonly busy: number;
  /** False: the browser does not tell the time of the card. */
  readonly tells?: boolean;
}
const FAST: Machine = { pixels: 5, rest: 3, busy: 5 };
const SLOW_CARD: Machine = { pixels: 24, rest: 4, busy: 6 };
const SLOW_PROCESSOR: Machine = { pixels: 5, rest: 3, busy: 30 };
const CLOCK = 1000 / 60;
const WINDOW = 2;

/** A game of `rate` steps per second, whose windows show what this computer needs. */
function play(quality: QualitySetting = "high", rate = 60) {
  const size = createPictureSize(quality);
  const now = { machine: FAST, level: 0, moves: true, indoors: false, calm: true };
  let [steps, metres, sum, from] = [0, 0, 0, 0];
  const cost = (share: number) => {
    const { pixels, rest, busy } = now.machine;
    const card = rest + pixels * share ** 2;
    return { card, pace: Math.max(CLOCK, card, busy) };
  };
  function step() {
    steps += 1;
    if (now.moves) metres += 1 / rate;
    const { card, pace } = cost(size.share);
    sum += pace;
    if (steps - from === WINDOW * rate) {
      const { busy, tells = true } = now.machine;
      const pace = sum / (WINDOW * rate);
      const late = 1 - CLOCK / pace;
      size.window({ busy, card: tells ? card : undefined, late, median: CLOCK, pace }, now.level);
      [sum, from] = [0, steps];
    }
    const { indoors, calm } = now;
    size.picture(steps / rate, { view: [metres, 0, 0], indoors, calm });
  }
  return {
    ...{ size, now },
    /** The game goes on for so many seconds; the share of the size after them. */
    seconds(time: number, change: Partial<typeof now> = {}) {
      Object.assign(now, change);
      for (let i = 0; i < Math.round(time * rate); i++) step();
      return size.share;
    },
    /** A menu, a house, a hidden page or a lost card: the window says nothing. */
    pause() {
      size.window(undefined, now.level);
      [sum, from] = [0, steps];
    },
    get steps() {
      return size.changes.map(({ from, to, reason }) => [from, to, reason]);
    },
  };
}

describe("REQ-073 the size of the picture", () => {
  it("gets smaller on a slow card, one step at a time, until the pictures are fluid", () => {
    const g = play();
    // 28 ms at the full size, 21.3 ms at 85 %, 15.8 ms at 70 %.
    expect(g.seconds(60, { machine: SLOW_CARD })).toBe(0.7);
    expect(g.steps).toEqual([
      [1, 0.85, "load"],
      [0.85, 0.7, "load"],
    ]);
  });

  it("has three steps, and stays at the full size on a fast card", () => {
    expect(SHARES).toEqual([1, 0.85, 0.7]);
    const g = play();
    expect(g.seconds(600)).toBe(1);
    expect(g.steps).toEqual([]);
    expect(g.size.small).toBe(false);
  });

  it("waits for three slow windows after 4 s on the move", () => {
    const g = play();
    // The window from 4 s to 6 s is the first one that counts.
    expect(g.seconds(9.9, { machine: SLOW_CARD })).toBe(1);
    expect(g.seconds(0.2)).toBe(0.85);
    expect(g.size.small).toBe(true);
    expect(g.size.changes).toEqual([{ at: 10, from: 1, to: 0.85, reason: "load" }]);
  });

  it("acts after the crowd: not before that has gone down to its first level", () => {
    const g = play();
    expect(g.seconds(60, { machine: SLOW_CARD, level: 1 })).toBe(1);
    expect(g.seconds(5.9, { level: 0 })).toBe(1);
    expect(g.seconds(0.2)).toBe(0.85);
  });

  it("does not try when it knows that the processor is slow", () => {
    const g = play();
    expect(g.seconds(600, { machine: SLOW_PROCESSOR })).toBe(1);
    expect(g.seconds(600, { machine: { ...SLOW_PROCESSOR, tells: false } })).toBe(1);
    // Both are slow, but the card is not the slower one.
    expect(g.seconds(600, { machine: { pixels: 24, rest: 4, busy: 29 } })).toBe(1);
    expect(g.steps).toEqual([]);
  });

  it("goes back and stays when two trials do not help", () => {
    const g = play();
    // Something else holds the pictures up, and the browser does not tell the time of the card.
    const paced = (from: number) => {
      const reading: Reading = { busy: 5, card: undefined, late: 0.5, median: CLOCK, pace: 33 };
      let windows = from;
      return (count: number) => {
        for (let i = 0; i < count; i++) {
          g.size.window(reading, 0);
          for (let j = 0; j < 4; j++) {
            windows += 0.5;
            g.size.picture(windows, { view: [windows], indoors: false, calm: true });
          }
        }
      };
    };
    const play33 = paced(0);
    play33(400);
    expect(g.steps).toEqual([
      [1, 0.85, "load"],
      [0.85, 1, "no gain"],
      [1, 0.85, "load"],
      [0.85, 1, "no gain"],
    ]);
    const [first, back, second] = g.size.changes.map(({ at }) => at);
    // One window that began before the change, and two of the trial.
    expect((back as number) - (first as number)).toBe(6);
    // The second trial comes a minute later.
    expect((second as number) - (back as number)).toBeGreaterThanOrEqual(60);
  });

  it.each<[string, number, number]>([
    ["just enough", 27.6, 0.85],
    ["not enough", 27.7, 1],
  ])("a trial has to gain 8 %%: %s", (_, pace, share) => {
    const size = createPictureSize("high");
    let now = 0;
    const window = (pace: number) => {
      size.window({ busy: 5, card: undefined, late: 0.4, median: CLOCK, pace }, 0);
      for (let i = 0; i < 4; i++)
        size.picture((now += 0.5), { view: [now], indoors: false, calm: true });
    };
    while (size.share === 1) window(30);
    for (let i = 0; i < 3; i++) window(pace);
    expect(size.share).toBe(share);
  });

  it("keeps the step that helped when the next one does not", () => {
    const g = play();
    // From 85 % on something else needs 24 ms.
    const card: Machine = { pixels: 24, rest: 4, busy: 6, tells: false };
    g.seconds(12, { machine: card });
    expect(g.size.share).toBe(0.85);
    g.seconds(400, { machine: { pixels: 0, rest: 24, busy: 6, tells: false } });
    expect(g.steps.slice(1)).toEqual([
      [0.85, 0.7, "load"],
      [0.7, 0.85, "no gain"],
      [0.85, 0.7, "load"],
      [0.7, 0.85, "no gain"],
    ]);
    expect(g.size.share).toBe(0.85);
  });

  it("is sharp again step by step when the load has gone, each time after a longer wait", () => {
    const g = play();
    g.seconds(60, { machine: SLOW_CARD });
    g.seconds(200, { machine: FAST });
    expect(g.steps.slice(2)).toEqual([
      [0.7, 0.85, "spare"],
      [0.85, 1, "spare"],
    ]);
    const [, , first, second] = g.size.changes.map(({ at }) => at);
    expect((first as number) - 60).toBe(20);
    // 40 s, and the window that began before the change.
    expect((second as number) - (first as number)).toBe(42);
  });

  /** A card of unknown time that makes pictures late. */
  const UNKNOWN = { card: undefined, late: 0.06, pace: 20 };

  it.each<[string, Partial<Reading>, boolean]>([
    // The next larger size has 1.38 times the pixels.
    ["the card has room for the larger size", { card: 8.67 }, true],
    ["the card has a little less than that", { card: 8.68 }, false],
    // 120 pictures per second: the reading tells the work for two of them.
    ["the card has room on a fast display", { card: 17.34, pace: 1000 / 120 }, true],
    ["the card has a little less there", { card: 17.36, pace: 1000 / 120 }, false],
    ["the card is unknown, and the pictures are fluid", { ...UNKNOWN, pace: 17.5 }, true],
    ["the card is unknown, and the pictures are not", { ...UNKNOWN, pace: 17.6 }, false],
    ["the card is unknown and keeps up with a slow display", { ...UNKNOWN, late: 0.05 }, true],
    ["the processor needs the time", { ...UNKNOWN, pace: 19, busy: 11.4 }, true],
    ["the processor needs less of it", { ...UNKNOWN, pace: 19, busy: 11.3 }, false],
  ])("%s: does it get larger again?", (_, now, larger) => {
    const g = play();
    g.seconds(16.1, { machine: { pixels: 20, rest: 0, busy: 5 } });
    expect(g.size.share).toBe(1);
    g.seconds(20, { machine: { pixels: 24, rest: 0, busy: 5 } });
    expect(g.size.share).toBe(0.85);
    for (let i = 0; i < 9; i++)
      g.size.window({ busy: 5, card: 5, late: 0, median: CLOCK, pace: CLOCK, ...now }, 0);
    // The windows of a trial are over, so nine of them are one too few.
    g.seconds(0.02);
    expect(g.size.share).toBe(0.85);
    g.size.window({ busy: 5, card: 5, late: 0, median: CLOCK, pace: CLOCK, ...now }, 0);
    g.seconds(0.02);
    expect(g.size.share).toBe(larger ? 1 : 0.85);
  });

  it.each<[QualitySetting, number, boolean]>([
    ["high", 21, false],
    ["high", 21.1, true],
    ["low", 42, false],
    ["low", 42.1, true],
  ])("on %s quality a picture of %s ms is too slow: %s", (quality, rest, smaller) => {
    const g = play(quality);
    g.seconds(30, { machine: { pixels: 0, rest, busy: 1 } });
    expect(g.steps.length > 0).toBe(smaller);
  });

  it.each<[string, Partial<Reading>, boolean]>([
    ["the card works most of the time", { card: 21 }, true],
    ["the card rests for a third of it", { card: 20.9 }, false],
    ["the processor works as long as the card", { card: 25, busy: 25 }, false],
    ["nobody knows the card, and the processor rests", { ...UNKNOWN, pace: 30, busy: 17.9 }, true],
    ["nobody knows the card, and the processor works", { ...UNKNOWN, pace: 30, busy: 18 }, false],
    ["nobody knows the card, and the rhythm is steady", { ...UNKNOWN, pace: 30, late: 0 }, true],
    ["the same, and the processor works", { ...UNKNOWN, pace: 30, late: 0, busy: 18 }, false],
    ["the card is known to rest in a steady rhythm", { card: 20, late: 0 }, false],
    ["the card refuses most of the pictures", { card: 160, late: 0.9, pace: 160 }, true],
  ])("pictures of 30 ms, and %s: does it get smaller?", (_, reading, smaller) => {
    const size = createPictureSize("high");
    for (let i = 1; i <= 20 && size.share === 1; i++) {
      size.window({ busy: 5, card: 30, late: 0, median: CLOCK, pace: 30, ...reading }, 0);
      for (let j = 1; j <= 4; j++)
        size.picture(2 * i + j / 2, { view: [2 * i + j / 2], indoors: false, calm: true });
    }
    expect(size.share).toBe(smaller ? 0.85 : 1);
  });
});

describe("REQ-073 standing still is always sharp", () => {
  /** On the move at 70 % on a slow card. */
  function small() {
    const g = play();
    g.seconds(60, { machine: SLOW_CARD });
    expect(g.size.share).toBe(0.7);
    return g;
  }

  it("has the full size after half a second, and until the player has moved for a while", () => {
    const g = small();
    expect(g.seconds(0.4, { moves: false })).toBe(0.7);
    expect(g.seconds(0.2)).toBe(1);
    // The load still asks for less, so nobody new may come.
    expect(g.size.small).toBe(true);
    expect(g.seconds(60)).toBe(1);
    expect(g.seconds(7.9, { moves: true })).toBe(1);
    expect(g.seconds(0.6)).toBe(0.7);
    expect(g.steps.slice(2)).toEqual([
      [0.7, 1, "rest"],
      [1, 0.7, "move"],
    ]);
  });

  it("never gets smaller while the player stands still", () => {
    const g = play();
    expect(g.seconds(600, { machine: SLOW_CARD, moves: false })).toBe(1);
    expect(g.steps).toEqual([]);
  });

  it("a slow walk and a slow turn are moves, a tremble is none", () => {
    const g = small();
    const at = (view: number, times: number) => {
      for (let i = 1; i <= times; i++)
        g.size.picture(60 + i / 10, { view: [view * i], indoors: false, calm: true });
      return g.size.share;
    };
    expect(at(0.02, 100)).toBe(0.7);
    expect(at(0.0001, 100)).toBe(1);
  });

  it("stays sharp when the load has gone in the meantime", () => {
    const g = small();
    g.seconds(10, { moves: false });
    g.seconds(20, { machine: FAST });
    expect(g.seconds(120, { moves: true })).toBe(1);
    expect(g.steps.at(-1)).toEqual([0.7, 1, "rest"]);
    expect(g.size.small).toBe(false);
  });

  it("waits longer after each way back up, and forgets that after a minute at one size", () => {
    const g = play();
    g.seconds(60, { machine: SLOW_CARD });
    const waits = [];
    for (let i = 0; i < 6; i++) {
      g.seconds(20, { moves: false });
      const from = g.size.changes.length;
      let seconds = 0;
      while (g.size.changes.length === from) {
        g.seconds(0.5, { moves: true });
        seconds += 0.5;
      }
      waits.push(Math.round(seconds));
      g.seconds(5);
    }
    // 60 s with two changes: the first wait is already twice as long.
    expect(waits).toEqual([8, 16, 32, 32, 32, 32]);
    g.seconds(60);
    g.seconds(20, { moves: false });
    expect(g.seconds(3.9, { moves: true })).toBe(1);
    expect(g.seconds(0.6)).toBe(0.7);
  });

  it("is sharp in a house, also for a player who walks about", () => {
    const g = small();
    expect(g.seconds(0.1, { indoors: true })).toBe(1);
    expect(g.seconds(60)).toBe(1);
  });

  it("changes nothing in a jump, a crash or beside a late picture, but right after it", () => {
    const g = play();
    expect(g.seconds(60, { machine: SLOW_CARD, calm: false })).toBe(1);
    expect(g.seconds(0.02, { calm: true })).toBe(0.85);
    expect(g.seconds(1.5, { moves: false, calm: false })).toBe(0.85);
    expect(g.seconds(0.02, { calm: true })).toBe(1);
  });

  it("is sharp after 2 s of standing still, also where no moment is a calm one", () => {
    // For example in an airplane that stands on a roof.
    const g = small();
    expect(g.seconds(1.9, { moves: false, calm: false })).toBeLessThan(1);
    expect(g.seconds(0.2)).toBe(1);
    // On the move it waits for a calm moment again.
    expect(g.seconds(30, { moves: true })).toBe(1);
  });
});

describe("REQ-073 times that say nothing", () => {
  it("begins to count again after a hidden page, a menu or a lost graphics card", () => {
    const g = play();
    g.seconds(8.1, { machine: SLOW_CARD });
    g.pause();
    expect(g.seconds(5.9)).toBe(1);
    expect(g.seconds(0.2)).toBe(0.85);
  });

  it("begins a trial again, too", () => {
    const g = play();
    g.seconds(10.1, { machine: { ...SLOW_CARD, tells: false } });
    expect(g.size.share).toBe(0.85);
    // The first window of the trial is over. The new context has another card, which gains nothing.
    g.seconds(4);
    g.pause();
    g.seconds(2, { machine: { pixels: 0, rest: 28, busy: 6, tells: false } });
    expect(g.size.share).toBe(0.85);
    g.seconds(2.1);
    expect(g.steps.at(-1)).toEqual([0.85, 1, "no gain"]);
  });

  it("a player back from a menu waits until the full size was seen to be too much", () => {
    const g = play();
    g.seconds(60, { machine: SLOW_CARD });
    g.seconds(20, { moves: false });
    g.now.moves = true;
    // A row of menus: no window ends.
    for (let i = 0; i < 20; i++) {
      g.seconds(1.5);
      g.pause();
    }
    expect(g.size.share).toBe(1);
    expect(g.seconds(2.1)).toBe(0.7);
  });
});

describe("REQ-073 it never swings", () => {
  it("changes a few times in an hour under a load that comes and goes", () => {
    const g = play("high", 4);
    for (let i = 0; i < 60; i++) {
      g.seconds(30, { machine: SLOW_CARD });
      g.seconds(30, { machine: FAST });
    }
    expect(g.steps.length).toBeLessThanOrEqual(12);
  });

  it("a card at each load comes to rest: no change in the second half of an hour", () => {
    for (let pixels = 0; pixels <= 60; pixels += 2)
      for (const tells of [true, false]) {
        const g = play("high", 4);
        g.seconds(1800, { machine: { pixels, rest: 4, busy: 6, tells } });
        const late = g.size.changes.length;
        g.seconds(1800);
        // Without the time of the card it has to try from time to time, each 320 s at most.
        expect(g.size.changes.length - late, `${pixels} ms, ${tells}`).toBeLessThanOrEqual(
          tells ? 0 : 12,
        );
      }
  });

  it("a player who stops at every corner sees few changes", () => {
    const g = play("high", 4);
    let changes = 0;
    let last: unknown;
    for (let i = 0; i < 360; i++) {
      g.seconds(8, { machine: SLOW_CARD, moves: true });
      g.seconds(2, { moves: false });
      const now = g.size.changes.at(-1);
      if (now !== last) changes += 1;
      last = now;
    }
    // It never moves for longer than the wait, so the picture stays sharp.
    expect(changes).toBeLessThanOrEqual(3);
    expect(g.size.share).toBe(1);
  });

  it("the test hook keeps the last 20 changes", () => {
    const g = play("high", 4);
    for (let i = 0; i < 40; i++) {
      g.seconds(40, { machine: SLOW_CARD, moves: true });
      g.seconds(1, { moves: false });
    }
    expect(g.size.changes).toHaveLength(20);
    expect(g.steps.at(-1)?.[1]).toBe(1);
  });
});

/**
 * The same rule behind the real meter and the real limit of pictures on their way: a browser that calls
 * `hz` times per second, and a card that needs `full` ms for the full size, 15 % of it for no pixel.
 * With `waiting` the browser calls again only when fewer pictures than that wait for the card.
 */
function onDisplay(
  hz: number,
  full: number,
  tells = true,
  quality: QualitySetting = "high",
  waiting = Infinity,
) {
  const now = {
    ...{ full, moves: true },
    cost: (share: number) => now.full * (0.15 + 0.85 * share ** 2),
    /** The time until the next call (ms). */
    gap: () => 1000 / hz,
  };
  const load = { busy: 0, drawn: 0, refused: 0, intervals: [] as number[] };
  const meter = createMeter(load);
  const size = createPictureSize(quality);
  let [ms, free, from, metres, calls] = [0, 0, 0, 0, 0];
  const flight = createFramesInFlight({
    ...{ SYNC_GPU_COMMANDS_COMPLETE: 37143, SYNC_STATUS: 37140, UNSIGNALED: 37144 },
    fenceSync: () => ({ done: free }),
    getSyncParameter: (fence) =>
      (fence as unknown as { done: number }).done <= ms ? 37145 : 37144,
    deleteSync: () => undefined,
    isContextLost: () => false,
  });
  /** When the pictures on their way are done. */
  let ends: number[] = [];
  function call() {
    let gap = now.gap();
    const left = () => ends.filter((end) => end > ms + gap + 1e-6);
    while (left().length >= waiting) gap += now.gap();
    ends = left();
    ms += gap;
    load.intervals[calls++ % 120] = gap;
    load.busy += 1;
    if (ms - from >= 2000) {
      size.window(meter.read((ms - from) / 1000, tells ? now.cost(size.share) : undefined), 0);
      from = ms;
      meter.start();
    }
    if (now.moves) metres += gap / 100;
    size.picture(ms / 1000, { view: [metres], indoors: false, calm: true });
    if (flight.full(ms)) {
      load.refused += 1;
      return;
    }
    free = Math.max(free, ms) + now.cost(size.share);
    ends.push(free);
    flight.sent(ms);
    load.drawn += 1;
  }
  return {
    size,
    seconds(time: number, change: Partial<typeof now> = {}) {
      Object.assign(now, change);
      for (const end = ms + 1000 * time; ms < end;) call();
      return size.share;
    },
    get steps() {
      return size.changes.map(({ from, to, reason }) => [from, to, reason]);
    },
  };
}

describe("REQ-073 the same on each display", () => {
  const RATES = [50, 60, 90, 120, 144, 240];
  const known = [true, false];
  const each = RATES.flatMap((hz) => known.map((tells) => ({ hz, tells })));

  it.each(each)("$hz Hz, time of the card known: $tells", ({ hz, tells }) => {
    const cards = [
      ...[5, 10, 15, 18].map((full) => ({ full, smallest: 1 })),
      ...[24, 26].map((full) => ({ full, smallest: 0.85 })),
      ...[30, 35, 45, 60, 90, 120, 160, 200, 250].map((full) => ({ full, smallest: 0.7 })),
    ];
    for (const { full, smallest } of cards) {
      const g = onDisplay(hz, full, tells);
      g.seconds(40);
      const seen = Math.min(...g.size.changes.map(({ to }) => to), 1);
      expect(seen, `${full} ms`).toBe(smallest);
      expect(g.steps.filter(([, , reason]) => reason === "no gain")).toEqual([]);
      // The load has gone, and the player never stops.
      for (let time = 0; time < 900 && g.seconds(20, { full: 5 }) < 1; time += 20);
      expect(g.seconds(20), `after ${full} ms`).toBe(1);
      expect(g.size.small).toBe(false);
    }
  });

  it.each(each)("$hz Hz on low quality, time of the card known: $tells", ({ hz, tells }) => {
    for (const [full, smallest] of [
      [20, 1],
      [38, 1],
      [48, 0.85],
      [70, 0.7],
      [250, 0.7],
    ] as const) {
      const g = onDisplay(hz, full, tells, "low");
      g.seconds(40);
      expect(Math.min(...g.size.changes.map(({ to }) => to), 1), `${full} ms`).toBe(smallest);
    }
  });

  it.each([
    [60, 200],
    [144, 90],
  ])("at %d Hz a card that needs %d ms gets both smaller sizes, and keeps them", (hz, full) => {
    const g = onDisplay(hz, full);
    expect(g.seconds(300)).toBe(0.7);
    expect(g.steps).toEqual([
      [1, 0.85, "load"],
      [0.85, 0.7, "load"],
    ]);
  });

  it.each([120, 144, 240])("at %d Hz the picture is full again on the move", (hz) => {
    const g = onDisplay(hz, 30);
    expect(g.seconds(60)).toBe(0.7);
    // 20 s and 40 s with room, and what is left of the windows at each change.
    expect(g.seconds(70, { full: 8 })).toBe(1);
  });

  it.each(
    [50, 60].flatMap((hz) =>
      known.flatMap((tells) => [0, 0.005, 0.02].map((late) => ({ hz, tells, late }))),
    ),
  )(
    "a display of $hz Hz with an uneven clock is no slow card: known $tells, late $late",
    ({ hz, tells, late }) => {
      let seed = 7;
      const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const gap = () => ((random() < late ? 2 : 1) * 1000) / hz + random() - 0.5;
      // The card has time enough, but works most of the time.
      const g = onDisplay(hz, 15, tells);
      g.seconds(600, { gap });
      expect(g.steps).toEqual([]);
    },
  );

  /** Pictures in a steady rhythm: the browser waits for the card and calls at the next beat after it. */
  const beat = (hz: number, full: number, share: number) =>
    (Math.ceil((full * (0.15 + 0.85 * share ** 2) * hz) / 1000 - 1e-6) * 1000) / hz;
  const held = (hz: number, full: number, tells = false) => onDisplay(hz, full, tells, "high", 1);
  const steady = [60, 120].flatMap((hz) =>
    [24, 26, 28, 30, 32, 34, 36, 38, 40].map((full) => ({ hz, full })),
  );

  it.each(steady)(
    "a browser that waits for a card of $full ms at $hz Hz tries each smaller size once",
    ({ hz, full }) => {
      const [whole, less, least] = SHARES.map((share) => beat(hz, full, share)) as [
        ...[number, number, number],
      ];
      const helps = (pace: number, before: number) => pace <= 21 || pace <= 0.92 * before;
      const steps: unknown[] = [[1, 0.85, "load"]];
      let share = 0.85;
      if (!helps(less, whole)) {
        steps.push([0.85, 1, "no gain"]);
        share = 1;
      } else if (less > 21) {
        steps.push([0.85, 0.7, "load"]);
        share = 0.7;
        if (!helps(least, less)) {
          steps.push([0.7, 0.85, "no gain"]);
          share = 0.85;
        }
      }
      const g = held(hz, full);
      g.seconds(60);
      // On a fast display the time between two pictures tells that there is room again.
      expect(g.steps.slice(0, steps.length)).toEqual(steps);
      expect(g.seconds(3540)).toBe(share);
      expect(g.steps).toEqual(steps);
    },
  );

  it.each([24, 25, 30, 40])(
    "a slow display of %d Hz sees one trial in an hour, and no more",
    (hz) => {
      const g = onDisplay(hz, 5, false);
      expect(g.seconds(60)).toBe(1);
      const trial = [
        [1, 0.85, "load"],
        [0.85, 1, "no gain"],
      ];
      expect(g.steps).toEqual(trial);
      g.seconds(3540);
      expect(g.steps).toEqual(trial);
      // Also after a stop, and when the card is really behind later: the size is closed for this page.
      g.seconds(60, { moves: false });
      g.seconds(600, { moves: true, full: 60 });
      expect(g.steps).toEqual(trial);
      expect(g.size.small).toBe(false);
    },
  );

  it("a slow display has no trial where the time of the card is known, or on low quality", () => {
    const known = onDisplay(30, 5, true);
    known.seconds(600);
    const low = onDisplay(30, 5, false, "low");
    low.seconds(600);
    expect([known.steps, low.steps]).toEqual([[], []]);
  });

  it("one slow window in a steady rhythm is enough for a single trial", () => {
    const size = createPictureSize("high");
    let now = 0;
    const window = (late: number) => {
      size.window({ busy: 5, card: undefined, late, median: 33, pace: 33 }, 0);
      for (let i = 0; i < 4; i++)
        size.picture((now += 0.5), { view: [now], indoors: false, calm: true });
    };
    // The display is slow, and its clock is not exact: every fourth window looks late.
    for (let i = 0; i < 400; i++) window(i % 4 === 0 ? 0.2 : 0);
    expect(size.changes.map(({ to, reason }) => [to, reason])).toEqual([
      [0.85, "load"],
      [1, "no gain"],
    ]);
  });

  it("the size that helped a browser that waits stays also after a stop, until the load has gone", () => {
    const g = held(60, 36);
    expect(g.seconds(60)).toBe(0.85);
    expect(g.seconds(20, { moves: false })).toBe(1);
    // The full size is too much still, in the same steady rhythm.
    expect(g.size.small).toBe(true);
    expect(g.seconds(40, { moves: true })).toBe(0.85);
    // At 85 % nobody can see that the load has gone; at the next stop it shows.
    expect(g.seconds(600, { full: 8 })).toBe(0.85);
    expect(g.seconds(12, { moves: false })).toBe(1);
    expect(g.size.small).toBe(false);
    expect(g.seconds(600, { moves: true })).toBe(1);
  });

  it("on a fast display the picture gets its full size back also on the move", () => {
    const g = held(120, 36);
    expect(g.seconds(60)).toBeLessThan(1);
    expect(g.seconds(200, { full: 5 })).toBe(1);
  });

  it("a stop in the trial of a step does not hide that it is no gain", () => {
    for (const stops of [false, true]) {
      const g = onDisplay(60, 0);
      // 85 % helps, and 70 % does not.
      g.seconds(20.5, { cost: (share) => (share === 1 ? 32 : 25) });
      expect(g.size.share).toBe(0.7);
      if (stops) {
        expect(g.seconds(10, { moves: false })).toBe(1);
        g.seconds(20, { moves: true });
      }
      expect(g.seconds(200), `stops: ${stops}`).toBe(0.85);
      expect(g.steps.at(-1)).toEqual([0.7, 0.85, "no gain"]);
    }
  });

  it("new people may come when the load goes while the player stands", () => {
    const g = onDisplay(60, 30);
    g.seconds(40);
    expect(g.seconds(3600, { moves: false })).toBe(1);
    expect(g.size.small).toBe(true);
    // The window of now may have been heavy; then three light ones.
    g.seconds(3.9, { full: 5 });
    expect(g.size.small).toBe(true);
    g.seconds(4.2);
    expect(g.size.small).toBe(false);
    const changes = g.size.changes.length;
    expect(g.seconds(600, { moves: true })).toBe(1);
    expect(g.size.changes).toHaveLength(changes);
  });
});
