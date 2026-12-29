// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-091: the crowd and the traffic grow while the computer has time for them, one level (levels.ts)
 * after the other, and shrink under lasting load. It loads after the first picture. Without it, and on
 * a computer without spare time, the numbers of the start stay.
 *
 * The time between two pictures says whether they keep the budget of A-91. It does not say why: a
 * display waits for its own clock, and the graphics card works beside the processor. So the work of the
 * processor and that of the card say how much room is left, and whether a slow picture is our own fault.
 */
import type { Game } from "../game/features";
import type { Load } from "../game/frame";
import { currentMode } from "../game/mode";
import type { Mood } from "../game/mood";
import { STEP } from "../game/walker";
import { openPictureSize } from "../look/fitPicture";
import type { QualitySetting } from "../look/quality";
import {
  LEVELS,
  type CrowdLevel,
  type CrowdReading,
  type CrowdState,
  type LevelChange,
  type MadeUpReading,
  type Reading,
} from "./levels";
import { soloPlayer } from "../players/player";
import type { People } from "./scene";
import { PEDESTRIAN_RING } from "./spawn";

/**
 * A picture may take 16.7 ms. The gap between the two limits of the processor is far wider than one
 * level costs, 0.2 to 0.7 ms (docs/perf.md): a new level alone never turns spare time into load. Ten
 * police cars (about 3 ms) fit in it, too.
 */
const SPARE = { busy: 9, card: 12, late: 0.01 };
const LOAD = { busy: 13, late: 0.05 };
/** Slow and late pictures with less work than this come from the display, another program or heat. */
const OWN = { busy: 8, card: 11 };
/** A-91: the median time between two pictures (ms). */
const BUDGET: Readonly<Record<QualitySetting, number>> = { high: 16.7, low: 33.4 };
/** For clocks like 59 pictures per second, and for browsers that tell the time in whole ms: 17. */
const TOLERANCE = 1.05;
/** So long (s) is a window, and so many of them in a row change the level. */
const WINDOW = 2;
const RISE = 5;
const FALL = 3;
/** After a fall nobody new comes for this long (s). */
const REST = 60;
/** A level that was too much so often stays closed until the page closes. */
const CLOSED = 2;

const hasRoom = ({ busy, card = 0, late }: CrowdReading) =>
  busy <= SPARE.busy && card <= SPARE.card && late <= SPARE.late;

/**
 * A card whose time nobody knows may be the reason for late pictures. A steady slow clock is more likely
 * that of the display, because a card that is behind makes the game refuse pictures, and those are late.
 */
function isLoad({ busy, card, late }: CrowdReading, isSlow: boolean): boolean {
  const ownWork = (unknown: number) => busy > OWN.busy || (card ?? unknown) > OWN.card;
  return busy > LOAD.busy || (late > LOAD.late && ownWork(Infinity)) || (isSlow && ownWork(0));
}

/** The rule: which of `levels` levels holds, and whether anybody new may come. */
export function createGovernor(levels: number, quality: QualitySetting) {
  const slowest = BUDGET[quality] * TOLERANCE;
  const changes: LevelChange[] = [];
  /** How often each level was too much. */
  const falls = Array<number>(levels).fill(0);
  let [level, spare, load] = [0, 0, 0];
  let top = levels - 1;
  let grows = true;
  let rested = -Infinity;
  /** REQ-092: what the animals go by, and how many windows of load came in a row. */
  let mood: Mood = "hold";
  let short = 0;

  function change(to: number, at: number, reason: LevelChange["reason"]) {
    changes.push({ at, from: level, to, reason });
    level = to;
    spare = load = 0;
  }
  return {
    /** A window has ended at `at` (s). Without a reading it says nothing. */
    window(reading: CrowdReading | undefined, at: number, chase: boolean) {
      if (!reading) {
        spare = load = short = 0;
        return;
      }
      const isSlow = reading.median > slowest;
      const hasTime = hasRoom(reading) && !isSlow;
      const room = hasTime && !chase;
      const isShort = isLoad(reading, isSlow);
      spare = room ? spare + 1 : 0;
      load = isShort ? load + 1 : 0;
      // The level starts its count again after each change, the animals do not.
      short = isShort ? short + 1 : 0;
      mood = isShort ? (short >= FALL ? "fall" : "pause") : hasTime ? "rise" : "hold";
      grows = room && at >= rested;
      if (load >= FALL && level > 0) {
        falls[level] = (falls[level] as number) + 1;
        if (falls[level] === CLOSED) top = level - 1;
        rested = at + REST;
        change(level - 1, at, "load");
      } else if (grows && spare >= RISE && level < top) change(level + 1, at, "spare");
    },
    get level() {
      return level;
    },
    /** People and cars above the numbers of the start may come. */
    get grows() {
      return grows;
    },
    /**
     * How much time there is for animals. Neither a chase nor the rest after a fall is a lack of time,
     * and on the first level, where the crowd cannot get smaller, load counts too.
     */
    get mood() {
      return mood;
    },
    get reason(): CrowdState["reason"] {
      return changes.at(-1)?.reason ?? "start";
    },
    changes: changes as readonly LevelChange[],
  };
}

