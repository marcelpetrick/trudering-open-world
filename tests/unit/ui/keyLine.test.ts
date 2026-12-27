// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-072: the keys of the HUD help line as key caps.
import { describe, expect, it } from "vitest";
import { say } from "../../../src/text/language";
import { KEY_LINES } from "../../../src/ui/controls";
import { createKeyLine } from "../../../src/ui/keyLine";
import { lineText } from "../text/lines";
import { TestElement, all, textOf } from "./testDom";

function line() {
  const element = new TestElement("span");
  return { element, show: createKeyLine(element as unknown as HTMLElement) };
}

describe("the lines of keys (REQ-072)", () => {
  it("have a key in every entry, apart from the two without one", () => {
    const entries = Object.values(KEY_LINES).flat();
    const without = entries.map((entry) => say().line[entry]).filter(({ key }) => !key);
    expect([...new Set(without.map(({ words }) => words))].sort()).toEqual([
      "drag to look",
      "hold Space big jump",
    ]);
  });

  it("have the keys of a house", () => {
    expect(lineText(KEY_LINES.inside)).toBe(
      "WASD walk · Shift run · drag to look · E at the door go out · M map · U sound · H help",
    );
  });
});

describe("createKeyLine (REQ-072)", () => {
  it("shows the keys as key caps with the same text", () => {
    const { element, show } = line();
    show(["enter", "look", "drive"]);
    expect(textOf(element)).toBe("F car · drag to look · W/S drive");
    expect(all(element, "kbd").map((kbd) => kbd.textContent)).toEqual(["F", "W/S"]);
  });

  it("builds the line again only for another text", () => {
    const { element, show } = line();
    show(["enter"]);
    const [first] = element.children;
    show(["enter"]);
    expect(element.children[0]).toBe(first);
    show(["leave"]);
    expect(textOf(element)).toBe("F leave");
  });
});
