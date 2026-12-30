// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import * as input from "../../src/game/input";
import {
  GAME_KEY_CODES,
  NO_TOUCH,
  isGameKey,
  isHelpToggle,
  isMoveKey,
  looksBack,
  routeKey,
  type TouchInput,
} from "../../src/game/input";
import { HELP_KEY } from "../../src/input/keys";

type Keys = ReadonlySet<string>;
/** REQ-104: a player who holds these keys and touches this. */
const by = (pressed: Keys, touched: TouchInput = NO_TOUCH) => ({ actions: { pressed, touched } });
const moveInput = (keys: Keys, touch?: TouchInput) => input.moveInput(by(keys, touch));
const repairPressed = (keys: Keys, touch?: TouchInput) => input.repairPressed(by(keys, touch));
const jumpHeld = (keys: Keys, touch?: TouchInput) => input.jumpHeld(by(keys, touch));
const flyRise = (keys: Keys, touch?: TouchInput) => input.flyRise(by(keys, touch));
const carInput = (keys: Keys, speed: number, touch?: TouchInput) =>
  input.carInput(by(keys, touch), speed);

it("REQ-104 reads the keys of the player it is asked for, and of nobody else", () => {
  const [red, blue] = [by(new Set(["KeyW", "KeyQ"])), by(new Set(["ArrowLeft"]))];
  expect([input.moveInput(red).forward, input.moveInput(blue).forward]).toEqual([1, 0]);
  expect([input.carInput(red, 0).steer, input.carInput(blue, 0).steer]).toEqual([0, 1]);
  expect([looksBack(red), looksBack(blue)]).toEqual([true, false]);
  // The driving adds the pedal of the boost to what the player touches (REQ-085).
  const gas = { ...NO_TOUCH, held: new Set(["accelerate"]) };
  expect(input.carInput(blue, 0, gas)).toMatchObject({ throttle: 1, steer: 1 });
});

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
    expect(isGameKey("KeyK")).toBe(false);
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

it("makes the car keys game keys", () => {
  for (const code of ["KeyF", "Enter", "NumpadEnter", "Space"]) {
    expect(isGameKey(code)).toBe(true);
  }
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
    expect(routeKey(true, "KeyK", true)).toEqual({ navigating: true, toPage: false });
    expect(routeKey(false, "KeyK", true)).toEqual({ navigating: false, toPage: false });
  });
});

describe("touch input (REQ-015)", () => {
  const touch = (x: number, y: number, ...held: string[]): TouchInput => ({
    stick: { x, y },
    held: new Set(held),
  });

  it("has no stick and no held button by default", () => {
    expect(NO_TOUCH.stick).toEqual({ x: 0, y: 0 });
    expect(NO_TOUCH.held.size).toBe(0);
    expect(moveInput(new Set(), NO_TOUCH)).toEqual({ forward: 0, strafe: 0, run: false });
  });
  it("walks forward with the stick up and strafes right with the stick right, analog", () => {
    expect(moveInput(new Set(), touch(0.25, -0.5))).toEqual({
      forward: 0.5,
      strafe: 0.25,
      run: false,
    });
    expect(moveInput(new Set(), touch(-0.5, 0.75))).toEqual({
      forward: -0.75,
      strafe: -0.5,
      run: false,
    });
  });
  it("adds the stick to the keys and runs with the run state or Shift", () => {
    expect(moveInput(new Set(["KeyW"]), touch(0.5, -1, "run"))).toEqual({
      forward: 2,
      strafe: 0.5,
      run: true,
    });
    expect(moveInput(new Set(["ShiftLeft"]), touch(0, 0)).run).toBe(true);
  });
  it("steers the car with the stick: right is negative steer, analog", () => {
    expect(carInput(new Set(), 0, touch(0.5, -1))).toEqual({
      throttle: 0,
      steer: -0.5,
      brake: false,
      handbrake: false,
    });
    expect(carInput(new Set(), 0, touch(-1, 0)).steer).toBe(1);
  });
  it("clamps the steer of keys plus stick to -1 to 1", () => {
    expect(carInput(new Set(["KeyA"]), 0, touch(-1, 0)).steer).toBe(1);
    expect(carInput(new Set(["KeyD"]), 0, touch(1, 0)).steer).toBe(-1);
  });
  it("drives with the gas pedal and brakes, then reverses, with the brake pedal", () => {
    expect(carInput(new Set(), 5, touch(0, 0, "accelerate"))).toMatchObject({
      throttle: 1,
      brake: false,
    });
    expect(carInput(new Set(), 5, touch(0, 0, "brake"))).toMatchObject({
      throttle: 0,
      brake: true,
    });
    expect(carInput(new Set(), 0, touch(0, 0, "brake"))).toMatchObject({
      throttle: -1,
      brake: false,
    });
  });
  it("cancels gas and brake held together, and clamps keys plus pedal", () => {
    expect(carInput(new Set(), 5, touch(0, 0, "accelerate", "brake")).throttle).toBe(0);
    expect(carInput(new Set(["KeyW"]), 5, touch(0, 0, "accelerate")).throttle).toBe(1);
  });
  it("pulls the handbrake with the handbrake button", () => {
    expect(carInput(new Set(), 4, touch(0, 0, "handbrake")).handbrake).toBe(true);
    expect(carInput(new Set(), 4, touch(0, 0)).handbrake).toBe(false);
  });
  it("rises and sinks in fly with the up and down buttons", () => {
    const none = new Set<string>();
    expect(flyRise(none)).toBe(0);
    expect(flyRise(none, touch(0, 0, "ascend"))).toBe(1);
    expect(flyRise(none, touch(0, 0, "descend"))).toBe(-1);
    expect(flyRise(none, touch(0, 0, "ascend", "descend"))).toBe(0);
  });
  it("rises with Space and sinks with C in fly (REQ-057)", () => {
    expect(flyRise(new Set(["Space"]))).toBe(1);
    expect(flyRise(new Set(["KeyC"]))).toBe(-1);
    expect(flyRise(new Set(["Space", "KeyC"]))).toBe(0);
    expect(flyRise(new Set(["Space"]), touch(0, 0, "ascend"))).toBe(1);
  });
});

