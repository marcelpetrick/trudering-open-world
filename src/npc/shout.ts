// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What a person shouts at the driver who made them jump aside (REQ-031): short lines in German,
 * Bavarian and the slang of the young, friendly enough for all ages (A-29), and in Polish from those
 * who speak it (REQ-088).
 */
import { isPolish, otherLine } from "./street/startRules";

/** The lines, in NFC Unicode; at most 16 graphemes each, so they fit one bubble. */
export const SHOUT_LINES = [
  "Hey!",
  "Pass doch auf!",
  "Spinnst du?",
  "Langsam!",
  "Obacht!",
  "Hoppla!",
  "Geht's noch?",
  "Ned so schnell!",
  "Vorsicht!",
  "Gemütlich!",
  "Six seven!",
  "Digga, was?!",
  "Bruh!",
  "Alter, chill!",
  "Sheesh!",
  "Kein Rizz!",
  "Aura minus 1000!",
  "Voll lost!",
  "Das crazy, Bro!",
  "Cringe, ey!",
  "Skibidi bremsen!",
  "Voll der NPC!",
  "Goofy Fahrstil!",
  "Führerschein?!",
] as const;

/** The same in Polish. */
export const POLISH_SHOUTS = [
  "Ej!",
  "Uważaj!",
  "Powoli!",
  "Ojej!",
  "Gdzie się pali?!",
  "No halo?!",
] as const;
export type PolishShout = (typeof POLISH_SHOUTS)[number];

/** All of them, in the order of the first rows of the speech bubbles. */
export const SHOUTS = [...SHOUT_LINES, ...POLISH_SHOUTS] as const;
export type Shout = (typeof SHOUTS)[number];

/** A bubble with the line stays this long, in seconds. */
export const SHOUT_SECONDS = 2;

/**
 * The line that person `id` shouts at their `event`-th jump (1, 2, ...): its place in SHOUTS. A person
 * never changes the language.
 */
export function shoutLine(id: number, event: number): number {
  let hash = Math.imul(id, 0x9e3779b1) ^ Math.imul(event, 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  const pick = (hash ^ (hash >>> 13)) >>> 0;
  if (!isPolish(id)) return pick % SHOUT_LINES.length;
  return SHOUT_LINES.length + (pick % POLISH_SHOUTS.length);
}

/**
 * REQ-088: this row of SHOUTS, or the next one of the same language when `last` was the same: a line
 * never comes twice in a row.
 */
export function freshShout(row: number, last: number): number {
  const german = SHOUT_LINES.length;
  const [first, count] = row < german ? [0, german] : [german, POLISH_SHOUTS.length];
  return first + otherLine(row - first, last - first, count);
}