/** Reads what the loop of the game has counted (frame.ts) since the last `start`. */
export function createMeter(load: Load) {
  let from = { ...load };
  return {
    start() {
      from = { ...load };
    },
    /** `card`: the time of the card for one picture (ms), if it is known. */
    read(seconds: number, card: number | undefined): Reading {
      const drawn = load.drawn - from.drawn;
      const refused = load.refused - from.refused;
      const moments = seconds * 60;
      // With fewer pictures than that, one of them must be ready in time: else half as many would look
      // like half the work.
      const busy = (load.busy - from.busy) / Math.max(1, Math.min(drawn, moments));
      const sorted = load.intervals.toSorted((a, b) => a - b);
      const clock = sorted[Math.floor(sorted.length / 5)] ?? 0;
      const slow = sorted.filter((ms) => ms > 1.5 * clock).length;
      // A single long picture is no load.
      const late = Math.max(0, slow - 1) / Math.max(1, sorted.length);
      return {
        busy,
        card: card === undefined ? undefined : card * Math.max(1, drawn / moments),
        late: late + refused / Math.max(1, drawn + refused),
        median: sorted[Math.floor(sorted.length / 2)] ?? 0,
        pace: (1000 * seconds) / Math.max(1, drawn),
      };
    },
  };
}

/** The time of every so manieth picture is measured on the card. */
const EVERY = 8;
/** So many questions without an answer belong to a context that is gone (REQ-080). */
const MOST_WAITING = 4;
interface Timer {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

/** How long the card works on a picture, where the browser tells it. */
export function createCardClock(gl: WebGL2RenderingContext) {
  const find = () => gl.getExtension("EXT_disjoint_timer_query_webgl2") as Timer | null;
  let timer = find();
  let waiting: WebGLQuery[] = [];
  let open: WebGLQuery | null = null;
  let pictures = 0;
  /** The times since the last `take` (ms), and how many they are. */
  let [sum, count] = [0, 0];

  function drop() {
    for (const query of waiting) gl.deleteQuery(query);
    waiting = [];
  }
  /** Adds the times of the pictures that are done. */
  function collect() {
    const left: WebGLQuery[] = [];
    for (const query of waiting) {
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        left.push(query);
        continue;
      }
      sum += Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
      count += 1;
      gl.deleteQuery(query);
    }
    waiting = left;
  }
  function end() {
    if (!timer || !open) return;
    gl.endQuery(timer.TIME_ELAPSED_EXT);
    waiting.push(open);
    open = null;
  }
  /** Drops the pictures so far, also one that broke off before its end. */
  function forget() {
    end();
    drop();
    sum = count = 0;
  }
  return {
    /** Before the first command of a picture and after the last one. */
    begin() {
      if (!timer || gl.isContextLost() || pictures++ % EVERY !== 0) return;
      collect();
      if (waiting.length >= MOST_WAITING) {
        drop();
        timer = find();
        if (!timer) return;
      }
      open = gl.createQuery();
      gl.beginQuery(timer.TIME_ELAPSED_EXT, open);
    },
    end,
    forget,
    /** The mean of the pictures that are done since the last call (ms); undefined without any. */
    take(): number | undefined {
      if (!timer) return undefined;
      // After a change of its clock the card cannot tell the time.
      if (gl.getParameter(timer.GPU_DISJOINT_EXT)) {
        forget();
        return undefined;
      }
      collect();
      const mean = count === 0 ? undefined : sum / count;
      sum = count = 0;
      return mean;
    },
  };
}