describe("repairPressed (REQ-030)", () => {
  const touch = (...held: string[]): TouchInput => ({ stick: { x: 0, y: 0 }, held: new Set(held) });

  it("is held with the R key or the touch repair button", () => {
    expect(repairPressed(new Set(), NO_TOUCH)).toBe(false);
    expect(repairPressed(new Set(["KeyR"]), NO_TOUCH)).toBe(true);
    expect(repairPressed(new Set(), touch("repair"))).toBe(true);
    expect(repairPressed(new Set(["KeyW"]), touch("brake"))).toBe(false);
  });

  it("works without touch input", () => {
    expect(repairPressed(new Set(["KeyR"]))).toBe(true);
  });
});

it("routes P and recognizes movement keys even if they cancel each other", () => {
  expect(isGameKey("KeyP")).toBe(true);
  for (const key of [
    "KeyA",
    "KeyW",
    "KeyS",
    "KeyD",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
  ])
    expect(isMoveKey(key)).toBe(true);
  expect(isMoveKey("ShiftLeft")).toBe(false);
  expect(isMoveKey("KeyP")).toBe(false);
});

describe("the help key", () => {
  const press = (over: Partial<Parameters<typeof isHelpToggle>[0]> = {}) => ({
    code: HELP_KEY,
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...over,
  });

  it("is H and a game key, so the page does not react to it", () => {
    expect(HELP_KEY).toBe("KeyH");
    expect(isGameKey(HELP_KEY)).toBe(true);
    expect(isMoveKey(HELP_KEY)).toBe(false);
    expect(GAME_KEY_CODES).toContain(HELP_KEY);
  });

  it("toggles on a plain press only", () => {
    expect(isHelpToggle(press())).toBe(true);
    expect(isHelpToggle(press({ code: "KeyG" }))).toBe(false);
    expect(isHelpToggle(press({ repeat: true }))).toBe(false);
    expect(isHelpToggle(press({ ctrlKey: true }))).toBe(false);
    expect(isHelpToggle(press({ metaKey: true }))).toBe(false);
    expect(isHelpToggle(press({ altKey: true }))).toBe(false);
  });

  it("is no key of a menu", () => {
    for (const code of ["KeyU", "KeyM", "KeyG"]) expect(isGameKey(code), code).toBe(false);
    // The balloons of the airplane, the shots of the tank and the horn (REQ-096, REQ-097, REQ-086).
    for (const code of ["KeyT", "KeyX", "KeyB"]) expect(isGameKey(code), code).toBe(true);
  });

  it("lists each game key once", () => {
    expect(new Set(GAME_KEY_CODES).size).toBe(GAME_KEY_CODES.length);
  });
});

describe("pogo keys (REQ-047)", () => {
  it("routes J as a game key that is not a move key", () => {
    expect(isGameKey("KeyJ")).toBe(true);
    expect(isMoveKey("KeyJ")).toBe(false);
  });

  it("holds the jump with Space or the touch Jump button", () => {
    const held = (button: string): TouchInput => ({
      stick: { x: 0, y: 0 },
      held: new Set([button]),
    });
    expect(jumpHeld(new Set(), NO_TOUCH)).toBe(false);
    expect(jumpHeld(new Set(["Space"]), NO_TOUCH)).toBe(true);
    expect(jumpHeld(new Set(), held("jump"))).toBe(true);
    expect(jumpHeld(new Set(["KeyW"]), held("run"))).toBe(false);
    expect(jumpHeld(new Set(["Space"]))).toBe(true);
  });
});
