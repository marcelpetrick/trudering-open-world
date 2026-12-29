// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: the guard as main.ts uses it, and what the browser tests read of it.
import { describe, expect, it, vi } from "vitest";
import { createGuard, type GuardState } from "../../../src/guard";
import { NeededFileError } from "../../../src/guard/files";
import { LONG_START, STILL } from "../../../src/guard/watch";
import { say } from "../../../src/text/language";
import { wordsOf } from "../text/lines";
import { button, TestElement } from "../ui/testDom";
import { fakePage } from "./fakePage";

function setup(search = "") {
  const fake = fakePage();
  const body = new TestElement("body");
  const reload = vi.fn();
  const document = { body, hidden: false };
  const page = { ...fake.page, document, location: { search, reload } };
  const log = { error: vi.fn(), warn: vi.fn() };
  const guard = createGuard(page as unknown as Window, log);
  const state = (page as unknown as { __guard: GuardState }).__guard;
  return { ...fake, body, document, guard, log, page, reload, state };
}

describe("REQ-080 the guard of the game", () => {
  it("shows nothing and no error at the start", () => {
    const { body, state } = setup();
    expect(body.children[0]?.hidden).toBe(true);
    expect(state).toMatchObject({ caught: [], errors: 0, notice: undefined, losses: 0 });
    expect(Object.isFrozen(state)).toBe(true);
    expect(state.breakNext).toBeUndefined();
  });

  it("counts the errors of the parts and the files that are missing", () => {
    const { guard, log, state } = setup("?teleport");
    const crows = guard.part("crows", { off: () => undefined });
    state.breakNext?.("crows");
    crows.run(() => 1, 0);
    guard.missing("The trees did not load");
    guard.missing("The roads did not load");
    // The next try fails too: the list stays short.
    guard.missing("The roads did not load");
    expect(state.missing).toEqual(["The trees did not load", "The roads did not load"]);
    expect(state.caught).toEqual([
      { part: "crows", message: "broken on purpose", count: 1 },
      { part: "files", message: "The trees did not load", count: 3 },
    ]);
    expect(log.error.mock.calls).toEqual([
      ['An error in the part "crows"; the game goes on.', new Error("broken on purpose")],
    ]);
    expect(log.warn.mock.calls).toEqual([
      ["The trees did not load"],
      ["The roads did not load"],
      ["The roads did not load"],
    ]);
  });

  it("asks for a newer release when a file is missing, and tells the player once", async () => {
    const { guard, page } = setup();
    const text = '<script type="module" src="./assets/index-new.js"></script>';
    const fetch = vi.fn(() => Promise.resolve({ text: () => Promise.resolve(text) }));
    const querySelectorAll = () => [{ src: "https://example.org/assets/index-old.js" }];
    Object.assign(page, { fetch });
    Object.assign(page.document, { querySelectorAll });
    const show = vi.fn();
    guard.tellNewRelease(show);
    guard.missing("The crows did not load");
    guard.missing("The menus did not load");
    await vi.waitFor(() => expect(wordsOf(show)).toEqual([[say().guard.newRelease]]));
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("says why the game cannot start and loads again on request", () => {
    const { body, guard, pass, reload, state } = setup();
    guard.failed(new NeededFileError("ground", "HTTP 404"));
    expect(state.notice).toContain("The shape of the ground did not load");
    button(body, "Load again").listeners.get("click")?.();
    expect(reload).toHaveBeenCalledOnce();
    // The start is over, so nothing says that it takes long.
    pass(LONG_START);
    expect(state.notice).toContain("The shape of the ground did not load");
  });

  it("says that a start takes long until the game runs", () => {
    const { guard, pass, state } = setup();
    pass(LONG_START);
    expect(state.notice).toBe(say().guard.slowStart);
    guard.started();
    expect(state.notice).toBeUndefined();
  });

  it("says that the game stands still, but not in a hidden tab or without the graphics", () => {
    const { document, guard, pass, send, state } = setup();
    guard.drawn();
    const graphics = guard.watchGraphics({
      canvas: { addEventListener: (_: string, work: (event: Event) => void) => (canvas[_] = work) },
      pause: () => undefined,
      restore: () => {
        throw new Error("no memory");
      },
      resume: () => undefined,
    });
    document.hidden = true;
    send("error", { message: "boom" });
    pass(STILL);
    expect([state.errors, state.notice]).toEqual([1, undefined]);
    document.hidden = false;
    canvas.webglcontextlost?.(new Event("webglcontextlost"));
    expect([graphics.lost, state.losses, state.notice]).toEqual([true, 1, say().guard.lost]);
    pass(STILL);
    expect(state.notice).toBe(say().guard.lost);
    canvas.webglcontextrestored?.(new Event("webglcontextrestored"));
    expect(state.caught).toEqual([{ part: "graphics", message: "no memory", count: 1 }]);
  });

  it("offers to load again when no picture follows an error", () => {
    const { guard, pass, send, state } = setup();
    guard.drawn();
    send("error", { message: "boom" });
    pass(STILL);
    expect(state.notice).toBe(say().guard.stopped);
  });
});

const canvas: Record<string, ((event: Event) => void) | undefined> = {};
