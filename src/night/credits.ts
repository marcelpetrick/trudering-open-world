// SPDX-License-Identifier: GPL-3.0-or-later
import type { SourceEntry } from "../ui/sources";

/**
 * The stars (REQ-075), cut by tools/cut_stars.py. The licence asks for its text and the copyright
 * line beside the data: the script writes both into the file that `licenceUrl` links. Add this
 * credit to src/ui/sources.ts in the same change that ships the file (docs/assets.md).
 */
export const starCredit = {
  file: "stars/stars.bin",
  what: "Stars",
  text: "d3-celestial by Olaf Frohn, places and colours from the XHIP catalogue, changed: cut to the stars up to magnitude 5.5, rounded, packed",
  licence: "BSD-3-Clause",
  url: "https://github.com/ofrohn/d3-celestial",
  licenceUrl: "./stars/stars.LICENSE.txt",
} as const satisfies SourceEntry & { readonly file: string };
