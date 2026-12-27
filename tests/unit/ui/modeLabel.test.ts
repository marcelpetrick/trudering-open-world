// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-064: the speed in the HUD line is a part of its own, so the dial can take its place.
import { describe, expect, it } from "vitest";
import { modeWords } from "../../../src/game/mode";
import { showMode, type ModeWords } from "../../../src/ui/modeLabel";

/** A span with the calls that the label uses; its text is that of its parts, as in a page. */
class Label {
  parts: (string | { className: string; textContent: string })[] = [];
  writes = 0;
  readonly ownerDocument = { createElement: () => ({ className: "", textContent: "" }) };
  get textContent() {
    return this.parts.map((part) => (typeof part === "string" ? part : part.textContent)).join("");
  }
  replaceChildren(...parts: Label["parts"]) {
    this.parts = parts;
    this.writes += 1;
  }
}
const show = (label: Label, words: ModeWords) => showMode(label as unknown as HTMLElement, words);

describe("showMode (REQ-064)", () => {
  it("keeps the whole text and wraps the speed and what follows it", () => {
    const label = new Label();
    show(label, { ...modeWords("car", 57 / 3.6), note: "Repairing" });
    expect(label.textContent).toBe("Car · 57 km/h · Repairing");
    expect(label.parts).toEqual([
      "Car",
      { className: "mode-speed", textContent: " · 57 km/h" },
      { className: "mode-note", textContent: " · Repairing" },
    ]);
    // Beside the car the player repairs on foot, without a speed (REQ-030).
    show(label, { name: "Walk", note: "Repairing" });
    expect(label.parts).toEqual(["Walk", { className: "mode-note", textContent: " · Repairing" }]);
    show(label, modeWords("walk", 0));
    expect(label.parts).toEqual(["Walk"]);
  });

  it("writes only a new text", () => {
    const label = new Label();
    show(label, { name: "Tank", speed: "0 km/h" });
    show(label, { name: "Tank", speed: "0 km/h" });
    expect(label.writes).toBe(1);
  });
});
