// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-072: the keys of the HUD help line as key caps.
import { afterEach, describe, expect, it } from "vitest";
import { openKeys, saveKeys } from "../../../src/input/keyStore";
import { isKeyId } from "../../../src/input/keyTable";
import { en } from "../../../src/text/en";
import { say } from "../../../src/text/language";
import { KEY_LINES } from "../../../src/ui/controls";
import { actionsOf, capOf, createKeyLine } from "../../../src/ui/keyLine";
import { keyPage } from "../input/keyPage";
import { lineText } from "../text/lines";
import { TestElement, all, textOf } from "./testDom";

function line() {
  const element = new TestElement("span");
  return { element, show: createKeyLine(element as unknown as HTMLElement) };
}

describe("the lines of keys (REQ-072)", () => {
  it("have a key in every entry, apart from the two without one", () => {
    const entries = Object.values(KEY_LINES).flat();
    const without = entries.filter((entry) => capOf(entry) === "");
    expect([...new Set(without.map((entry) => say().line[entry]))].sort()).toEqual([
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

describe("the key caps (REQ-106)", () => {
  afterEach(() => openKeys(keyPage()));

  it("belong to an action of the player in every entry", () => {
    for (const entry of Object.keys(en.line) as (keyof typeof en.line)[])
      for (const id of actionsOf(entry)) expect(isKeyId(id), `${entry} ${id}`).toBe(true);
  });

  it("have the keys of now: signs in one word, and longer names apart", () => {
    saveKeys({ alone: { forward: ["KeyI"], back: ["ArrowDown"], enter: ["Slash"] } });
    expect(
      ["walk", "drive", "steer", "leave", "help"].map((entry) => capOf(entry as "walk")),
    ).toEqual(["IA↓D", "I/↓", "A/D", "/", "H"]);
    saveKeys({ alone: { forward: ["Numpad8"] } });
    expect([capOf("walk"), capOf("drive")]).toEqual(["Num 8/A/S/D", "Num 8/S"]);
  });

  it("are a dash for an action without a key", () => {
    saveKeys({ alone: { picnic: [], left: [], right: [] } });
    expect([capOf("picnic"), capOf("steer"), capOf("walk")]).toEqual(["–", "–", "W–S–"]);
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
