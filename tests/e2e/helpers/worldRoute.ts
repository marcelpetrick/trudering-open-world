// SPDX-License-Identifier: GPL-3.0-or-later
import type { Page, Route } from "@playwright/test";

/** Matches the address of a world file, whatever hash of its release it carries (REQ-080). */
export const worldAddress = (name: string) => (url: URL) =>
  url.pathname.endsWith(`/world/turnerschule/${name}`);

/**
 * Gives the game other content for some files of the world. Their sizes leave the list in the
 * manifest, else the game refuses them (REQ-080). Returns the names that the game has asked for: a
 * test that needs its own file checks that the game took it.
 */
export async function replaceWorldFiles(
  page: Page,
  answers: Readonly<Record<string, (route: Route) => Promise<void>>>,
): Promise<ReadonlySet<string>> {
  const asked = new Set<string>();
  await page.route(worldAddress("manifest.json"), async (route) => {
    const response = await route.fetch();
    const json = (await response.json()) as { fileChecks: Record<string, unknown> };
    for (const name of Object.keys(answers)) {
      if (!(name in json.fileChecks)) throw new Error(`The world has no file ${name}.`);
    }
    const fileChecks = Object.fromEntries(
      Object.entries(json.fileChecks).filter(([name]) => !(name in answers)),
    );
    await route.fulfill({ response, json: { ...json, fileChecks } });
  });
  for (const [name, answer] of Object.entries(answers)) {
    await page.route(worldAddress(name), async (route) => {
      await answer(route);
      asked.add(name);
    });
  }
  return asked;
}
