// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104, A-414: the name of a finisher, counted in the characters that the player sees. */

/** The longest name, in visible characters. */
export const NAME_LENGTH = 12;

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** The first 12 visible characters, for the field while the player types. */
export const cutName = (text: string) =>
  Array.from(graphemes.segment(text), ({ segment }) => segment)
    .slice(0, NAME_LENGTH)
    .join("");

/**
 * The name as the list keeps it: composed letters (NFC), single spaces, none around it, and no signs that
 * turn the direction of the line. It may be empty.
 */
export const cleanName = (text: string) =>
  cutName(
    text
      .normalize("NFC")
      .replace(/(?!\s)[\p{Cc}\p{Bidi_Control}]/gu, "")
      .replace(/\s+/gu, " ")
      .trim(),
  ).trimEnd();
