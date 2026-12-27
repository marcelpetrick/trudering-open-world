// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-006, REQ-015: a key and its touch button do the same, once per press, where the table allows it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOUCH_GROUPS, type BuiltId } from "../../../src/game/actionTable";
import { createActions } from "../../../src/game/actions";
import type { Seat } from "../../../src/game/play";

/** These rows wait for their feature; the live part treats them as all others. */
const [BOOST, HONK, FIRE, DROP] = ["boost", "honk", "fire", "drop"] as unknown as [
  BuiltId,
  BuiltId,
  BuiltId,
  BuiltId,
];

let seat: Seat = "walk";
let caught = false;
let actions: ReturnType<typeof createActions>;
beforeEach(() => {
  seat = "hatchback";
  caught = false;
  actions = createActions({ seat: () => seat, held: () => caught });
});
const work = () => ({ press: vi.fn(), release: vi.fn() });
const calls = ({ press, release }: ReturnType<typeof work>) => [
  press.mock.calls.length,
  release.mock.calls.length,
];

describe("an action that happens once", () => {
  it("happens at the press, not at a repeat, and says which button it was", () => {
    const paint = work();
    actions.give("paint", paint);
    actions.down("KeyC", false);
    actions.down("KeyC", true);
    actions.up("KeyC");
    expect(paint.press.mock.calls).toEqual([[undefined]]);
    actions.touch("paint", true);
    actions.touch("paint", false);
    expect(paint.press.mock.calls).toEqual([[undefined], ["paint"]]);
    expect(paint.release).not.toHaveBeenCalled();
    // Such a key is not one that is held.
    expect([...actions.pressed]).toEqual([]);
    expect(actions.held("paint")).toBe(false);
  });

  it("does nothing in another seat, without its work, or while it is not allowed", () => {
    const fire = work();
    let ready = false;
    const takeAway = actions.give(FIRE, { ...fire, allowed: () => ready });
    actions.down("KeyT", false);
    seat = "tank";
    actions.down("KeyT", false);
    expect(fire.press).not.toHaveBeenCalled();
    ready = true;
    actions.down("KeyT", false);
    expect(fire.press).toHaveBeenCalledOnce();
    caught = true;
    actions.down("KeyT", false);
    actions.touch("fire", true);
    expect(fire.press).toHaveBeenCalledOnce();
    caught = false;
    takeAway();
    actions.down("KeyT", false);
    expect(fire.press).toHaveBeenCalledOnce();
  });

  it("the police stop only what needs free hands: the others answer for themselves", () => {
    const enter = work();
    actions.give("enter", enter);
    caught = true;
    actions.down("KeyF", false);
    expect(enter.press).toHaveBeenCalledOnce();
  });
});

describe("an action that is held", () => {
  let honk: ReturnType<typeof work>;
  beforeEach(() => {
    honk = work();
  });

  it("begins at the press and ends at the release; repeats change nothing", () => {
    actions.give(HONK, honk);
    actions.down("KeyB", false);
    actions.down("KeyB", true);
    expect([calls(honk), actions.held("honk")]).toEqual([[1, 0], true]);
    actions.up("KeyB");
    actions.up("KeyB");
    expect([calls(honk), actions.held("honk")]).toEqual([[1, 1], false]);
  });

  it("is one press for a key and a finger together, or for both Shift keys", () => {
    const boost = work();
    actions.give(BOOST, boost);
    actions.down("ShiftLeft", false);
    actions.down("ShiftRight", false);
    actions.touch("boost", true);
    actions.up("ShiftLeft");
    actions.up("ShiftRight");
    expect([calls(boost), actions.held("boost")]).toEqual([[1, 0], true]);
    actions.touch("boost", false);
    expect([calls(boost), actions.held("boost")]).toEqual([[1, 1], false]);
  });

  it.each([
    ["the seat changes", () => void (seat = "fly")],
    ["the police hold the player", () => void (caught = true)],
  ])("ends once when %s, and a key that stays down does not begin it again", (_what, change) => {
    actions.give(HONK, honk);
    actions.down("KeyB", false);
    actions.step();
    expect(calls(honk)).toEqual([1, 0]);
    change();
    // Nobody hears it from that moment, also before the next step.
    expect(actions.held("honk")).toBe(false);
    actions.step();
    actions.step();
    seat = "hatchback";
    caught = false;
    actions.down("KeyB", true);
    actions.step();
    actions.up("KeyB");
    expect([calls(honk), actions.held("honk")]).toEqual([[1, 1], false]);
    actions.down("KeyB", false);
    expect(calls(honk)).toEqual([2, 1]);
  });

  it("ends when it is no longer allowed", () => {
    let full = true;
    actions.give(HONK, { ...honk, allowed: () => full });
    actions.down("KeyB", false);
    full = false;
    actions.step();
    expect(calls(honk)).toEqual([1, 1]);
  });

  it("ends when everything is let go, such as for a dialog", () => {
    actions.give(HONK, honk);
    actions.down("KeyB", false);
    actions.down("KeyW", false);
    actions.clear();
    actions.up("KeyB");
    expect([calls(honk), [...actions.pressed]]).toEqual([[1, 1], []]);
  });

  it("ends when its work is taken away or replaced, and then a late part can bring a new one", () => {
    const takeAway = actions.give(HONK, honk);
    actions.down("KeyB", false);
    const next = work();
    actions.give(HONK, next);
    expect(calls(honk)).toEqual([1, 1]);
    // The old part goes: that is no longer its action.
    takeAway();
    actions.down("KeyB", false);
    expect([calls(honk), calls(next)]).toEqual([
      [1, 1],
      [1, 0],
    ]);
  });

  it("needs neither a press nor a release", () => {
    actions.give(HONK, {});
    actions.down("KeyB", false);
    expect(actions.held("honk")).toBe(true);
    actions.up("KeyB");
    expect(actions.held("honk")).toBe(false);
  });
});

