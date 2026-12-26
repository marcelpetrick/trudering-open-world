// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: a part that loads later can fail because a newer release has replaced its file. So after
 * each file that did not load this asks the server whether its page still names the script that runs
 * here. If it names another one, the player reads once that a newer version is there.
 */
type Page = Pick<Window, "document" | "fetch" | "location" | "setTimeout">;

export const NEW_RELEASE = "There is a new version of the game. Load the page again.";

/** So long it asks no more after an answer without a newer release (ms). */
export const AGAIN = 60_000;

/** The script of the start in the built page. Each release gives it another name. */
const SCRIPT = /assets\/index-[\w-]+\.js/;

export function createReleaseCheck(page: Page) {
  let resting = false;
  let found = false;
  let show: ((text: string) => void) | undefined;

  function tellOnce() {
    if (!found || !show) return;
    found = false;
    show(NEW_RELEASE);
  }

  return {
    /** Asks the server, at most once a minute. Never fails. */
    check: async (): Promise<void> => {
      if (resting) return;
      resting = true;
      try {
        const answer = await page.fetch(page.location.href, { cache: "no-store" });
        const [script] = SCRIPT.exec(await answer.text()) ?? [];
        // A script that a browser extension adds is not the game.
        const own = [...page.document.querySelectorAll<HTMLScriptElement>("script[src]")];
        found = script !== undefined && !own.some(({ src }) => src.includes(script));
      } catch {
        // Without a connection nobody knows.
      }
      // After the hint it never asks again.
      if (found) tellOnce();
      else page.setTimeout(() => (resting = false), AGAIN);
    },
    /** Shows the hint with `how`, now or as soon as a newer release is known. */
    tell: (how: (text: string) => void) => {
      show = how;
      tellOnce();
    },
  };
}
