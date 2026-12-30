// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-106: what stands on a key, on a German and on a US keyboard.
import { describe, expect, it } from "vitest";
import { baseNames, keyName, namesOf } from "../../../src/input/keyNames";

const WORDS = {
  ...{ Space: "Leertaste", Enter: "Enter", Shift: "Shift" },
  ...{ ShiftLeft: "Shift links", ShiftRight: "Shift rechts" },
};
const german = (code: string) => keyName(code, WORDS, baseNames("de-DE"));
const us = (code: string) => keyName(code, WORDS, baseNames("en-US"));

describe("the name of a key (REQ-106)", () => {
  it("is what stands on it, on a German and on a US keyboard", () => {
    const codes = ["KeyW", "KeyY", "KeyZ", "Minus", "Slash", "Semicolon", "Quote", "Backslash"];
    expect(codes.map(german).join(" ")).toBe("W Z Y ß - Ö Ä #");
    expect(codes.map(us).join(" ")).toBe("W Y Z - / ; ' \\");
    const rest = ["Equal", "BracketLeft", "BracketRight", "Backquote", "IntlBackslash"];
    expect(rest.map(german).join(" ")).toBe("´ Ü + ^ <");
    expect(rest.map(us).join(" ")).toBe("= [ ] ` \\");
    expect(["Comma", "Period", "Digit7"].map(german)).toEqual([",", ".", "7"]);
    // "den" is no German.
    expect(keyName("KeyY", WORDS, baseNames("den"))).toBe("Y");
  });

  it("is a word or an arrow for the keys without a sign", () => {
    expect(["Space", "ShiftRight", "ArrowUp", "ArrowLeft"].map(us)).toEqual([
      ...["Leertaste", "Shift rechts", "↑", "←"],
    ]);
    expect(["Numpad5", "NumpadAdd", "NumpadEnter", "IntlRo"].map(us)).toEqual([
      ...["Num 5", "Num +", "Num Enter", "IntlRo"],
    ]);
  });

  it("comes from the browser where it knows the keyboard, in capitals where there are some", () => {
    // The dead key of a French keyboard, and an "Ö" of two code points.
    const layout = new Map([
      ["KeyQ", "a"],
      ["Minus", "ß"],
      ["KeyA", "ф"],
      ["Quote", "o\u0308"],
    ]);
    const name = (code: string) => keyName(code, WORDS, layout);
    expect(["KeyQ", "Minus", "KeyA", "Quote"].map(name)).toEqual(["A", "ß", "Ф", "Ö"]);
    expect(keyName("KeyQ", WORDS, new Map([["KeyQ", " "]]))).toBe("Q");
  });
});

describe("the names of an action with several keys (REQ-106)", () => {
  const names = (...codes: string[]) => namesOf(codes, WORDS, baseNames("en"));
  it("say Shift for both of them, and Enter once", () => {
    expect(names("ShiftLeft", "ShiftRight")).toEqual(["Shift"]);
    expect(names("ShiftRight", "KeyK")).toEqual(["Shift rechts", "K"]);
    expect(names("KeyF", "Enter", "NumpadEnter")).toEqual(["F", "Enter"]);
    expect(names("NumpadEnter")).toEqual(["Num Enter"]);
    expect(names()).toEqual([]);
  });
});
