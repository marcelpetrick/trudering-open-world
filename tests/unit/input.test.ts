// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { carInput, isGameKey, isUseKey, moveInput, routeKey } from "../../src/game/input";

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
    for (const code of ["KeyW", "ArrowLeft", "ShiftLeft", "KeyV", "KeyR"]) {
      expect(isGameKey(code)).toBe(true);
    }
  });
  it("ignores other keys", () => {
    expect(isGameKey("KeyQ")).toBe(false);
    expect(isGameKey("F5")).toBe(false);
  });
});

describe("carInput", () => {
  it("is idle without keys", () => {
    expect(carInput(new Set(), 0)).toEqual({
      throttle: 0,
      steer: 0,
      brake: false,
      handbrake: false,
    });
  });
  it("gives throttle with W and steers left with A (positive steer turns towards +x)", () => {
    expect(carInput(new Set(["KeyW", "KeyA"]), 5)).toEqual({
      throttle: 1,
      steer: 1,
      brake: false,
      handbrake: false,
    });
    expect(carInput(new Set(["ArrowUp", "ArrowRight"]), 0).steer).toBe(-1);
  });
  it("brakes with S while rolling forward and reverses once stopped", () => {
    expect(carInput(new Set(["KeyS"]), 3)).toEqual({
      throttle: 0,
      steer: 0,
      brake: true,
      handbrake: false,
    });
    expect(carInput(new Set(["KeyS"]), 0.05)).toEqual({
      throttle: -1,
      steer: 0,
      brake: false,
      handbrake: false,
    });
  });
  it("brakes with W while rolling backward", () => {
    expect(carInput(new Set(["KeyW"]), -2)).toMatchObject({ throttle: 0, brake: true });
    expect(carInput(new Set(["KeyW"]), -0.05)).toMatchObject({ throttle: 1, brake: false });
  });
  it("pulls the handbrake with Space", () => {
    expect(carInput(new Set(["Space"]), 4).handbrake).toBe(true);
  });
});

describe("isUseKey", () => {
  it("accepts F and both Enter keys only", () => {
    expect(["KeyF", "Enter", "NumpadEnter"].map(isUseKey)).toEqual([true, true, true]);
    expect(isUseKey("KeyE")).toBe(false);
  });
  it("makes the car keys game keys", () => {
    for (const code of ["KeyF", "Enter", "NumpadEnter", "Space"]) {
      expect(isGameKey(code)).toBe(true);
    }
  });
});

describe("routeKey", () => {
  it("starts keyboard navigation with Tab", () => {
    expect(routeKey(false, "Tab", false)).toEqual({ navigating: true, toPage: false });
    expect(routeKey(true, "Tab", true)).toEqual({ navigating: true, toPage: false });
  });
  it("lets Enter and Space press a focused button or link while navigating", () => {
    for (const code of ["Enter", "NumpadEnter", "Space"]) {
      expect(routeKey(true, code, true)).toEqual({ navigating: true, toPage: true });
    }
  });
  it("keeps Enter and Space for the game when not navigating or not on a control", () => {
    expect(routeKey(false, "Enter", true)).toEqual({ navigating: false, toPage: false });
    expect(routeKey(false, "Space", true)).toEqual({ navigating: false, toPage: false });
    expect(routeKey(true, "Space", false)).toEqual({ navigating: false, toPage: false });
  });
  it("ends navigation with any other game key and keeps it for other keys", () => {
    expect(routeKey(true, "KeyF", true)).toEqual({ navigating: false, toPage: false });
    expect(routeKey(true, "ShiftLeft", false)).toEqual({ navigating: false, toPage: false });
    expect(routeKey(true, "KeyQ", true)).toEqual({ navigating: true, toPage: false });
    expect(routeKey(false, "KeyQ", true)).toEqual({ navigating: false, toPage: false });
  });
});
