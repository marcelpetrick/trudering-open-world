// SPDX-License-Identifier: GPL-3.0-or-later
import { pickQuality, type QualitySetting } from "./quality";

/** The parts of the browser window that the quality choice reads. */
export interface QualityPage {
  location: { search: string };
  localStorage: Pick<Storage, "getItem" | "setItem">;
  matchMedia(query: string): { matches: boolean };
}

const KEY = "look-quality";
const chosen = new WeakMap<QualityPage, QualitySetting>();

function stored(page: QualityPage): string | null {
  try {
    return page.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** WebGL renderer names of CPU-only implementations (no graphics card). */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software/i;

/**
 * The quality of this page: `?quality=low|high` (kept for later visits), the stored choice,
 * or high on devices with a mouse or trackpad and low on touch-only ones or when the WebGL
 * renderer (`rendererName`, from WEBGL_debug_renderer_info) runs on the CPU.
 */
export function lookQuality(page: QualityPage = window, rendererName = ""): QualitySetting {
  const known = chosen.get(page);
  if (known) return known;
  const coarseOnly = !page.matchMedia("(any-pointer: fine)").matches;
  const software = SOFTWARE.test(rendererName);
  const quality = pickQuality(page.location.search, stored(page), coarseOnly, software);
  if (new URLSearchParams(page.location.search).get("quality") === quality) {
    try {
      page.localStorage.setItem(KEY, quality);
    } catch {
      // Private mode can block storage; the address still sets the quality.
    }
  }
  chosen.set(page, quality);
  return quality;
}
