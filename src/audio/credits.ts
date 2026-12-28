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

/**
 * The line of the driver who smokes (REQ-088), made by tools/make_voice_line.py. Our own synthetic
 * speech, given away under CC0. Another recording needs its own author, address and licence here.
 */
export const smokeCredit = {
  file: "sounds/driver-smoke.wav",
  what: "Voice of the driver who smokes",
  text: "Synthetic speech made for this game with eSpeak NG, Rubber Band and FFmpeg",
  licence: "CC0 1.0",
  url: "https://github.com/marcelpetrick/trudering-open-world/blob/main/tools/make_voice_line.py",
  licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
} as const satisfies SourceEntry & { readonly file: string };

/** The crows (REQ-070), made by tools/cut_crow_calls.py. CC0 asks for nothing; we say it anyway. */
export const crowSounds = {
  calls: "sounds/crow-calls.wav",
  flock: "sounds/crow-flock.wav",
} as const;
export const crowCredits = [
  {
    what: "Raven calls",
    text: "Raven 2 by Bidone, changed: cut to single calls, less noise, mono, resampled",
    licence: "CC0 1.0",
    url: "https://freesound.org/s/67356/",
  },
  {
    what: "Raven calls from Alaska",
    text: "Raven Squawks by mycompasstv, changed: cut to single calls, less noise, mono, resampled",
    licence: "CC0 1.0",
    url: "https://freesound.org/s/476693/",
  },
  {
    what: "Flock of crows",
    text: "flock of crows by Fenodyrie, changed: cut to a loop, less noise, mono, resampled",
    licence: "CC0 1.0",
    url: "https://freesound.org/s/565911/",
  },
] as const satisfies readonly SourceEntry[];
