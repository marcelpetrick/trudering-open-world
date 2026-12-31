// SPDX-License-Identifier: GPL-3.0-or-later
/** What loads beside the world and is no part of it (REQ-073). The start can do without each of them. */
import { optional } from "./guard/files";
import type { QualitySetting } from "./look/quality";
import { loadPicnic } from "./picnic/load";
import { loadSquad } from "./police/lateSquad";

export async function loadBeside(quality: QualitySetting, missing: (text: string) => void) {
  const [shade, createPicnic, squadCode] = await Promise.all([
    // REQ-079: the dark contact below what stands and moves. Low quality does without it.
    optional(
      "The contact shade",
      () => (quality === "high" ? import("./look/contact") : undefined),
      undefined,
      missing,
    ),
    loadPicnic(missing),
    loadSquad(missing),
  ]);
  return { shade, createPicnic, squadCode };
}
