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
/** The time of the key events and of the steps (ms). */
let now = 0;
let actions: ReturnType<typeof createActions>;
beforeEach(() => {
  seat = "hatchback";
  caught = false;
  now = 1000;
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
    actions.down("KeyC", false, now);
    actions.down("KeyC", true, now);
    actions.up("KeyC", now);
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
    actions.down("KeyT", false, now);
    seat = "tank";
    actions.down("KeyT", false, now);
    expect(fire.press).not.toHaveBeenCalled();
    ready = true;
    actions.down("KeyT", false, now);
    expect(fire.press).toHaveBeenCalledOnce();
    caught = true;
    actions.down("KeyT", false, now);
    actions.touch("fire", true);
    expect(fire.press).toHaveBeenCalledOnce();
    caught = false;
    takeAway();
    actions.down("KeyT", false, now);
    expect(fire.press).toHaveBeenCalledOnce();
  });

  it("the police stop only what needs free hands: the others answer for themselves", () => {
    const enter = work();
    actions.give("enter", enter);
    caught = true;
    actions.down("KeyF", false, now);
    expect(enter.press).toHaveBeenCalledOnce();
  });
});

describe("REQ-104 an action by its name, for a player with other keys", () => {
  it("is held until it ends, and works once at the press", () => {
    const enter = work();
    actions.give("enter", enter);
    actions.act("enter", true);
    expect([calls(enter), [...actions.pressed]]).toEqual([[1, 0], ["enter"]]);
    actions.act("enter", false);
    expect([...actions.pressed]).toEqual([]);
    actions.act("enter", true);
    expect(enter.press).toHaveBeenCalledTimes(2);
  });

  it("gets one release for its press", () => {
    const honk = work();
    seat = "hatchback";
    actions.give("honk", honk);
    actions.act("honk", true);
    expect(calls(honk)).toEqual([1, 0]);
    actions.act("honk", false);
    expect(calls(honk)).toEqual([1, 1]);
  });

  it("is only read when it is a way or a key without a row in the table", () => {
    actions.act("forward", true);
    actions.act("handbrake", true);
    expect([...actions.pressed]).toEqual(["forward", "handbrake"]);
    actions.act("forward", false);
    expect([...actions.pressed]).toEqual(["handbrake"]);
  });
});

describe("an action that is held", () => {
  let honk: ReturnType<typeof work>;
  beforeEach(() => {
    honk = work();
  });

  it("begins at the press and ends at the release; repeats change nothing", () => {
    actions.give(HONK, honk);
    actions.down("KeyB", false, now);
    actions.down("KeyB", true, now);
    expect([calls(honk), actions.held("honk")]).toEqual([[1, 0], true]);
    actions.up("KeyB", now);
    actions.up("KeyB", now);
    expect([calls(honk), actions.held("honk")]).toEqual([[1, 1], false]);
  });

  it("is one press for a key and a finger together, or for both Shift keys", () => {
    const boost = work();
    actions.give(BOOST, boost);
    actions.down("ShiftLeft", false, now);
    actions.down("ShiftRight", false, now);
    actions.touch("boost", true);
    actions.up("ShiftLeft", now);
    actions.up("ShiftRight", now);
    expect([calls(boost), actions.held("boost")]).toEqual([[1, 0], true]);
    actions.touch("boost", false);
    expect([calls(boost), actions.held("boost")]).toEqual([[1, 1], false]);
  });

  it.each([
    ["the seat changes", () => void (seat = "fly")],
    ["the police hold the player", () => void (caught = true)],
  ])("ends once when %s, and a key that stays down does not begin it again", (_what, change) => {
    actions.give(HONK, honk);
    actions.down("KeyB", false, now);
    actions.step(now);
    expect(calls(honk)).toEqual([1, 0]);
    change();
    // Nobody hears it from that moment, also before the next step.
    expect(actions.held("honk")).toBe(false);
    actions.step(now);
    actions.step(now);
    seat = "hatchback";
    caught = false;
    actions.down("KeyB", true, now);
    actions.step(now);
    actions.up("KeyB", now);
    expect([calls(honk), actions.held("honk")]).toEqual([[1, 1], false]);
    actions.down("KeyB", false, now);
    expect(calls(honk)).toEqual([2, 1]);
  });

  it("ends when it is no longer allowed", () => {
    let full = true;
    actions.give(HONK, { ...honk, allowed: () => full });
    actions.down("KeyB", false, now);
    full = false;
    actions.step(now);
    expect(calls(honk)).toEqual([1, 1]);
  });

  it("ends when everything is let go, such as for a dialog", () => {
    actions.give(HONK, honk);
    actions.down("KeyB", false, now);
    actions.down("KeyW", false, now);
    actions.clear();
    actions.up("KeyB", now);
    expect([calls(honk), [...actions.pressed]]).toEqual([[1, 1], []]);
  });

  it("ends when its work is taken away or replaced, and then a late part can bring a new one", () => {
    const takeAway = actions.give(HONK, honk);
    actions.down("KeyB", false, now);
    const next = work();
    actions.give(HONK, next);
    expect(calls(honk)).toEqual([1, 1]);
    // The old part goes: that is no longer its action.
    takeAway();
    actions.down("KeyB", false, now);
    expect([calls(honk), calls(next)]).toEqual([
      [1, 1],
      [1, 0],
    ]);
  });

  it("needs neither a press nor a release", () => {
    actions.give(HONK, {});
    actions.down("KeyB", false, now);
    expect(actions.held("honk")).toBe(true);
    actions.up("KeyB", now);
    expect(actions.held("honk")).toBe(false);
  });
});

