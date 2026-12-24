// SPDX-License-Identifier: GPL-3.0-or-later
import type { SourceEntry } from "../ui/sources";

/**
 * The engine loops in web/public/ (REQ-042), made by tools/cut_car_sounds.py from a recording in
 * the public domain. CC0 asks for nothing; we name the author anyway.
 */
export const engineCredit = {
  what: "Engine sounds",
  text: "Car Engine Contact Recording - Mini Cooper S 2019 Gunning it by TheLittleCrow, changed: cut to five loops at fixed engine speeds, mono, resampled, level evened",
  licence: "CC0 1.0",
  url: "https://freesound.org/people/TheLittleCrow/sounds/669622/",
  licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
} as const satisfies SourceEntry;

/** The gear lever and handbrake sounds in web/public/ (REQ-042), cut by the same script. */
export const leverCredit = {
  what: "Gear lever and handbrake sounds",
  text: "Some sounds by Ziph, changed: cut short, mono, resampled",
  licence: "CC0 1.0",
  url: "https://opengameart.org/content/some-sounds-0",
  licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
} as const satisfies SourceEntry;

/**
 * The recorded siren in web/public/ (REQ-051), made by tools/cut_siren_loop.py. CC BY 4.0 asks
 * for the author, a link, the licence and a note of the changes; the licence file beside the
 * sound has the full text of the credit.
 */
export const sirenCredit = {
  file: "sounds/police-siren.wav",
  what: "Police siren",
  text: "WWS Policecarsiren by Work With Sounds / Konrad Gutkowski, changed: cut to a loop, mono, resampled",
  licence: "CC BY 4.0",
  url: "https://commons.wikimedia.org/wiki/File:WWS_Policecarsiren.ogg",
  licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
} as const satisfies SourceEntry & { readonly file: string };
