// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { GAME_KEY_CODES } from "../../../src/game/input";
import {
  afoot,
  applyCurve,
  applyDeadZone,
  controlKeeps,
  clampPitch,
  clampStick,
  layoutTouch,
  lookDelta,
  pinchZoom,
  PointerRegistry,
  rotateHint,
  soundToggles,
  stickOrigin,
  stickRuns,
  switchesToKeyboard,
  touchEnabled,
  type Box,
} from "../../../src/touch/core";

describe("touch display", () => {
  it.each([
    ["Auto", undefined, false, false],
    ["Auto", undefined, true, true],
    ["Auto", "touch", false, true],
    ["Auto", "touch", true, true],
    ["Auto", "keyboard", false, false],
    ["Auto", "keyboard", true, false],
    ["Keyboard", "touch", true, false],
    ["Touch", "keyboard", false, true],
  ] as const)(
    "uses %s with last input %s and coarse pointer %s",
    (display, input, coarse, expected) => {
      expect(touchEnabled(display, input, coarse)).toBe(expected);
    },
  );
});

describe("keyboard input switching", () => {
  const keyboard = { altKey: false, ctrlKey: false, metaKey: false };

  it.each([
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "ArrowUp",
    "ArrowLeft",
    "ArrowDown",
    "ArrowRight",
    "KeyV",
    "KeyF",
    "KeyB",
    "Enter",
    "Space",
  ])("recognises gameplay key %s outside the interface", (code) => {
    expect(switchesToKeyboard({ ...keyboard, code }, false)).toBe(true);
    expect(switchesToKeyboard({ ...keyboard, code }, true)).toBe(false);
  });

  it.each(["Tab", "ShiftLeft", "ShiftRight", "Escape", "KeyU"])("preserves %s", (code) => {
    expect(switchesToKeyboard({ ...keyboard, code }, false)).toBe(false);
    expect(switchesToKeyboard({ ...keyboard, code }, true)).toBe(false);
  });

  it.each(["altKey", "ctrlKey", "metaKey"] as const)("preserves shortcuts with %s", (key) => {
    expect(switchesToKeyboard({ ...keyboard, code: "KeyW", [key]: true }, false)).toBe(false);
  });
});

describe("keys of a focused touch control", () => {
  it.each([
    ["button", ["Space", "Enter", "NumpadEnter"]],
    ["checkbox", ["Space"]],
    ["range", ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]],
  ] as const)("a %s keeps only %j of the game keys", (control, kept) => {
    expect(new Set(GAME_KEY_CODES.filter((code) => controlKeeps(control, code)))).toEqual(
      new Set(kept),
    );
  });
});

