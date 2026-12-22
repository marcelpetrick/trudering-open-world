// SPDX-License-Identifier: GPL-3.0-or-later
import { shopsOrNone, shopsUrl, type Place } from "./places";

/** A world without the file has no places; that is no error. */
const NO_SHOPS = { format: 1, places: [] };

/** Fetches shops.json. Whatever goes wrong only turns the missions off (REQ-050). */
export function loadShops(
  files: Readonly<Record<string, unknown>>,
  manifestUrl: URL,
  warn: (text: string) => void,
): Promise<Place[]> {
  return shopsOrNone(async () => {
    const url = shopsUrl(files, manifestUrl);
    if (!url) return NO_SHOPS;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url.pathname}`);
    return response.json() as Promise<unknown>;
  }, warn);
}
