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
/** What an officer says who pulls the player out of a tank (REQ-095). */
export const PULL_LINE = "Raus da, Freund!";
/** What the player tries before the officers are there. */
export const EXCUSE_LINES = [
  "I bin's Taxi!",
  "Kaffee, Chef?",
  "Is scho Wiesn?",
  "Der Baum war's!",
  "Parkschein? Da!",
  "Gas war links?",
  "Mein Navi war's!",
  "I muaß aufs Klo!",
] as const;
/** What the player says to the blows. */
export const FIGURE_LINES = [
  "Aua!",
  "Des kitzelt!",
  "I war's ned!",
  "Ned die Frisur!",
  "Is ja gut!",
  "Mei Hintern!",
  "Mei Leberkas!",
  "Ned ins Gsicht!",
  "Links juckt's!",
  "Is des Massage?",
  "Bitte tiefer!",
  "Au, mei Karma!",
  "I sag's Mama!",
  "Zefix, mei Zeh!",
  "Bio-Watschn?",
  "Takt halten!",
  "Noch a Runde?",
  "Des gibt Punkte!",
] as const;
/** What the player says when they get up, with stars round the head. */
export const DIZZY_LINES = [
  "Wo bin i?",
  "Schöne Sterne!",
  "Nomoi, bitte!",
  "Wer hat gwonna?",
  "Fünf Sterne!",
] as const;
/** When the officers go. */
export const GOODBYE_LINE = "Feierabend!";

/** Each line is a row of 96 pixels in one picture: at most 42, so that it fits 4096 pixels. */
export const ARREST_LINES: readonly string[] = [
  ...OFFICER_LINES,
  PULL_LINE,
  ...EXCUSE_LINES,
  ...FIGURE_LINES,
  ...DIZZY_LINES,
  GOODBYE_LINE,
];