describe("what the game reads (src/game/input.ts)", () => {
  it("is the keys that are down, also again after a dialog, and the buttons under a finger", () => {
    actions.down("KeyW", false);
    actions.down("Space", false);
    expect([...actions.pressed]).toEqual(["KeyW", "Space"]);
    actions.clear();
    actions.down("KeyW", true);
    expect([...actions.pressed]).toEqual(["KeyW"]);
    actions.up("KeyW");
    expect([...actions.pressed]).toEqual([]);
    actions.touch("accelerate", true);
    actions.touch("run", true);
    expect([...actions.touched.held]).toEqual(["accelerate", "run"]);
    actions.touch("accelerate", false);
    expect([...actions.touched.held]).toEqual(["run"]);
  });

  it("has Shift also when a feature uses it here: the player may get out and run on", () => {
    actions.give(BOOST, work());
    actions.down("ShiftLeft", false);
    expect([...actions.pressed]).toEqual(["ShiftLeft"]);
  });

  it("has a key that means nothing here: it may mean something in the next seat", () => {
    seat = "walk";
    actions.down("Space", false);
    expect([...actions.pressed]).toEqual(["Space"]);
  });
});

describe("the touch buttons", () => {
  const group = (name: keyof typeof TOUCH_GROUPS) =>
    actions.shown(name).map(({ button, text }) => [button, text.name]);

  it("show what works by itself, and the others with their work", () => {
    expect(group("car")).toEqual([
      ["repair", "touch.repair.name"],
      ["handbrake", "touch.handbrake.name"],
      ["brake", "touch.brake.name"],
      ["accelerate", "touch.accelerate.name"],
    ]);
    const takeAway = actions.give(BOOST, work());
    expect(group("car").map(([button]) => button)).toEqual([
      ...["repair", "handbrake", "boost", "brake", "accelerate"],
    ]);
    caught = true;
    expect(group("car").map(([button]) => button)).not.toContain("boost");
    caught = false;
    takeAway();
    expect(group("car").map(([button]) => button)).not.toContain("boost");
  });

  it("share a place: the first one of the table that can do something has it", () => {
    seat = "tank";
    let shop = false;
    actions.give("paint", { button: () => shop });
    const takeAway = actions.give(FIRE, work());
    const context = () => group("car").filter(([button]) => /paint|fire/.test(button as string));
    expect(context()).toEqual([["fire", "fire"]]);
    shop = true;
    expect(context()).toEqual([["paint", "touch.paint.name"]]);
    takeAway();
    shop = false;
    expect(context()).toEqual([]);
  });

  it("ask the work for each button of an action, and for its text", () => {
    seat = "walk";
    const button = vi.fn((name: string) => name === "errand");
    const text = { name: "touch.stop.name", label: "touch.stop.label" };
    actions.give("use", { button, text: (name) => (name === "errand" ? text : undefined) });
    expect(actions.shown("walk")).toEqual([]);
    expect(actions.shown("top")).toEqual([{ button: "errand", text }]);
    expect(button.mock.calls).toEqual([["door"], ["feed"], ["errand"]]);
    actions.give("use", { text: () => undefined });
    expect(group("top")).toEqual([["errand", "touch.accept.name"]]);
  });

  it("do not depend on the seat of the moment for a key alone: a drop is only in the airplane", () => {
    actions.give(DROP, work());
    expect(group("fly")).toEqual([]);
    seat = "fly";
    expect(group("fly").map(([button]) => button)).toEqual(["descend", "ascend", "drop"]);
  });
});
