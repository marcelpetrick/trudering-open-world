// SPDX-License-Identifier: GPL-3.0-or-later
import type { FetchFile } from "../guard/worldFetch";
import { shopsOrNone, shopsUrl, type Place } from "./places";

/** A world without the file has no places; that is no error. */
const NO_SHOPS = { format: 1, places: [] };

/** Fetches shops.json. Whatever goes wrong only turns the missions off (REQ-050). */
export function loadShops(
  files: Readonly<Record<string, unknown>>,
  manifestUrl: URL,
  fetchFile: FetchFile,
  warn: (text: string) => void,
): Promise<Place[]> {
  return shopsOrNone(async () => {
    const url = shopsUrl(files, manifestUrl);
    if (!url) return NO_SHOPS;
    return (await fetchFile(url)).json() as Promise<unknown>;
  }, warn);
}
