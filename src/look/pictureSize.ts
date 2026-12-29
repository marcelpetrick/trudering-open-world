// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: the size of the picture follows the load of the graphics card, but only when all else is not
 * enough. Pure; fitPicture.ts brings it into the game.
 *
 * Two rules decide. The load chooses a step, slowly. The player who stands still gets the full size at
 * once, whatever the step is. How it works: docs/tech.md B67.
 */
import type { Reading } from "../npc/levels";
import type { QualitySetting } from "./quality";

/** The steps: the share of the full width and height. They have 72 % and 49 % of its pixels. */
export const SHARES = [1, 0.85, 0.7] as const;
type Step = 0 | 1 | 2;
const SMALLEST: Step = 2;

/** Times of one picture (ms). The first two have 5 % for clocks that are not exact. */
interface Limits {
  /** Slower than this is too slow. At least 50 pictures per second on high quality, 25 on low. */
  readonly slow: number;
  /** The budget of A-91 itself. */
  readonly fluid: number;
  /** The card needs less than this for the next larger size: far less than what makes it smaller. */
  readonly room: number;
}
const LIMITS: Readonly<Record<QualitySetting, Limits>> = {
  high: { slow: 21, fluid: 17.5, room: 12 },
  low: { slow: 42, fluid: 35, room: 24 },
};
/** For clocks that are not exact. */
const EXACT = 1.05;
/** The card is the reason when it works for this share of the time of a picture. */
const CARD = 0.7;
/** Where nobody knows the time of the card: the processor is the reason from this share on. */
const PROCESSOR = 0.6;
/**
 * And a card that is behind makes more than this share of the pictures late. Else they come in a steady
 * rhythm: the display is slow, or the browser waits for the card before it asks for the next picture.
 */
const BEHIND = 0.05;
/** The governor tells the work of the card for this time (ms) when there are more pictures. */
const MOMENT = 1000 / 60;

/**
 * So many windows of the governor (2 s each) in a row with too slow pictures make it smaller. So many
 * without them at the full size, for a player who stands still, say that the load has gone.
 */
const DOWN = 3;
/** After a step that did not help it takes so many, and a second failure closes the step. */
const DOWN_AGAIN = 30;
const CLOSED = 2;
/** A new step has so many windows to show that it helps: pictures in at most this share of the time. */
const TRIAL = 2;
const GAIN = 0.92;
/** So many windows with room make it larger; after each time twice as many, up to the last number. */
const UP = 10;
const UP_MOST = 160;

/** Who has not moved for this long (s) stands still. */
const STILL = 0.5;
/** After this long (s) the full size waits for no calm moment, for example in an airplane on a roof. */
const SETTLED = 2;
/** Less than this is no move: 5 cm, or half a degree of the camera (fitPicture.ts). */
const STEADY = 0.05;
/** Seconds on the move before it may get smaller; twice as many after each way back up. */
const MOVES = 4;
const MOVES_MOST = 32;
/** A size that held this long (s) was no swing: the next wait is the first one again. */
const HELD = 60;
/** The test hook tells this many changes. */
const KEPT = 20;

export interface SizeChange {
  /** Seconds on the clock of the governor. */
  readonly at: number;
  readonly from: number;
  readonly to: number;
  /**
   * `load` and `spare`: too much and enough time for this size. `no gain`: the smaller one did not help.
   * `rest` and `move`: the player stands still, or has moved for a while again.
   */
  readonly reason: "load" | "spare" | "no gain" | "rest" | "move";
}

/** What the rule sees before each picture. */
export interface Sight {
  /** Where the player and the camera are, and where it looks, as numbers of about the same weight. */
  readonly view: readonly number[];
  /** In a house the picture always has its full size. */
  readonly indoors: boolean;
  /** No jump, no crash and no late picture now: new buffers would make it worse. */
  readonly calm: boolean;
}

/** A smaller picture helps the card only, so the card has to be the reason for the slow pictures. */
const isCardBusy = ({ busy, card, pace }: Reading) =>
  card === undefined ? busy < PROCESSOR * pace : card >= CARD * pace && card > busy;
/** Nobody can tell whether the display or the card is slow: only a smaller picture shows it. */
const isRiddle = ({ card, late }: Reading) => card === undefined && late <= BEHIND;

