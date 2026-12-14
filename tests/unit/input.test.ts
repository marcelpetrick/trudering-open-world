// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { isGameKey, moveInput } from "../../src/game/input";

describe("moveInput", () => {
  it("is idle without keys", () => {
    expect(moveInput(new Set())).toEqual({ forward: 0, strafe: 0, run: false });
  });
  it("maps WASD", () => {
    expect(moveInput(new Set(["KeyW", "KeyD"]))).toEqual({ forward: 1, strafe: 1, run: false });
    expect(moveInput(new Set(["KeyS", "KeyA"]))).toEqual({ forward: -1, strafe: -1, run: false });
  });
  it("maps the arrow keys like WASD", () => {
    expect(moveInput(new Set(["ArrowUp", "ArrowRight"]))).toEqual({
      forward: 1,
      strafe: 1,
      run: false,
    });
    expect(moveInput(new Set(["ArrowDown", "ArrowLeft"]))).toEqual({
      forward: -1,
      strafe: -1,
      run: false,
    });
  });
  it("cancels opposite keys and counts W plus ArrowUp once", () => {
    expect(moveInput(new Set(["KeyW", "KeyS", "ArrowUp"]))).toEqual({
      forward: 0,
      strafe: 0,
      run: false,
    });
    expect(moveInput(new Set(["KeyW", "ArrowUp"]))).toEqual({ forward: 1, strafe: 0, run: false });
  });
  it("runs with either Shift key", () => {
    expect(moveInput(new Set(["ShiftLeft"])).run).toBe(true);
    expect(moveInput(new Set(["ShiftRight"])).run).toBe(true);
  });
});

describe("isGameKey", () => {
  it("accepts movement, run and the fly toggle", () => {
    for (const code of ["KeyW", "ArrowLeft", "ShiftLeft", "KeyV"]) {
      expect(isGameKey(code)).toBe(true);
    }
  });
  it("ignores other keys", () => {
    expect(isGameKey("KeyQ")).toBe(false);
    expect(isGameKey("F5")).toBe(false);
  });
});
