// SPDX-License-Identifier: GPL-3.0-or-later
import type { SourceEntry } from "../ui/sources";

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
