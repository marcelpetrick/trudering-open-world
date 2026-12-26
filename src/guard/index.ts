// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: the guard of the game in one object: the parts that may fail (parts.ts), the errors that
 * nobody caught (watch.ts), the graphics context (context.ts), and the box that tells the player
 * (notice.ts). `window.__guard` shows all of it to the browser tests, which expect no error.
 */
import { guardContext, type ContextOptions } from "./context";
import { startProblem } from "./files";
import { createReleaseCheck } from "./newRelease";
import { createNotice } from "./notice";
import { createParts, type Caught } from "./parts";
import { createWatch } from "./watch";

/** What the browser tests read. */
export interface GuardState {
  /** Errors that a part caught, and files that the game had to do without. */
  readonly caught: readonly Readonly<Caught>[];
  /** The texts about the missing files, each once. */
  readonly missing: readonly string[];
  /** Errors that nobody caught. */
  readonly errors: number;
  /** What the box says now. */
  readonly notice: string | undefined;
  /** How often the graphics context was lost. */
  readonly losses: number;
  /** Only with ?teleport in the address: the next piece of work of a part throws. */
  readonly breakNext?: (part: string) => void;
}

type Page = Pick<
  Window,
  "addEventListener" | "setTimeout" | "clearTimeout" | "document" | "fetch" | "location"
>;

export function createGuard(page: Page, log: Pick<Console, "error" | "warn">) {
  const parts = createParts((text, error) => log.error(text, error));
  const notice = createNotice(page.document.body, () => page.location.reload());
  let context: ReturnType<typeof guardContext> | undefined;
  const watch = createWatch({
    page,
    notice,
    rests: () => page.document.hidden || context?.lost === true,
  });
  const release = createReleaseCheck(page);
  const missing: string[] = [];
  const state: GuardState = {
    caught: parts.caught,
    missing,
    get errors() {
      return watch.errors;
    },
    get notice() {
      return notice.text;
    },
    get losses() {
      return context?.losses ?? 0;
    },
    ...(new URLSearchParams(page.location.search).has("teleport") && {
      breakNext: parts.breakNext,
    }),
  };
  Object.defineProperty(page, "__guard", { value: Object.freeze(state) });

  return {
    part: (...of: Parameters<typeof parts.part>) => parts.part(...of),
    /** A file or a lazy module did not load, and the game goes on without it. */
    missing: (text: string) => {
      parts.count("files", text);
      if (!missing.includes(text)) missing.push(text);
      log.warn(text);
      void release.check();
    },
    /** Says how the player reads that a newer release is there; it comes once. */
    tellNewRelease: release.tell,
    /** The game runs. */
    started: () => watch.started(),
    /** The game cannot start: the player reads why. */
    failed: (error: unknown) => {
      watch.started();
      notice.say("start", startProblem(error), true);
    },
    /** A picture is complete. */
    drawn: () => watch.drawn(),
    /** Listens to the canvas; call it after three.js does. */
    watchGraphics(options: Omit<ContextOptions, "notice" | "timers" | "warn">) {
      context = guardContext({
        ...options,
        notice,
        timers: page,
        warn: (error) => parts.note("graphics", error),
      });
      return context;
    },
  };
}
