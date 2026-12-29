// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The rules of the times-table question after a catch (REQ-100): which question comes, what counts as
 * an answer, and how long the vehicle stays away after a wrong one. Pure.
 */
export interface Question {
  readonly a: number;
  readonly b: number;
}

export const QUIZ = {
  /** Both numbers lie from the least to the most. */
  least: 2,
  most: 10,
  /** The vehicle is impounded for so long after a wrong answer, in seconds of the game. */
  impound: 60,
} as const;

/** Far outside the map: nobody sees the impounded vehicle, runs into it or gets in. */
export const POUND = { x: 20_000, z: 20_000, heading: 0 } as const;

const NUMBERS = Array.from({ length: QUIZ.most - QUIZ.least + 1 }, (_, i) => QUIZ.least + i);
const ALL: readonly Question[] = NUMBERS.flatMap((a) => NUMBERS.map((b) => ({ a, b })));

/** The next question; `pick` gives a number below the count. 7 × 6 after 6 × 7 is the same one. */
export function nextQuestion(pick: (count: number) => number, last?: Question): Question {
  const same = ({ a, b }: Question) =>
    last !== undefined && a * b === last.a * last.b && (a === last.a || a === last.b);
  const others = ALL.filter((one) => !same(one));
  return others[pick(others.length)] as Question;
}

/** The number that the player means; undefined for an entry that is none. */
export function readAnswer(entry: string): number | undefined {
  // A Chinese keyboard can write digits of full width.
  const text = entry.normalize("NFKC").trim();
  return /^\d{1,3}$/.test(text) ? Number(text) : undefined;
}

export const resultOf = ({ a, b }: Question) => a * b;
