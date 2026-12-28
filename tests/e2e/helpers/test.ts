// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: the test of every browser spec. Import `test`, `expect` and the types from here and not
 * from Playwright (eslint.config.js checks it). After each test it fails for every error of the
 * game, also for one that a part caught and that the player never saw. A test that breaks something
 * on purpose names it: `allowed.push("crows")`, or "uncaught". A test that takes a file away names it
 * too, with words of its warning: `missing.push("shops.json")`. Any other missing file fails the test.
 */
import { expect, test as base } from "@playwright/test";

// The own `test` below comes before the one of Playwright.
export * from "@playwright/test";

const PART = /^An error in the part "([^"]+)"/;

const limit = base.setTimeout.bind(base);
base.setTimeout = (ms: number) => limit(ms * 6);
export const test = base.extend<{ allowed: string[]; missing: string[]; noErrors: undefined }>({
  page: async ({ page }, use) => {
    const wait = page.waitForFunction.bind(page) as (...all: unknown[]) => unknown;
    page.waitForFunction = ((f: unknown, a: unknown, o: { timeout?: number } = {}) =>
      wait(f, a, { ...o, timeout: (o.timeout ?? 30_000) * 6 })) as typeof page.waitForFunction;
    await use(page);
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures from the pattern
  allowed: async ({}, use) => {
    await use([]);
  },
  // eslint-disable-next-line no-empty-pattern -- as above
  missing: async ({}, use) => {
    await use([]);
  },
  noErrors: [
    async ({ page, allowed, missing }, use) => {
      // The listeners also see the errors before a reload.
      const seen = new Map<string, string>();
      page.on("pageerror", ({ message }) => {
        if (!message.startsWith("ResizeObserver loop")) seen.set("uncaught", message);
      });
      page.on("console", (message) => {
        const part = PART.exec(message.text())?.[1];
        if (message.type() === "error" && part) seen.set(part, message.text());
      });
      await use(undefined);
      const state = page.isClosed()
        ? undefined
        : await page.evaluate(() => {
            const { caught = [], errors = 0, missing = [] } = window.__guard ?? {};
            return { caught: caught.map((one) => ({ ...one })), errors, missing: [...missing] };
          });
      const texts = state?.missing ?? [];
      expect(
        texts.filter((text) => !missing.some((name) => text.includes(name))),
        "missing files that the test does not name",
      ).toEqual([]);
      expect(
        missing.filter((name) => !texts.some((text) => text.includes(name))),
        "files that the test takes away and that the game did not miss",
      ).toEqual([]);
      for (const { part, message } of state?.caught ?? [])
        if (part !== "files") seen.set(part, message);
      if (state?.errors) seen.set("uncaught", seen.get("uncaught") ?? "window.__guard.errors");
      const surprises = [...seen].filter(([part]) => !allowed.includes(part));
      expect(surprises, "errors of the game, also the caught ones").toEqual([]);
      expect(
        allowed.filter((part) => !seen.has(part)),
        "errors that the test allows and that did not happen",
      ).toEqual([]);
    },
    { auto: true },
  ],
});