describe("a short tap of a key that also walks (REQ-071)", () => {
  let call: { press: ReturnType<typeof vi.fn<() => void>> };
  let far = true;
  beforeEach(() => {
    seat = "walk";
    far = true;
    call = { press: vi.fn<() => void>() };
  });
  const give = () => actions.give("call", { ...call, tap: () => far });
  const down = () => {
    actions.down("KeyS", false, now);
  };
  /** S goes down now and up after so many ms, with a step of the game in between. */
  const press = (ms: number) => {
    down();
    actions.step(now + ms);
    const walked = actions.pressed.has("KeyS");
    now += ms;
    actions.up("KeyS", now);
    return walked;
  };

  it("does its action when the key goes up, and the figure does not move", () => {
    give();
    down();
    now += 199;
    actions.step(now);
    expect([[...actions.pressed], call.press.mock.calls.length]).toEqual([[], 0]);
    actions.up("KeyS", now);
    actions.step(now + 500);
    expect([[...actions.pressed], call.press.mock.calls.length]).toEqual([[], 1]);
  });

  it("walks from 200 ms on, and then calls nothing", () => {
    give();
    expect(press(200)).toBe(true);
    expect([[...actions.pressed], call.press.mock.calls.length]).toEqual([[], 0]);
  });

  it("does not begin to walk with a repeat, but with the time", () => {
    give();
    down();
    actions.down("KeyS", true, now + 150);
    expect([...actions.pressed]).toEqual([]);
    actions.step(now + 200);
    actions.down("KeyS", true, now + 250);
    expect([...actions.pressed]).toEqual(["KeyS"]);
    actions.up("KeyS", now + 300);
    expect([[...actions.pressed], call.press.mock.calls.length]).toEqual([[], 0]);
  });

  it("walks at once with a second key; letting go of S early then calls nothing", () => {
    give();
    down();
    actions.down("KeyF", true, now + 40);
    expect([...actions.pressed]).toEqual([]);
    actions.down("KeyA", false, now + 50);
    expect([...actions.pressed]).toEqual(["KeyS", "KeyA"]);
    actions.up("KeyS", now + 100);
    expect([[...actions.pressed], call.press.mock.calls.length]).toEqual([["KeyA"], 0]);
  });

  it("is only looked for while nothing else moves the player", () => {
    give();
    actions.down("ShiftLeft", false, now);
    expect(press(50)).toBe(true);
    actions.up("ShiftLeft", now);
    actions.touched.stick = { x: 0, y: 0.5 };
    expect(press(50)).toBe(true);
    actions.touched.stick = { x: -0.5, y: 0 };
    expect(press(50)).toBe(true);
    actions.touched.stick = { x: 0, y: 0 };
    actions.touch("run", true);
    expect(press(50)).toBe(true);
    actions.touch("run", false);
    expect(call.press).not.toHaveBeenCalled();
    expect(press(50)).toBe(false);
    expect(call.press).toHaveBeenCalledOnce();
  });

  it("walks at once where the action does not count: the seat, its work, a text field", () => {
    expect(press(50)).toBe(true);
    const takeAway = give();
    far = false;
    expect(press(50)).toBe(true);
    far = true;
    seat = "hatchback";
    expect(press(50)).toBe(true);
    seat = "walk";
    actions.down("KeyS", false, undefined);
    expect([...actions.pressed]).toEqual(["KeyS"]);
    actions.up("KeyS", now + 50);
    takeAway();
    expect(press(50)).toBe(true);
    // A part that says nothing about taps has none, only its button.
    actions.give("call", call);
    expect(press(50)).toBe(true);
    expect(call.press).not.toHaveBeenCalled();
  });

  it("never comes from the arrow key", () => {
    give();
    actions.down("ArrowDown", false, now);
    expect([...actions.pressed]).toEqual(["ArrowDown"]);
    actions.up("ArrowDown", now + 50);
    expect(call.press).not.toHaveBeenCalled();
  });

  it("is forgotten when a dialog opens or the player gets in meanwhile", () => {
    give();
    down();
    actions.clear();
    actions.up("KeyS", now + 50);
    down();
    seat = "hatchback";
    actions.up("KeyS", now + 50);
    actions.step(now + 500);
    expect([[...actions.pressed], call.press.mock.calls.length]).toEqual([[], 0]);
  });

  it("is still a tap when one slow picture came between the two events", () => {
    give();
    down();
    actions.step(now + 700);
    actions.up("KeyS", now + 80);
    expect([[...actions.pressed], call.press.mock.calls.length]).toEqual([[], 1]);
  });

  it("is told by the button too", () => {
    give();
    far = false;
    actions.touch("callCar", true);
    expect(call.press).toHaveBeenCalledExactlyOnceWith("callCar");
  });
});

