// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from "vitest";
import { trackHudBottom } from "../../../src/ui/hudBottom";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("trackHudBottom", () => {
  it("gives the page the lower edge of the HUD box each time the box or the window changes", () => {
    const observed: unknown[] = [];
    let changed = (): void => expect.unreachable("nothing is observed");
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          changed = callback;
        }
        observe(element: unknown) {
          observed.push(element);
        }
      },
    );
    let bottom = 178.1;
    const hud = {};
    const set: [string, string][] = [];
    const header = {
      parentElement: hud,
      ownerDocument: {
        documentElement: {
          style: { setProperty: (name: string, value: string) => set.push([name, value]) },
        },
      },
      getBoundingClientRect: () => ({ bottom }),
    };
    trackHudBottom(header as unknown as HTMLElement);
    // The browser calls once at the start for each observed element.
    expect(observed).toEqual([header, hud]);
    expect(set).toEqual([]);
    changed();
    bottom = 192;
    changed();
    expect(set).toEqual([
      ["--hud-bottom", "178.1px"],
      ["--hud-bottom", "192px"],
    ]);
  });
});
