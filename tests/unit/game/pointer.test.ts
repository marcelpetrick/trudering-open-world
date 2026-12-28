// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-006, REQ-015, REQ-057, REQ-061: a drag looks around, on foot, in a vehicle and in the airplane;
// the wheel zooms on foot and in the airplane.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateChaseCamera } from "../../../src/car/camera";
import type { Flight } from "../../../src/game/play";
import { createPointer } from "../../../src/game/pointer";
import { newPlaneCamera } from "../../../src/plane/camera";
import { flatGame } from "./flatGame";

type Listener = (event: object) => void;
function setup() {
  const { play } = flatGame();
  const listeners = new Map<string, Listener>();
  const options = new Map<string, unknown>();
  const canvas = {
    setPointerCapture: vi.fn(),
    addEventListener(type: string, listener: Listener, option?: unknown) {
      listeners.set(type, listener);
      options.set(type, option);
    },
  };
  const pointer = createPointer(canvas, play);
  const send = (type: string, event: object = {}) => {
    const preventDefault = vi.fn();
    const all = { pointerId: 1, button: 0, clientX: 0, clientY: 0, preventDefault, ...event };
    listeners.get(type)?.(all);
    return preventDefault;
  };
  const fly = () => {
    const view = newPlaneCamera(0);
    play.mode = { ground: "walk", flying: true };
    play.flight = { view } as unknown as Flight;
    return view;
  };
  return { play, canvas, options, pointer, send, fly };
}
let game: ReturnType<typeof setup>;
beforeEach(() => {
  game = setup();
});
/** At the wheel, after the first picture. */
const inCar = () => {
  game.play.mode = { ground: "car", flying: false };
  game.play.chase = updateChaseCamera(game.play.car, 0, 0);
};

describe("a drag on the picture", () => {
  it("turns the view on foot by 0.005 rad per pixel, from move to move, until it ends", () => {
    const { play, canvas, send } = game;
    send("pointerdown", { clientX: 100, clientY: 50 });
    expect(canvas.setPointerCapture.mock.calls).toEqual([[1]]);
    send("pointermove", { clientX: 120, clientY: 60 });
    send("pointermove", { clientX: 140, clientY: 60 });
    // Another finger or mouse changes nothing.
    send("pointermove", { pointerId: 2, clientX: 900 });
    expect(play.orbit.yaw).toBeCloseTo(-0.2, 9);
    expect(play.orbit.pitch).toBeCloseTo(0.35 + 0.05, 9);
    send("pointerup");
    send("pointermove", { clientX: 900 });
    expect(play.orbit.yaw).toBeCloseTo(-0.2, 9);
    send("pointerdown");
    send("pointercancel");
    send("pointermove", { clientX: 900 });
    expect(play.orbit.yaw).toBeCloseTo(-0.2, 9);
  });

  it("does not begin with another button, or with a camera that stands still", () => {
    const { play, canvas, send } = game;
    send("pointerdown", { button: 2 });
    // Fly mode without an airplane (?view).
    play.mode = { ground: "walk", flying: true };
    send("pointerdown");
    send("pointermove", { clientX: 100 });
    expect(canvas.setPointerCapture).not.toHaveBeenCalled();
    expect(play.orbit.yaw).toBe(0);
  });

  it("turns the view round the vehicle, and tells when it ends (REQ-061)", () => {
    const { play, canvas, send } = game;
    inCar();
    const { position } = play.chase as NonNullable<typeof play.chase>;
    send("pointerdown", { clientX: 100, clientY: 50 });
    expect(canvas.setPointerCapture).toHaveBeenCalledOnce();
    // A click is no look.
    send("pointerup");
    expect(play.chase?.look).toBeUndefined();
    send("pointerdown", { clientX: 100, clientY: 50 });
    send("pointermove", { clientX: 140, clientY: 70 });
    expect(play.chase?.look).toMatchObject({ held: true });
    expect(play.chase?.look?.yaw).toBeCloseTo(-0.2, 9);
    expect(play.chase?.look?.pitch).toBeCloseTo(0.1, 9);
    send("pointerup");
    expect(play.chase?.look?.held).toBe(false);
    // The camera behind the vehicle and that on foot stay as they are.
    expect(play.chase?.position).toBe(position);
    expect(play.orbit).toEqual({ yaw: 0, pitch: 0.35, distance: 6 });
  });

  it("ends a drag without a pointerup when the window loses the focus (REQ-061)", () => {
    const { play, pointer, send } = game;
    inCar();
    send("pointerdown");
    send("pointermove", { clientX: 40 });
    pointer.stop();
    expect(play.chase?.look?.held).toBe(false);
    const look = play.chase?.look;
    send("pointermove", { clientX: 900 });
    expect(play.chase?.look).toEqual(look);
  });

  it("waits for the first picture in the vehicle", () => {
    const { play, send } = game;
    inCar();
    play.chase = undefined;
    send("pointerdown");
    send("pointermove", { clientX: 40 });
    send("pointerup");
    expect(play.chase).toBeUndefined();
  });

  it("turns the camera of the airplane, and not that on foot", () => {
    const { play, send, fly } = game;
    const view = fly();
    const before = { ...view };
    send("pointerdown");
    send("pointermove", { clientX: 40 });
    expect({ ...view }).not.toEqual(before);
    expect(play.orbit.yaw).toBe(0);
  });
});

describe("the wheel", () => {
  it("zooms on foot and stops the page from scrolling", () => {
    const { play, options, send } = game;
    expect(options.get("wheel")).toEqual({ passive: false });
    expect(send("wheel", { deltaY: 100 })).toHaveBeenCalledOnce();
    expect(play.orbit.distance).toBeCloseTo(6 * Math.exp(0.1), 9);
  });

  it("zooms in the airplane, and does nothing in a vehicle", () => {
    const { play, send, fly } = game;
    inCar();
    expect(send("wheel", { deltaY: 100 })).not.toHaveBeenCalled();
    expect(play.orbit.distance).toBe(6);
    const view = fly();
    const before = { ...view };
    expect(send("wheel", { deltaY: 100 })).toHaveBeenCalledOnce();
    expect({ ...view }).not.toEqual(before);
    expect(play.orbit.distance).toBe(6);
  });
});

describe("the fingers (REQ-015)", () => {
  it("look and zoom with the same rules", () => {
    const { play, pointer, fly } = game;
    pointer.look({ yaw: 0.25, pitch: 0.1 });
    pointer.zoom(-100);
    expect(play.orbit.yaw).toBeCloseTo(0.25, 9);
    expect(play.orbit.pitch).toBeCloseTo(0.45, 9);
    expect(play.orbit.distance).toBeCloseTo(6 * Math.exp(-0.1), 9);
    const orbit = play.orbit;
    inCar();
    pointer.look({ yaw: 1, pitch: 0 });
    pointer.zoom(100);
    expect(play.chase?.look).toMatchObject({ yaw: 1, held: true });
    pointer.rest();
    expect(play.chase?.look).toMatchObject({ yaw: 1, held: false });
    const view = fly();
    const before = { ...view };
    pointer.look({ yaw: 1, pitch: 0 });
    expect({ ...view }).not.toEqual(before);
    expect(play.orbit).toBe(orbit);
  });
});