/** What main.ts tells about the computer and the page. */
export interface Computer {
  readonly quality: QualitySetting;
  readonly gl: WebGL2RenderingContext;
  /** A menu is open, or a part of the game still loads: the times say nothing about the streets. */
  readonly rests: () => boolean;
  /** Called before and after the drawing of each picture; the governor puts its clock here. */
  begin: () => void;
  end: () => void;
  /** REQ-092: the governor tells how much time is left; without it nobody knows. */
  mood?: (() => Mood) | undefined;
  /** REQ-073: the player allows a smaller picture on a slow graphics card. */
  readonly smooth: () => boolean;
  /** The share of the full width and height for the next picture; the governor sets it. */
  share: number;
}

export type GovernorGame = Pick<
  Game,
  "computer" | "frame" | "guard" | "onPeople" | "players" | "police" | "view" | "views"
>;

/** So long (s) the times do not count after the start, a menu, a house, a flight or a jump. */
const SETTLE = 5;
/** Longer than this (s) between two pictures: the page was hidden, or something stopped it once. */
const LONG = 0.5;
const nothing = () => undefined;

export function openGovernor(
  game: GovernorGame,
  page = { driven: navigator.webdriver, now: () => performance.now() },
) {
  const { computer, frame } = game;
  const levels = LEVELS[computer.quality];
  const meter = createMeter(frame.load);
  let people: People | undefined;
  let governor = createGovernor(levels.length, computer.quality);
  let size = openPictureSize(game);
  let reading: Reading | undefined;
  let pretended: Reading | undefined;
  let close: () => void = nothing;
  const part = game.guard.part("crowd governor", {
    off() {
      close();
      governor = createGovernor(levels.length, computer.quality);
      size = openPictureSize(game);
      reading = undefined;
      ask();
    },
    restart: open,
  });

  const most = () => levels[governor.level] as CrowdLevel;
  /** Tells the people of now how many they may be. */
  function ask() {
    const { protection, simulation } = people ?? {};
    simulation?.want(most(), governor.grows, protection?.isProtected);
  }

  function open() {
    const clock = createCardClock(computer.gl);
    const seconds = () => (pretended ? frame.now.ticks * STEP : page.now() / 1000);
    let last = seconds();
    /** When the window of now begins. */
    let from = last + SETTLE;
    let wasLong = false;
    const one = soloPlayer(game);
    let { x, z } = one.place();

    /** True when this picture says nothing about the streets. */
    function isBreak(now: number): boolean {
      const player = one.place();
      const jumped = Math.hypot(player.x - x, player.z - z) > PEDESTRIAN_RING.min;
      ({ x, z } = player);
      const long = now - last > LONG;
      // The clock goes back only when a test puts its own one in place.
      const once = (long && !wasLong) || now < last;
      last = now;
      wasLong = long;
      const away = player.state === "inside" || currentMode(one.play.mode) === "fly";
      return jumped || once || away || computer.rests();
    }
    function watch(now: number) {
      const pause = isBreak(now);
      if (pause) {
        from = now + SETTLE;
        governor.window(undefined, now, false);
        size.window(undefined, governor.level);
      }
      if (now <= from) {
        meter.start();
        clock.forget();
        return;
      }
      if (now - from < WINDOW) return;
      reading = pretended ?? meter.read(now - from, clock.take());
      const { phase = "idle" } = game.police.patrol ?? {};
      // REQ-073: the picture gets smaller after the crowd, and is sharp again before it grows.
      size.window(reading, governor.level);
      governor.window(reading, now, phase !== "idle" || size.small);
      ask();
      from = now;
      meter.start();
    }
    function run() {
      const now = seconds();
      watch(now);
      computer.share = size.picture(now);
    }
    computer.begin = () => {
      clock.begin();
    };
    computer.end = () => {
      clock.end();
    };
    computer.mood = () => governor.mood;
    const empty = frame.give("step", "governor", { guard: part, run });
    close = () => {
      close = nothing;
      computer.begin = computer.end = nothing;
      computer.mood = undefined;
      computer.share = 1;
      clock.forget();
      empty();
    };
  }

  game.onPeople((next) => {
    people = next;
    if (part.on) ask();
  });
  part.run(open, undefined);

  game.view.add({
    get pictureSize() {
      return size.state;
    },
    crowd: {
      get level() {
        return governor.level;
      },
      levels: levels.length,
      get most() {
        return most();
      },
      get grows() {
        return governor.grows;
      },
      get reason() {
        return governor.reason;
      },
      get reading() {
        return reading;
      },
      get changes() {
        return governor.changes;
      },
      ...(page.driven && {
        pretend(times: MadeUpReading) {
          const { median = BUDGET[computer.quality] } = times;
          pretended = { ...times, median, pace: median };
        },
      }),
    },
  });
}
