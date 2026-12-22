// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What a person shouts at the driver who made them jump aside (REQ-031): short lines in German,
 * Bavarian and the slang of the young, friendly enough for all ages (A-29).
 */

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
  "Bist du ein NPC?",
  "Goofy Fahrstil!",
  "Führerschein?!",
] as const;

/** A bubble with the line stays this long, in seconds. */
export const SHOUT_SECONDS = 2;

/** The index of the line that person `id` shouts at their `event`-th jump (1, 2, ...). */
export function shoutLine(id: number, event: number): number {
  let hash = Math.imul(id, 0x9e3779b1) ^ Math.imul(event, 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return ((hash ^ (hash >>> 13)) >>> 0) % SHOUT_LINES.length;
}
