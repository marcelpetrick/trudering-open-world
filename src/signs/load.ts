// SPDX-License-Identifier: GPL-3.0-or-later
// Browser glue: fetch needs a page. The e2e test loads the real file; parseSigns is unit-tested.
import { parseSigns, type SignsData } from "./data";

/** Fetches and checks signs.json; a world without the file has no signs. */
export async function loadSigns(url: URL | null): Promise<SignsData> {
  if (!url) return { signs: [], streets: [] };
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url.pathname} (HTTP ${response.status}).`);
  return parseSigns(await response.json());
}
