// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-072: the keys of the HUD help line as key caps.
import { describe, expect, it } from "vitest";
import { INSIDE_CONTROLS } from "../../../src/inside/doorKey";
import { controlsText } from "../../../src/game/mode";
import { createKeyLine, keyParts } from "../../../src/ui/keyLine";
import { TestElement, all, textOf } from "./testDom";

const keys = (text: string) => keyParts(text).map(([key]) => key);

describe("keyParts (REQ-072)", () => {
  it("parts each entry into its key and its words", () => {
    expect(keyParts("WASD walk · Space handbrake · drag to look · H help")).toEqual([
      ["WASD", " walk"],
      ["Space", " handbrake"],
      ["", "drag to look"],
      ["H", " help"],
    ]);
    expect(keys("W/S drive · A/D steer · Shift fast")).toEqual(["W/S", "A/D", "Shift"]);
    // Held keys keep their word outside the cap.
    expect(keyParts("hold Space big jump")).toEqual([["", "hold Space big jump"]]);
  });

  it("finds a key in every entry of every help line, apart from the two without one", () => {
    const lines = [
      ...(["walk", "car", "fly"] as const).map((mode) => controlsText(mode)),
      controlsText("walk", true),
      INSIDE_CONTROLS,
    ];
    const without = lines.flatMap((line) =>
      keyParts(line).flatMap(([key, words]) => (key ? [] : [words])),
    );
    expect([...new Set(without)].sort()).toEqual(["drag to look", "hold Space big jump"]);
  });
});

describe("createKeyLine (REQ-072)", () => {
  it("shows the keys as key caps with the same text", () => {
    const element = new TestElement("span");
    const show = createKeyLine(element as unknown as HTMLElement);
    show("F car · drag to look");
    expect(textOf(element)).toBe("F car · drag to look");
    expect(all(element, "kbd").map((kbd) => kbd.textContent)).toEqual(["F"]);
  });

  it("builds the line again only for another text", () => {
    const element = new TestElement("span");
    const show = createKeyLine(element as unknown as HTMLElement);
    show("F car");
    const [first] = element.children;
    show("F car");
    expect(element.children[0]).toBe(first);
    show("F leave");
    expect(textOf(element)).toBe("F leave");
  });
});