/** The rule. Its clock is that of the governor. */
export function createPictureSize(quality: QualitySetting) {
  const { slow: tooSlow, fluid, room } = LIMITS[quality];
  const changes: SizeChange[] = [];
  /** The step that the load asks for, and the one that the picture has. */
  let step: Step = 0;
  let shown: Step = 0;
  let why: SizeChange["reason"] = "load";

  /** Windows in a row with too slow pictures, and with room for a larger size. */
  let [slow, spare] = [0, 0];
  let up = UP;
  /** The last step that has helped, the last one that is open, and how often the next one failed. */
  let proven: Step = 0;
  let last = SMALLEST;
  let failed = 0;
  /** One of the slow windows in a row was a riddle, and the step on trial was chosen after such a one. */
  let [riddle, guess] = [false, false];
  /** A guess was right: this browser waits for the card. */
  let waits = false;
  /** The pace at the step before, and that of each window of a new step on trial. */
  let before = 0;
  let trial: number[] | undefined;
  /** The window of now began before the last change. */
  let mixed = false;

  /** The player stands still, or has not moved for long enough since. */
  let rests = true;
  /** Whether the full size was too much in the last window; unknown right after a change or a menu. */
  let heavy: boolean | undefined;
  let wait = MOVES;
  let anchor: readonly number[] = [];
  let [moved, changed] = [-Infinity, -Infinity];
  /** When the player last stood still, or the game began. */
  let stood: number | undefined;

  function ask(next: number, reason: SizeChange["reason"]) {
    step = next as Step;
    why = reason;
    slow = spare = 0;
  }

  /** Whether the next larger size leaves time, or something else than the card needs it all. */
  function hasRoom({ busy, card, late, pace }: Reading) {
    const larger = SHARES[(step - 1) as Step] / SHARES[step];
    // A card for which the browser waits needs no longer than from one picture to the next.
    if (card === undefined && waits) return pace * larger ** 2 <= EXACT * room;
    if (card === undefined)
      return pace <= fluid || (late <= BEHIND && pace <= tooSlow) || busy >= PROCESSOR * pace;
    // The time for one picture, also on a display that shows more than 60 per second.
    return card * Math.min(1, pace / MOMENT) * larger ** 2 <= room;
  }

  /** The end of a trial. A step without a gain goes back; false then. */
  function helps(paces: readonly number[]) {
    trial = undefined;
    const pace = paces.reduce((sum, one) => sum + one, 0) / paces.length;
    if (pace <= tooSlow || pace <= GAIN * before) {
      proven = step;
      failed = 0;
      waits ||= guess;
      return true;
    }
    // A guess has one trial, so a slow display sees two changes and then none.
    failed = guess ? CLOSED : failed + 1;
    ask(step - 1, "no gain");
    if (failed === CLOSED) last = step;
    return false;
  }

  function change(to: Step, at: number, reason: SizeChange["reason"]) {
    changes.push({ at, from: SHARES[shown], to: SHARES[to], reason });
    if (changes.length > KEPT) changes.shift();
    if (to < shown) wait = at - changed >= HELD ? MOVES : Math.min(2 * wait, MOVES_MOST);
    shown = to;
    changed = at;
    mixed = true;
    heavy = undefined;
    slow = spare = 0;
    trial = to > proven ? [] : undefined;
  }

  return {
    /** A window of the governor has ended, with the crowd at `level`. Without a reading it says nothing. */
    window(reading: Reading | undefined, level: number) {
      if (!reading) {
        slow = spare = 0;
        heavy = undefined;
        if (trial) trial = [];
        return;
      }
      if (mixed) {
        mixed = false;
        return;
      }
      const { pace } = reading;
      const isHeavy = pace > tooSlow && isCardBusy(reading);
      // The picture has another size than the load asks for, or nobody moves: no reason to change it.
      if (rests || shown !== step) {
        heavy = isHeavy;
        // A trial compares with the step before: the full size says nothing about 70 %.
        if (shown === step - 1) before = pace;
        slow = 0;
        spare = step > 0 && shown === 0 && !isHeavy ? spare + 1 : 0;
        // The load has gone at the full size: new people may come, also while the player stands.
        if (spare >= DOWN) ask(0, "spare");
        return;
      }
      if (trial) {
        trial.push(pace);
        if (trial.length < TRIAL || !helps(trial)) return;
      }
      slow = isHeavy && level === 0 ? slow + 1 : 0;
      riddle = slow > 0 && (isRiddle(reading) || (slow > 1 && riddle));
      spare = step > 0 && hasRoom(reading) ? spare + 1 : 0;
      const needed = step === proven && failed > 0 ? DOWN_AGAIN : DOWN;
      if (slow >= needed && step < last) {
        before = pace;
        guess = riddle;
        ask(step + 1, "load");
      } else if (spare >= up) {
        up = Math.min(2 * up, UP_MOST);
        ask(step - 1, "spare");
      }
    },
    /** Before each picture, at `now` (s): the share of its size. */
    picture(now: number, { view, indoors, calm }: Sight): number {
      stood ??= now;
      if (view.some((value, i) => Math.abs(value - (anchor[i] ?? Infinity)) > STEADY)) {
        anchor = view;
        moved = now;
      }
      if (indoors || now - moved >= STILL) {
        rests = true;
        stood = now;
      } else if (rests && now - stood >= wait && (step === 0 || heavy !== undefined)) {
        rests = false;
        // The load has gone while the picture had its full size.
        if (heavy) why = "move";
        else ask(0, "spare");
      }
      const wanted = rests ? 0 : step;
      const settled = rests && now - moved >= SETTLED;
      if (wanted !== shown && (calm || settled)) change(wanted, now, rests ? "rest" : why);
      return SHARES[shown];
    },
    /** The share of now. */
    get share(): number {
      return SHARES[shown];
    },
    /** The load asks for a smaller picture, also while a player who stands still sees the full one. */
    get small() {
      return step > 0;
    },
    changes: changes as readonly SizeChange[],
  };
}
export type PictureSize = ReturnType<typeof createPictureSize>;

/** For the tests. */
export type SizeState = Pick<PictureSize, "share" | "changes">;
