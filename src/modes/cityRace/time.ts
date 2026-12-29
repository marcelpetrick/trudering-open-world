// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: a time of the race as text. */
import type { Words } from "../../text/words";

/** For example 4:21.255 with three digits; the language gives the point or the comma. */
export function raceTime(seconds: number, digits: number, { num }: Pick<Words, "num">): string {
  const parts = 10 ** digits;
  // Rounded once for all, so 59.996 s are 1:00.00 and never 0:60.00.
  const all = Math.round(seconds * parts);
  const rest = num((all % (60 * parts)) / parts, digits);
  return `${Math.floor(all / (60 * parts))}:${rest.padStart(digits > 0 ? digits + 3 : 2, "0")}`;
}
