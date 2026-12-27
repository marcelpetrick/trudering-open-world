// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088: one voice at a time (A-88). Who wants to say a long line asks for the floor. The most
 * important voice gets it, the others wait or give up. No line comes twice before all lines of its
 * pool were used. Pure. REQ-088: not used by the game until the street life opens.
 */
import { createRng, mixSeed, type Rng } from "../../rng";
import type { Damage } from "./incidents";
import type { XZ } from "./nearMiss";
import { ROUNDING, isPolish } from "./startRules";

/** The German line is also the key of the subtitle. */
export interface Line {
  readonly de: string;
  readonly pl: string;
}
export type Lines = readonly [Line, ...Line[]];

/**
 * M after a near miss, D the same with a dog, R after a hit from behind, C other complaints of a
 * driver, T at the dent, S the cigarette, A the same person again, W a witness.
 */
export type Pool = "M" | "D" | "R" | "C" | "T" | "S" | "A" | "W";
export type Pools = Readonly<Record<Exclude<Pool, "W">, Lines>> & {
  readonly W: Readonly<Record<Damage, Lines>>;
};

/** How somebody speaks. This sets the rank, not the pool: a driver and a walker share pool A. */
export type Manner = "yell" | "witness" | "dent" | "smoke" | "thought" | "grumble";

export interface Wish {
  readonly manner: Manner;
  readonly pool: Pool;
  readonly speaker: number;
  /** Where the speaker is now. */
  readonly at: () => XZ;
  /** What it is about. It is read when the line starts, and `spoken` gets true then. */
  readonly about?: { readonly what?: Damage | undefined; spoken: boolean } | undefined;
}

export interface Stage {
  /** A line starts and takes so many seconds. */
  say(line: Line, polish: boolean, seconds: number, wish: Wish): void;
  /** The line that runs ends now. */
  hush(): void;
}

/** The higher rank speaks first; after `wait` seconds without the floor the line is dropped. */
export const MANNERS: Readonly<Record<Manner, { readonly rank: number; readonly wait: number }>> = {
  yell: { rank: 4, wait: Infinity },
  witness: { rank: 3, wait: 2 },
  dent: { rank: 2, wait: 3 },
  // The line belongs to the scene with the cigarette, so it is never dropped.
  smoke: { rank: 2, wait: Infinity },
  thought: { rank: 1, wait: 4 },
  // Drivers of cars that a thrown car hit, and drivers who step aside.
  grumble: { rank: 0, wait: 2 },
};

/** Silence (s) after each long line. */
export const SILENCE = 0.5;

const graphemes = new Intl.Segmenter("de", { granularity: "grapheme" });
/** A line of this text lasts 1.2 s and 0.06 s for each visible character, 2 to 5 s in all. */
export const lineSeconds = (text: string): number =>
  Math.min(5, Math.max(2, 1.2 + 0.06 * [...graphemes.segment(text)].length));

/**
 * Numbers from 0 to `count` - 1 in a shuffled order. All come once before one comes again, and
 * the first of a new round is not the last of the old one.
 */
export function createBag(count: number, rng: Rng): () => number {
  const bag: number[] = [];
  let last = -1;
  const swap = (a: number, b: number) => ([bag[a], bag[b]] = [bag[b] as number, bag[a] as number]);
  return () => {
    if (bag.length === 0) {
      for (let i = 0; i < count; i++) bag.push(i);
      // The bag is emptied from its end.
      const end = count - 1;
      for (let i = end; i > 0; i--) swap(i, rng.int(i + 1));
      if (end > 0 && bag[end] === last) swap(end, rng.int(end));
    }
    return (last = bag.pop() as number);
  };
}

interface Waiting {
  readonly wish: Wish;
  waited: number;
}

export function createVoices(seed: number, pools: Pools, stage: Stage) {
  const { W, ...others } = pools;
  const lists: Readonly<Record<string, Lines>> = { ...others, ...W };
  // Sorted, so that the seed of a bag does not go by the order in the file with the lines.
  const bags = new Map(
    Object.keys(lists)
      .sort()
      .map((key, n) => {
        const lines = lists[key] as Lines;
        const next = createBag(lines.length, createRng(mixSeed(seed, n)));
        return [key, () => lines[next()] as Line] as const;
      }),
  );
  let waiting: Waiting[] = [];
  /** Who has the floor, and the seconds left with the silence after the line. */
  let floor: { readonly wish: Wish; left: number } | undefined;

  /** Ends the line that runs, if there is one, and the silence after it. */
  function clearFloor() {
    if (floor && floor.left > SILENCE + ROUNDING) stage.hush();
    floor = undefined;
  }

  function start(wish: Wish) {
    clearFloor();
    const { pool, about, speaker } = wish;
    const draw = bags.get(pool === "W" ? (about?.what ?? "other") : pool) as () => Line;
    const line = draw();
    // The line of the cigarette stays in its German dialect, whoever says it (CR-08).
    const polish = pool !== "S" && isPolish(speaker);
    const seconds = lineSeconds(polish ? line.pl : line.de);
    floor = { wish, left: seconds + SILENCE };
    if (about) about.spoken = true;
    stage.say(line, polish, seconds, wish);
  }

  return {
    ask(wish: Wish) {
      waiting.push({ wish, waited: 0 });
    },
    /** One step. While it is `quiet` the line ends, and nobody waits any longer. */
    step(dt: number, quiet: boolean) {
      if (quiet) {
        clearFloor();
        waiting = [];
        return;
      }
      if (floor && (floor.left -= dt) <= ROUNDING) floor = undefined;
      waiting = waiting.filter((one) => {
        one.waited += dt;
        return one.waited <= MANNERS[one.wish.manner].wait + ROUNDING;
      });
      const rank = ({ wish }: { readonly wish: Wish }) => MANNERS[wish.manner].rank;
      // The first of the highest rank: the sort keeps the order of those who are equal.
      const [next] = [...waiting].sort((a, b) => rank(b) - rank(a));
      if (!next) return;
      // A yell never waits for a lower voice; two yells follow each other.
      const cuts = floor && next.wish.manner === "yell" && rank(next) > rank(floor);
      if (floor && !cuts) return;
      waiting = waiting.filter((one) => one !== next);
      start(next.wish);
    },
    /** True while nobody speaks and the silence is over. */
    get free(): boolean {
      return !floor;
    },
    /** True while this speaker speaks or waits for the floor: they must not leave the street. */
    holds: (speaker: number): boolean =>
      floor?.wish.speaker === speaker || waiting.some(({ wish }) => wish.speaker === speaker),
  };
}
