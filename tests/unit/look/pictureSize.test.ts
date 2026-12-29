// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: when the picture gets smaller and when it is sharp again, on made-up computers.
import { describe, expect, it } from "vitest";
import { createPictureSize, SHARES } from "../../../src/look/pictureSize";
import type { QualitySetting } from "../../../src/look/quality";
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
      const late = 1 - CLOCK / (sum / (WINDOW * rate));
      size.window({ busy, card: tells ? card : undefined, late, median: CLOCK }, now.level);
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
      const reading: Reading = { busy: 5, card: undefined, late: 0, median: 33 };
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
  ])("a trial has to gain 8 %%: %s", (_, median, share) => {
    const size = createPictureSize("high");
    let now = 0;
    const window = (median: number) => {
      size.window({ busy: 5, card: undefined, late: 0, median }, 0);
      for (let i = 0; i < 4; i++)
        size.picture((now += 0.5), { view: [now], indoors: false, calm: true });
    };
    while (size.share === 1) window(30);
    for (let i = 0; i < 3; i++) window(median);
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

  it.each<[string, Partial<Reading>, boolean]>([
    // The next larger size has 1.38 times the pixels.
    ["the card has room for the larger size", { card: 8.67 }, true],
    ["the card has a little less than that", { card: 8.68 }, false],
    ["the card is unknown, and the pictures are fluid", { card: undefined, median: 17.5 }, true],
    ["the card is unknown, and the pictures are not", { card: undefined, median: 17.6 }, false],
    ["the processor needs the time", { card: undefined, median: 19, busy: 11.4 }, true],
    ["the processor needs less of it", { card: undefined, median: 19, busy: 11.3 }, false],
  ])("%s: does it get larger again?", (_, now, larger) => {
    const g = play();
    g.seconds(16.1, { machine: { pixels: 20, rest: 0, busy: 5 } });
    expect(g.size.share).toBe(1);
    g.seconds(20, { machine: { pixels: 24, rest: 0, busy: 5 } });
    expect(g.size.share).toBe(0.85);
    for (let i = 0; i < 9; i++)
      g.size.window({ busy: 5, card: 5, late: 0, median: 16.7, ...now }, 0);
    // The windows of a trial are over, so nine of them are one too few.
    g.seconds(0.02);
    expect(g.size.share).toBe(0.85);
    g.size.window({ busy: 5, card: 5, late: 0, median: 16.7, ...now }, 0);
    g.seconds(0.02);
    expect(g.size.share).toBe(larger ? 1 : 0.85);
  });

  it.each<[QualitySetting, number, boolean]>([
    ["high", 20, false],
    ["high", 20.1, true],
    ["low", 40, false],
    ["low", 40.1, true],
  ])("on %s quality a picture of %s ms is too slow: %s", (quality, rest, smaller) => {
    const g = play(quality);
    g.seconds(30, { machine: { pixels: 0, rest, busy: 1 } });
    expect(g.steps.length > 0).toBe(smaller);
  });

  it.each<[string, Partial<Reading>, boolean]>([
    ["the card works most of the time", { card: 21 }, true],
    ["the card rests for a third of it", { card: 20.9 }, false],
    ["the processor works as long as the card", { card: 25, busy: 25 }, false],
    ["nobody knows the card, and the processor rests", { card: undefined, busy: 17.9 }, true],
    ["nobody knows the card, and the processor does not", { card: undefined, busy: 18 }, false],
    ["the card refuses most of the pictures", { card: 160, median: 16, late: 1.2 }, true],
  ])("pictures of 30 ms, and %s: does it get smaller?", (_, reading, smaller) => {
    const size = createPictureSize("high");
    for (let i = 1; i <= 20 && size.share === 1; i++) {
      size.window({ busy: 5, card: 30, late: 0, median: 30, ...reading }, 0);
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
