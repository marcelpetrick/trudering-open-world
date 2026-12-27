// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-019: the HUD shows whether the sound is muted; U toggles it.
import { expect, test } from "vitest";
import { createMuteViews, createSoundLabel, soundText } from "../../../src/ui/soundLabel";

// Vitest runs in Node, so these tests record the DOM calls.
class TestNode {
  readonly children: (TestNode | string)[] = [];
  readonly attributes = new Map<string, string>();
  readonly ownerDocument = { createElement: (tag: string) => new TestNode(tag) };
  textContent = "";
  writes = 0;

  constructor(readonly tag: string) {}

  append(...children: (TestNode | string)[]) {
    this.children.push(...children);
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
}

test("names the state and the key", () => {
  expect(soundText(true)).toBe("Muted (U)");
  expect(soundText(false)).toBe("Sound on (U)");
});

test("appends a labelled line part that shows each state, and tells the page when it is muted", () => {
  const details = new TestNode("p");
  const label = createSoundLabel(details as unknown as HTMLElement, true);
  const [span] = details.children;
  if (!(span instanceof TestNode)) throw new Error("no label");
  expect(span.tag).toBe("span");
  expect(span.attributes.get("id")).toBe("sound");
  expect(span.attributes.get("aria-live")).toBe("polite");
  expect(span.textContent).toBe("Muted (U)");
  // The display is calm: the page shows only that the sound is off (REQ-079).
  expect(span.attributes.get("data-muted")).toBe("true");
  label.set(false);
  expect(span.textContent).toBe("Sound on (U)");
  expect(span.attributes.get("data-muted")).toBe("false");
  label.set(true);
  expect(span.textContent).toBe("Muted (U)");
});

test("keeps every view of the mute state in sync, each new view starting with the state", () => {
  const seen: string[] = [];
  const views = createMuteViews(true);
  views.add((muted) => seen.push(`label ${muted}`));
  views.set(false);
  views.add((muted) => seen.push(`checkbox ${muted}`));
  views.set(true);
  expect(seen).toEqual([
    "label true",
    "label false",
    "checkbox false",
    "label true",
    "checkbox true",
  ]);
});