describe("touch stick", () => {
  it("keeps zero still and clamps vectors to the 56 px radius", () => {
    expect(clampStick({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(clampStick({ x: 28, y: -14 })).toEqual({ x: 0.5, y: -0.25 });
    expect(clampStick({ x: 56, y: 0 })).toEqual({ x: 1, y: 0 });
    expect(clampStick({ x: 168, y: -224 })).toEqual({ x: 0.6, y: -0.8 });
  });

  it("removes the radial dead zone and rescales the rest without changing direction", () => {
    expect(applyDeadZone({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(applyDeadZone({ x: 0, y: 0.11 })).toEqual({ x: 0, y: 0 });
    expect(applyDeadZone({ x: -0.12, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(applyDeadZone({ x: -0.56, y: 0 })).toEqual({ x: -(0.56 - 0.12) / 0.88, y: 0 });
    expect(applyDeadZone({ x: 0.6, y: -0.8 })).toEqual({ x: 0.6, y: -0.8 });
  });

  it("curves walk radially and preserves linear car and fly input", () => {
    const vector = { x: 0.3, y: -0.4 };
    const scale = 0.5 ** 0.5;
    expect(applyCurve({ x: 0, y: 0 }, "walk")).toEqual({ x: 0, y: 0 });
    expect(applyCurve(vector, "walk")).toEqual({ x: 0.3 * scale, y: -0.4 * scale });
    expect(applyCurve(vector, "pogo")).toEqual({ x: 0.3 * scale, y: -0.4 * scale });
    expect(applyCurve(vector, "inside")).toEqual({ x: 0.3 * scale, y: -0.4 * scale });
    expect(applyCurve(vector, "car")).toEqual(vector);
    expect(applyCurve(vector, "fly")).toEqual(vector);
  });
});

describe("the touch modes on foot (REQ-047, REQ-065)", () => {
  it("runs with a far push when walking, on the pogo stick, under the parachute and in a house", () => {
    expect((["walk", "pogo", "chute", "inside", "car", "fly"] as const).filter(afoot)).toEqual([
      ...["walk", "pogo", "chute", "inside"],
    ]);
  });
});

describe("touch look", () => {
  it("scales CSS-pixel deltas in radians and clamps sensitivity", () => {
    expect(lookDelta({ x: 0, y: 0 }, 1)).toEqual({ yaw: 0, pitch: 0 });
    expect(lookDelta({ x: 100, y: -50 }, 1)).toEqual({ yaw: -0.5, pitch: -0.25 });
    expect(lookDelta({ x: 100, y: -50 }, 0.25)).toEqual({ yaw: -0.25, pitch: -0.125 });
    expect(lookDelta({ x: 100, y: -50 }, 0.5)).toEqual({ yaw: -0.25, pitch: -0.125 });
    expect(lookDelta({ x: -100, y: 50 }, 2)).toEqual({ yaw: 1, pitch: 0.5 });
    expect(lookDelta({ x: -100, y: 50 }, 3)).toEqual({ yaw: 1, pitch: 0.5 });
  });

  it("clamps the accumulated pitch at both 80 degree limits", () => {
    const limit = (80 * Math.PI) / 180;
    expect(clampPitch(0)).toBe(0);
    expect(clampPitch(1)).toBe(1);
    expect(clampPitch(limit)).toBe(limit);
    expect(clampPitch(-limit)).toBe(-limit);
    expect(clampPitch(2)).toBe(limit);
    expect(clampPitch(-2)).toBe(-limit);
  });
});

describe("pointer registry", () => {
  it("assigns each pointer and control once and releases them independently", () => {
    const registry = new PointerRegistry<"move" | "look" | "run", number>();
    expect(registry.claim(11, "move", 101)).toBe(true);
    expect(registry.claim(11, "look", 104)).toBe(false);
    expect(registry.claim(12, "move", 102)).toBe(false);
    expect(registry.claim(12, "look", 102)).toBe(true);
    expect(registry.claim(13, "run", 103)).toBe(true);
    expect(registry.get(11)).toEqual({ control: "move", value: 101 });
    expect(registry.get(99)).toBeUndefined();
    expect(registry.ids()).toEqual([11, 12, 13]);
    expect(registry.release(12)).toEqual({ control: "look", value: 102 });
    expect(registry.release(12)).toBeUndefined();
    expect(registry.claim(14, "look", 104)).toBe(true);
    expect(registry.release(11)).toEqual({ control: "move", value: 101 });
    expect(registry.release(13)).toEqual({ control: "run", value: 103 });
    expect(registry.release(14)).toEqual({ control: "look", value: 104 });
    expect(registry.ids()).toEqual([]);
  });
});

describe("run by stick (REQ-015)", () => {
  it("runs only past 90 % of the stick radius", () => {
    expect(stickRuns({ x: 0, y: 0 })).toBe(false);
    expect(stickRuns({ x: 0, y: -0.9 })).toBe(false);
    expect(stickRuns({ x: 0.54, y: -0.72 })).toBe(false);
    expect(stickRuns({ x: 0, y: -0.91 })).toBe(true);
    expect(stickRuns({ x: -0.6, y: 0.8 })).toBe(true);
  });
});

describe("pinch zoom", () => {
  it("zooms in when the fingers spread and out when they close, in wheel units", () => {
    expect(pinchZoom(100, 100)).toBe(0);
    expect(pinchZoom(100, 200)).toBeCloseTo(-1000 * Math.log(2), 10);
    expect(pinchZoom(200, 100)).toBeCloseTo(1000 * Math.log(2), 10);
  });
  it("ignores a zero distance", () => {
    expect(pinchZoom(0, 100)).toBe(0);
    expect(pinchZoom(100, 0)).toBe(0);
  });
});

describe("floating stick origin", () => {
  const zone: Box = { left: 70, top: 300, right: 120, bottom: 700 };
  it("keeps a thumb inside the zone where it lands", () => {
    expect(stickOrigin({ x: 100, y: 500 }, zone)).toEqual({ x: 100, y: 500 });
    expect(stickOrigin({ x: 70, y: 300 }, zone)).toEqual({ x: 70, y: 300 });
  });
  it("moves a thumb outside the zone to the nearest point of the zone", () => {
    expect(stickOrigin({ x: 10, y: 100 }, zone)).toEqual({ x: 70, y: 300 });
    expect(stickOrigin({ x: 300, y: 800 }, zone)).toEqual({ x: 120, y: 700 });
  });
});

describe("touch layout", () => {
  const safe = { top: 12, right: 12, bottom: 12, left: 12 };
  const portrait = { width: 390, height: 844 };
  const landscape = { width: 844, height: 390 };
  const header: Box = { left: 12, top: 12, right: 360, bottom: 130 };
  const footer: Box = { left: 12, top: 142, right: 300, bottom: 200 };

  it("puts the top buttons below a HUD box that reaches their column", () => {
    const layout = layoutTouch({
      ...portrait,
      safe,
      hud: [header, footer],
      column: 108,
      arc: { left: 238, top: 700, right: 378, bottom: 832 },
    });
    expect(layout.portrait).toBe(true);
    expect(layout.columnTop).toBe(212);
  });

  it("keeps the top buttons at the safe top when no HUD box reaches their column", () => {
    const layout = layoutTouch({
      ...landscape,
      safe: { ...safe, top: 20 },
      hud: [header, footer],
      column: 108,
      arc: { left: 700, top: 250, right: 832, bottom: 378 },
    });
    expect(layout.portrait).toBe(false);
    expect(layout.columnTop).toBe(20);
  });

  it("keeps the stick below the HUD, inside the safe area and left of the buttons", () => {
    const layout = layoutTouch({
      ...portrait,
      safe,
      hud: [header, footer],
      column: 108,
      arc: { left: 150, top: 700, right: 378, bottom: 832 },
    });
    expect(layout.stickZone).toEqual({ left: 68, top: 268, right: 82, bottom: 776 });
  });

  it("limits the stick to the left 45 % when the buttons stand further right", () => {
    const layout = layoutTouch({
      ...landscape,
      safe: { top: 0, right: 47, bottom: 21, left: 47 },
      hud: [],
      column: 108,
      arc: { left: 700, top: 250, right: 797, bottom: 369 },
    });
    expect(layout.stickZone).toEqual({ left: 103, top: 56, right: 0.45 * 844 - 56, bottom: 313 });
  });

  it("keeps the stick below a speedometer in its part of the screen (REQ-064)", () => {
    const input = {
      ...portrait,
      safe,
      hud: [header, footer],
      column: 108,
      arc: { left: 150, top: 700, right: 378, bottom: 832 },
    };
    const dial = { left: 12, top: 212, right: 92, bottom: 260 };
    const layout = layoutTouch({ ...input, dial });
    expect(layout.stickZone).toEqual({ left: 68, top: 260 + 12 + 56, right: 82, bottom: 776 });
    // The buttons stand beside it, so they keep their place.
    expect(layout.columnTop).toBe(212);
    // Beside the pedals it is out of reach of the stick.
    const beside = { left: 238, top: 476, right: 378, bottom: 616 };
    expect(layoutTouch({ ...input, dial: beside })).toEqual(layoutTouch(input));
  });

  it("lifts the buttons and the stick over the credit at the foot of the screen (REQ-079)", () => {
    const input = {
      ...portrait,
      safe,
      hud: [header],
      column: 108,
      arc: { left: 150, top: 700, right: 378, bottom: 832 },
    };
    expect(layoutTouch(input).lift).toBe(0);
    const wide = layoutTouch({ ...input, foot: { left: 12, top: 806, right: 378, bottom: 840 } });
    // The buttons then end 12 px above it: 844 - 12 - 38 = 794.
    expect(wide.lift).toBe(38);
    expect(wide.stickZone.bottom).toBe(794 - 56);
    expect(wide.columnTop).toBe(layoutTouch(input).columnTop);
    // A credit that ends left of the buttons is only below the stick.
    const short = layoutTouch({ ...input, foot: { left: 12, top: 806, right: 138, bottom: 840 } });
    expect(short.lift).toBe(0);
    expect(short.stickZone.bottom).toBe(794 - 56);
    const touching = { left: 12, top: 806, right: 139, bottom: 840 };
    expect(layoutTouch({ ...input, foot: touching }).lift).toBe(38);
    // One that stands inside the margin moves nothing.
    const low = { left: 12, top: 844, right: 378, bottom: 844 };
    expect(layoutTouch({ ...input, foot: low })).toEqual(layoutTouch(input));
  });

  it("collapses a zone too small for the stick to its lower left corner", () => {
    const layout = layoutTouch({
      width: 300,
      height: 300,
      safe,
      hud: [{ left: 0, top: 0, right: 300, bottom: 250 }],
      column: 108,
      arc: { left: 60, top: 200, right: 288, bottom: 288 },
    });
    expect(layout.stickZone).toEqual({ left: 68, top: 232, right: 68, bottom: 232 });
  });

  it("ignores empty (hidden) HUD boxes", () => {
    const layout = layoutTouch({
      ...landscape,
      safe,
      hud: [{ left: 0, top: 0, right: 0, bottom: 0 }],
      column: 108,
      arc: { left: 700, top: 250, right: 832, bottom: 378 },
    });
    expect(layout.columnTop).toBe(12);
    expect(layout.stickZone.top).toBe(68);
  });
});

describe("landscape hint", () => {
  it.each([
    [true, true, false, true],
    [true, true, true, false],
    [false, true, false, false],
    [true, false, false, false],
  ] as const)(
    "portrait %s, iPhone %s, dismissed %s shows %s",
    (portrait, iphone, dismissed, shown) => {
      expect(rotateHint(portrait, iphone, dismissed)).toBe(shown);
    },
  );
});

describe("sound checkbox (REQ-015, REQ-019)", () => {
  it.each([
    [true, true, true],
    [false, false, true],
    [true, false, false],
    [false, true, false],
  ] as const)("checked %s while muted %s toggles %s", (checked, muted, toggles) => {
    expect(soundToggles(checked, muted)).toBe(toggles);
  });
});
