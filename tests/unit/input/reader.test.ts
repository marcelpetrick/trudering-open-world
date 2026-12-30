// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-106: a key that the player chose works in the game, and the old one does not any more.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createActions } from "../../../src/game/actions";
import {
  NO_TOUCH,
  carInput,
  flyRise,
  isGameKey,
  isMoveKey,
  jumpHeld,
  looksBack,
  moveInput,
  repairPressed,
  routeKey,
} from "../../../src/game/input";
import type { Seat } from "../../../src/game/play";
import { openKeys, saveKeys } from "../../../src/input/keyStore";
import { isPaintToggle, overlayStep } from "../../../src/ui/overlayKeys";
import { keyPage } from "./keyPage";

beforeEach(() => openKeys(keyPage()));
afterEach(() => openKeys(keyPage()));

/** A player who holds these keys down. */
const down = (...codes: string[]) => ({
  actions: { pressed: new Set(codes), touched: NO_TOUCH },
});

describe("the pressed keys (REQ-106)", () => {
  it("walk and drive with the new ways", () => {
    saveKeys({ alone: { forward: ["KeyI"], left: ["Numpad4"], run: ["Digit1"] } });
    expect(moveInput(down("KeyI", "Numpad4", "Digit1"))).toEqual({
      ...{ forward: 1, strafe: -1, run: true },
    });
    expect(moveInput(down("KeyW", "ArrowUp", "KeyA", "ShiftLeft"))).toEqual({
      ...{ forward: 0, strafe: 0, run: false },
    });
    expect(carInput(down("KeyI", "Numpad4"), 5)).toMatchObject({ throttle: 1, steer: 1 });
    expect(carInput(down("KeyW", "KeyA"), 5)).toMatchObject({ throttle: 0, steer: 0 });
    // The others stay.
    expect(moveInput(down("KeyS", "KeyD"))).toMatchObject({ forward: -1, strafe: 1 });
    expect([isMoveKey("KeyI"), isMoveKey("KeyW"), isMoveKey("KeyS")]).toEqual([true, false, true]);
  });

  it("may be the names of what they do, for a player of the race (REQ-104)", () => {
    expect(moveInput(down("forward", "right", "run"))).toEqual({
      ...{ forward: 1, strafe: 1, run: true },
    });
    expect(carInput(down("back", "left", "handbrake"), 0)).toMatchObject({
      ...{ steer: 1, handbrake: true },
    });
  });

  it("do everything else that is held", () => {
    saveKeys({
      alone: {
        ...{ handbrake: ["KeyK"], jump: ["Digit2"], climb: ["Digit3"], sink: ["Digit4"] },
        ...{ repair: ["Digit5"], lookBack: ["Digit6"] },
      },
    });
    expect([carInput(down("KeyK"), 0).handbrake, carInput(down("Space"), 0).handbrake]).toEqual([
      ...[true, false],
    ]);
    expect([jumpHeld(down("Digit2")), jumpHeld(down("Space"))]).toEqual([true, false]);
    expect([flyRise(down("Digit3")), flyRise(down("Digit4"))]).toEqual([1, -1]);
    expect(flyRise(down("Space", "KeyC"))).toBe(0);
    expect([repairPressed(down("Digit5")), repairPressed(down("KeyR"))]).toEqual([true, false]);
    expect([looksBack(down("Digit6")), looksBack(down("KeyQ"))]).toEqual([true, false]);
  });

  it("belong to the game, so the page does not scroll on a new key", () => {
    expect([isGameKey("Slash"), isGameKey("KeyB")]).toEqual([false, true]);
    saveKeys({ alone: { honk: ["Slash"] }, red: { boost: ["Digit9"] } });
    expect([isGameKey("Slash"), isGameKey("KeyB"), isGameKey("KeyH")]).toEqual([true, false, true]);
    // The keys of the race do nothing here, and the menus read theirs.
    expect([isGameKey("Digit9"), isGameKey("KeyO")]).toEqual([false, false]);
    expect(routeKey(true, "Slash", false)).toEqual({ navigating: false, toPage: false });
  });
});

describe("the actions (REQ-106)", () => {
  function setup(first: Seat) {
    let seat = first;
    const actions = createActions({ seat: () => seat, held: () => false });
    return { actions, sit: (next: Seat) => (seat = next) };
  }

  it("begin at the new key in their seat", () => {
    const { actions, sit } = setup("tank");
    const [honk, release, fire, picnic] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    actions.give("honk", { press: honk, release });
    actions.give("fire", { press: fire });
    actions.give("picnic", { press: picnic });
    saveKeys({ alone: { honk: ["KeyK"], fire: ["Digit1"], picnic: ["Digit1"] } });
    actions.down("KeyB", false, 0);
    expect(honk).not.toHaveBeenCalled();
    actions.down("KeyK", false, 0);
    expect(honk).toHaveBeenCalledOnce();
    actions.up("KeyK", 5);
    expect(release).toHaveBeenCalledOnce();
    // Two actions that never meet share a key.
    actions.down("Digit1", false, 10);
    expect([fire.mock.calls.length, picnic.mock.calls.length]).toEqual([1, 0]);
    sit("walk");
    actions.down("Digit1", false, 20);
    expect([fire.mock.calls.length, picnic.mock.calls.length]).toEqual([1, 1]);
  });

  it("begin with a short tap of the new key", () => {
    const { actions } = setup("walk");
    const call = vi.fn();
    actions.give("call", { press: call, tap: () => true });
    saveKeys({ alone: { call: ["KeyK"] } });
    for (const code of ["KeyS", "KeyK"]) {
      actions.down(code, false, 0);
      actions.up(code, 50);
      expect(call).toHaveBeenCalledTimes(code === "KeyK" ? 1 : 0);
    }
  });
});

it("the paint shop closes with the new key (REQ-106)", () => {
  const press = (code: string, ctrlKey = false) => ({
    ...{ code, ctrlKey, repeat: false, metaKey: false, altKey: false },
  });
  saveKeys({ alone: { paint: ["KeyK"] } });
  expect(overlayStep("paint", press("KeyK"))).toBe("close");
  expect(overlayStep("paint", press("KeyC"))).toBe("dialog");
  expect([isPaintToggle(press("KeyK", true)), isPaintToggle(press("KeyK"))]).toEqual([false, true]);
});
