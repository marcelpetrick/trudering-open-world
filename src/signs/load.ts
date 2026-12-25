// SPDX-License-Identifier: GPL-3.0-or-later
// Browser glue: fetch needs a page. The e2e test loads the real file; parseSigns is unit-tested.
import type { FetchFile } from "../guard/worldFetch";
import { parseSigns, type SignsData } from "./data";

/** Fetches and checks signs.json; a world without the file has no signs. */
export async function loadSigns(url: URL | null, fetchFile: FetchFile): Promise<SignsData> {
  if (!url) return { signs: [], streets: [] };
  return parseSigns(await (await fetchFile(url)).json());
}
