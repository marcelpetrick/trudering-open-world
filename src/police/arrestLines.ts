// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the officers and the player call out in the arrest scene (REQ-061): short, silly lines in
 * German and Bavarian, for all ages and against nobody, in the way of the people's shouts (REQ-031).
 */

/** In NFC Unicode, at most 16 graphemes each, so they fit one bubble. */
export const OFFICER_LINES = [
  "Halt, Bürscherl!",
  "Ausweis, bitte!",
  "Hab ich dich!",
  "Des kost' extra!",
  "Zack!",
  "Ned mit uns!",
  "Hände hoch!",
  "Schluss jetzt!",
] as const;
export const FIGURE_LINES = [
  "Aua!",
  "Des kitzelt!",
  "I war's ned!",
  "Ned die Frisur!",
  "Is ja gut!",
  "Mei Hintern!",
] as const;
/** When the officers go, and when the player gets up. */
export const GOODBYE_LINE = "Feierabend!";
export const DIZZY_LINE = "Wo bin i?";

export const ARREST_LINES: readonly string[] = [
  ...OFFICER_LINES,
  ...FIGURE_LINES,
  GOODBYE_LINE,
  DIZZY_LINE,
];
