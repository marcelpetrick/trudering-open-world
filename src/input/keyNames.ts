// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-106: what stands on a key. The browser knows it where it has a layout map; else there is a table
 * for German and US keyboards. Keys with a word on them have it from src/text, in each language.
 */

/** The sign on each key that types one, by the code of the key. */
export interface KeyNames {
  get(code: string): string | undefined;
}
/** The words on keys (src/text/en.ts, `keyNames`). */
export type KeyWords = Readonly<Record<string, string>>;

/** The places of these keys, and their signs on a US and on a German keyboard. */
const PLACES = ["Minus", "Equal", "BracketLeft", "BracketRight", "Semicolon", "Quote"].concat([
  "Backslash",
  "Slash",
  "Backquote",
  "IntlBackslash",
  "Comma",
  "Period",
  "KeyY",
  "KeyZ",
]);
const US = "-=[];'\\/`\\,.YZ";
const GERMAN = "ß´Ü+ÖÄ#-^<,.ZY";
/** The same on every keyboard. */
const SIGNS: KeyWords = {
  Escape: "Esc",
  ...{ ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" },
  ...{ NumpadAdd: "Num +", NumpadSubtract: "Num -", NumpadMultiply: "Num *" },
  ...{ NumpadDivide: "Num /", NumpadDecimal: "Num ." },
};

/** The names for a browser without a layout map, by its language. */
export function baseNames(language: string): KeyNames {
  const signs = /^de\b/i.test(language) ? GERMAN : US;
  return { get: (code) => signs.charAt(PLACES.indexOf(code)) };
}

/** "ß" has no capital letter of one sign. */
function capital(sign: string) {
  const upper = sign.toUpperCase();
  return upper.length === sign.length ? upper : sign;
}

/** What stands on one key. */
export function keyName(code: string, words: KeyWords, names: KeyNames): string {
  const word = words[code] ?? SIGNS[code];
  if (word) return word;
  const sign = names.get(code)?.normalize("NFC").trim();
  return sign ? capital(sign) : code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Num ");
}

/** The names of the keys of one action: both Shift keys are "Shift", and Enter counts once. */
export function namesOf(codes: readonly string[], words: KeyWords, names: KeyNames): string[] {
  const both = codes.includes("ShiftLeft") && codes.includes("ShiftRight");
  const all = codes
    .filter((code) => !(code === "NumpadEnter" && codes.includes("Enter")))
    .map((code) => keyName(both && code.startsWith("Shift") ? "Shift" : code, words, names));
  return [...new Set(all)];
}