describe("what the game reads (src/game/input.ts)", () => {
  it("is the keys that are down, also again after a dialog, and the buttons under a finger", () => {
    actions.down("KeyW", false, now);
    actions.down("Space", false, now);
    expect([...actions.pressed]).toEqual(["KeyW", "Space"]);
    actions.clear();
    actions.down("KeyW", true, now);
    expect([...actions.pressed]).toEqual(["KeyW"]);
    actions.up("KeyW", now);
    expect([...actions.pressed]).toEqual([]);
    actions.touch("accelerate", true);
    actions.touch("run", true);
    expect([...actions.touched.held]).toEqual(["accelerate", "run"]);
    actions.touch("accelerate", false);
    expect([...actions.touched.held]).toEqual(["run"]);
  });

  it("has Shift also when a feature uses it here: the player may get out and run on", () => {
    actions.give(BOOST, work());
    actions.down("ShiftLeft", false, now);
    expect([...actions.pressed]).toEqual(["ShiftLeft"]);
  });

  it("has a key that means nothing here: it may mean something in the next seat", () => {
    seat = "walk";
    actions.down("Space", false, now);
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
    expect(button.mock.calls).toEqual([["door"], ["feed"], ["race"], ["errand"]]);
    actions.give("use", { text: () => undefined });
    expect(group("top")).toEqual([["race", "touch.race.name"]]);
  });

  it("do not depend on the seat of the moment for a key alone: a drop is only in the airplane", () => {
    actions.give(DROP, work());
    expect(group("fly")).toEqual([]);
    seat = "fly";
    expect(group("fly").map(([button]) => button)).toEqual(["descend", "ascend", "drop"]);
  });
});
