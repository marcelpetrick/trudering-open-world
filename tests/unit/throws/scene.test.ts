// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096: when the player may drop a balloon, which one, and what happens without the late part.
import type { InstancedMesh } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { redHatchback, tank } from "../../../src/car/spec";
import { say } from "../../../src/text/language";
import { WATER } from "../../../src/throws/burst";
import { openThrows as openPart } from "../../../src/throws/open";
import { installThrows } from "../../../src/throws/scene";
import { DRIVING, FLYING, flightAt, throwGame, vehicleOf, type Setup } from "./game";
import { wordsOf } from "../text/lines";

vi.mock("../../../src/throws/open", async (original) => {
  const real = await original<typeof import("../../../src/throws/open")>();
  return { ...real, openThrows: vi.fn(real.openThrows) };
});
const openThrows = vi.mocked(openPart);
beforeEach(() => void openThrows.mockClear());

const inFlight = (y = 30) => ({ flight: flightAt(0, y, 0), mode: FLYING });

function setup(options: Setup = {}) {
  const made = throwGame(options);
  installThrows(made.game);
  const view = () => {
    if (!made.values.throws) throw new Error("no balloons in the test view");
    return made.values.throws;
  };
  const press = (id: "drop" | "load" | "fire") => view().actions[id].press();
  const loaded = () => vi.waitFor(() => expect(view().ready).toBe(true));
  /** In the air, with the late part. */
  const flying = async () => {
    made.picture();
    await loaded();
  };
  return { ...made, view, press, loaded, flying };
}

describe("the late part", () => {
  it("loads when the airplane takes off, and only once", async () => {
    const { play, picture, flying, view } = setup();
    picture();
    picture();
    expect(view().ready).toBe(false);
    expect(openThrows).not.toHaveBeenCalled();
    Object.assign(play, inFlight());
    await flying();
    picture();
    Object.assign(play, { flight: undefined, mode: { ground: "walk", flying: false } });
    picture();
    Object.assign(play, inFlight());
    picture();
    expect(openThrows).toHaveBeenCalledOnce();
  });

  it("drops the balloon that the player asked for while it loaded, but only one", async () => {
    const { press, loaded, view } = setup({ start: inFlight() });
    press("drop");
    press("drop");
    expect(view().balls).toBe(0);
    await loaded();
    expect(view().balls).toBe(1);
  });

  it("drops nothing when the player has left the airplane meanwhile", async () => {
    const { press, loaded, view, play } = setup({ start: inFlight() });
    press("drop");
    play.flight = undefined;
    await loaded();
    expect(view().balls).toBe(0);
  });

  it("says so when it does not load, and the next press tries again", async () => {
    const { press, loaded, picture, calls, view } = setup({ start: inFlight() });
    openThrows.mockRejectedValueOnce(new Error("offline"));
    picture();
    await vi.waitFor(() => expect(calls.missing).toHaveBeenCalledOnce());
    expect(calls.missing).toHaveBeenCalledWith("The balloons do not load: offline");
    // Nobody has asked for one yet.
    expect(calls.note).not.toHaveBeenCalled();
    picture();
    expect(openThrows).toHaveBeenCalledOnce();
    openThrows.mockRejectedValueOnce(new Error("offline"));
    press("drop");
    await vi.waitFor(() => expect(wordsOf(calls.note)).toEqual([["load", say().load.missing]]));
    press("drop");
    await loaded();
    expect(view().balls).toBe(1);
  });
});

it("gives the keys and the touch buttons their work (REQ-096, REQ-097)", () => {
  const { calls, view } = setup();
  const { drop, load, fire } = view().actions;
  expect(calls.give.mock.calls).toEqual([
    ["drop", drop],
    ["load", load],
    ["fire", fire],
  ]);
});

describe("a drop", () => {
  it("leaves the airplane at most every half second", async () => {
    const { flying, press, view, run, calls } = setup({ start: inFlight(200) });
    await flying();
    press("drop");
    expect(view().balls).toBe(1);
    expect(calls.burst.mock.calls).toEqual([["drop", 1]]);
    run(29);
    press("drop");
    expect(view().balls).toBe(1);
    run(1);
    // The press that came too early is lost.
    expect(view().balls).toBe(1);
    press("drop");
    expect(view().balls).toBe(2);
  });

  it("does not turn the camera of a player who wants less motion", async () => {
    const { game, flying, press, picture, view, play } = setup({ start: inFlight(6) });
    vi.spyOn(game, "calm").mockReturnValue(true);
    await flying();
    press("drop");
    picture();
    expect(view().balls).toBe(1);
    expect(play.flight?.view.watched).toEqual([]);
    while (view().balls > 0) picture();
    expect([view().bursts, play.flight?.view.watched]).toEqual([1, []]);
  });

  it("tells the camera of the airplane where it is, and where it has burst for 1.5 s", async () => {
    const { flying, press, picture, run, view, play } = setup({ start: inFlight(6) });
    await flying();
    const watched = () => play.flight?.view.watched;
    expect(watched()).toEqual([]);
    press("drop");
    picture();
    expect(watched()).toEqual([expect.objectContaining({ x: 0, load: "water" })]);
    while (view().balls > 0) picture();
    const { last } = view();
    expect(watched()).toEqual([last]);
    run(88);
    expect(watched()).toEqual([last]);
    run(2);
    expect(watched()).toEqual([]);
  });

  it("needs the airplane, and hands that the police do not hold", async () => {
    const { flying, press, view, now, play, run } = setup({ start: inFlight(200) });
    await flying();
    const { drop, load } = view().actions;
    expect([drop.allowed(), load.allowed()]).toEqual([true, true]);
    now.held = true;
    expect([drop.allowed(), load.allowed()]).toEqual([false, false]);
    press("drop");
    press("load");
    now.held = false;
    const { flight } = play;
    play.flight = undefined;
    expect([drop.allowed(), load.allowed()]).toEqual([false, false]);
    press("drop");
    press("load");
    run(1);
    play.flight = flight;
    expect(view()).toMatchObject({ balls: 0, load: "water" });
  });
});

describe("the choice", () => {
  it("goes from water to paint and back, with a note", async () => {
    const { flying, press, view, calls } = setup({ start: inFlight() });
    await flying();
    expect(view().load).toBe("water");
    press("load");
    expect(view().load).toBe("paint");
    press("load");
    expect(view().load).toBe("water");
    expect(wordsOf(calls.note)).toEqual([
      ["load", say().load.nowPaint, 1500],
      ["load", say().load.nowWater, 1500],
    ]);
    // The touch button names the load of now; water is the text of the table (REQ-015).
    const text = () => view().actions.load.text?.();
    expect(text()).toBeUndefined();
    press("load");
    expect(text()).toEqual({ name: "load.paint", label: "load.nowPaint" });
  });

  it("decides what falls and what hangs below the airplane until the next one is there", async () => {
    const { flying, press, view, scene, run, play, picture } = setup({ start: inFlight() });
    await flying();
    const balls = scene.children[0]?.children[1] as InstancedMesh;
    picture();
    expect([balls.count, balls.visible]).toEqual([1, true]);
    press("load");
    press("drop");
    picture();
    // Only the one that falls.
    expect(balls.count).toBe(1);
    run(30);
    expect(balls.count).toBe(2);
    run(300);
    expect(view().last).toMatchObject({ load: "paint", on: "ground" });
    // So near that the airplane is not drawn.
    if (play.flight) Object.assign(play.flight.view, { boom: 0 });
    picture();
    expect(balls.visible).toBe(false);
    play.flight = undefined;
    picture();
    expect(balls.visible).toBe(false);
  });
});

/** What the gun was asked for, in order. */
function gun(x = 0) {
  const asked: string[] = [];
  const muzzle = vi.fn(() => {
    asked.push("muzzle");
    return { x, y: 2.12, z: 7, heading: 0 };
  });
  const kick = vi.fn(() => void asked.push("kick"));
  return { asked, vehicle: vehicleOf(tank, { muzzle, kick }) };
}

describe("the tank", () => {
  const inTank = (options: Setup = {}) => {
    const { asked, vehicle } = gun();
    const made = setup({ start: { vehicle, mode: DRIVING }, ...options });
    const gauge = () => made.calls.gauge.mock.calls[0]?.[1]();
    return { ...made, asked, gauge };
  };

  it("loads the paint as soon as the player sits in it", async () => {
    const { flying, picture, play } = inTank();
    play.mode = { ground: "walk", flying: false };
    picture();
    expect(openThrows).not.toHaveBeenCalled();
    play.mode = DRIVING;
    await flying();
    expect(openThrows).toHaveBeenCalledOnce();
  });

  it("fires one ball from where the gun is, and only then the gun jumps back", async () => {
    const { flying, press, view, asked, calls, play } = inTank();
    await flying();
    play.session = { ...play.session, car: { ...play.car, heading: Math.PI / 2, speed: -5 } };
    press("fire");
    expect(asked).toEqual(["muzzle", "kick"]);
    expect(view()).toMatchObject({ balls: 1, reload: 0 });
    expect(calls.burst.mock.calls).toEqual([["shot", 1]]);
    expect(calls.note).not.toHaveBeenCalled();
  });

  it("gives the ball the speed of the tank along its way", async () => {
    const landing = async (speed: number) => {
      const { flying, press, view, run, play } = inTank();
      await flying();
      play.session = { ...play.session, car: { ...play.car, heading: Math.PI / 2, speed } };
      press("fire");
      run(120);
      return view().last?.x ?? Number.NaN;
    };
    expect(await landing(0)).toBeCloseTo(0, 5);
    const ahead = await landing(5);
    expect(ahead).toBeGreaterThan(5);
    expect(await landing(-5)).toBeCloseTo(-ahead, 5);
  });

  it("keeps no shot while it loads for two seconds, then says that it is ready", async () => {
    const { flying, press, view, run, calls, gauge, asked } = inTank();
    await flying();
    expect(gauge()).toEqual({ share: 1, state: "ready" });
    press("fire");
    expect(gauge()).toEqual({ share: 0, state: "busy" });
    for (let step = 0; step < 119; step++) {
      press("fire");
      run(1);
    }
    expect(gauge()?.state).toBe("busy");
    expect(gauge()?.share).toBeCloseTo(119 / 120, 5);
    press("fire");
    expect(calls.burst).not.toHaveBeenCalledWith("loaded", 1);
    run(1);
    expect(calls.burst).toHaveBeenLastCalledWith("loaded", 1);
    expect(gauge()).toEqual({ share: 1, state: "ready" });
    expect(asked).toEqual(["muzzle", "kick"]);
    run(60);
    expect(view().bursts + view().balls).toBe(1);
    press("fire");
    expect(view().bursts + view().balls).toBe(2);
  });

  it("goes on loading while the player is outside, without the bar and the sound", async () => {
    const { flying, press, play, run, calls, gauge, view } = inTank();
    await flying();
    press("fire");
    play.mode = { ground: "walk", flying: false };
    expect(gauge()).toBeUndefined();
    expect(view().actions.fire.allowed()).toBe(false);
    run(120);
    expect(calls.burst).not.toHaveBeenCalledWith("loaded", 1);
    play.mode = DRIVING;
    expect(gauge()).toEqual({ share: 1, state: "ready" });
  });

  it("fires nothing as a wreck, for the police, or from another vehicle", async () => {
    const { flying, press, play, now, gauge, view, asked } = inTank();
    await flying();
    const { fire, drop, load } = view().actions;
    expect([fire.allowed(), drop.allowed(), load.allowed()]).toEqual([true, false, false]);
    const { session, vehicle } = play;
    play.session = { ...session, wreck: 0 };
    expect([fire.allowed(), gauge()]).toEqual([false, undefined]);
    press("fire");
    play.session = session;
    now.held = true;
    expect([fire.allowed(), gauge()]).toEqual([false, undefined]);
    press("fire");
    now.held = false;
    play.vehicle = vehicleOf(redHatchback);
    expect([fire.allowed(), gauge()]).toEqual([false, undefined]);
    press("fire");
    play.vehicle = vehicle;
    expect([asked, view().balls, view().reload]).toEqual([[], 0, 1]);
  });

  it("fires no shot that the player asked for before they left it", async () => {
    const { press, loaded, play, view, asked } = inTank();
    press("fire");
    play.mode = { ground: "walk", flying: false };
    await loaded();
    expect([asked, view().balls, view().reload]).toEqual([[], 0, 1]);
  });

  it("has one bar, also with new balloons, and none without them", async () => {
    const { flying, parts, picture, calls, gauge, slots } = inTank();
    await flying();
    for (let life = 1; life <= 3; life++) {
      expect(gauge()).toBeDefined();
      parts.breakNext("balloons");
      picture();
    }
    expect(slots.size).toBe(0);
    expect(gauge()).toBeUndefined();
    expect(calls.gauge).toHaveBeenCalledOnce();
    expect(calls.gauge.mock.calls[0]?.[0]).toBe("reload");
  });
});

describe("two players, each with a gun (REQ-097)", () => {
  const WALKING = { ground: "walk", flying: false } as const;
  /** Red walks beside their car, and blue sits in the tank. */
  const two = () => {
    const made = setup();
    const { asked, vehicle } = gun(100);
    const blue = made.join({ vehicle, mode: DRIVING });
    return { ...made, asked, vehicle, blue };
  };

  it("the paint loads when one of them first sits in a tank, also who has joined later", async () => {
    const { blue, picture, flying } = two();
    blue.play.mode = WALKING;
    picture();
    expect(openThrows).not.toHaveBeenCalled();
    blue.play.mode = DRIVING;
    await flying();
    expect(openThrows).toHaveBeenCalledOnce();
  });

  it("blue fires with their own gun, speed and bar, and red has none of it", async () => {
    const { blue, flying, asked, calls, view, press, run } = two();
    await flying();
    const { play } = blue;
    expect(blue.give.mock.calls.map(([id]) => id)).toEqual(["fire"]);
    expect([blue.reading(), calls.gauge.mock.calls[0]?.[1]()]).toEqual([
      { share: 1, state: "ready" },
      undefined,
    ]);
    press("fire");
    expect(asked).toEqual([]);
    play.session = { ...play.session, car: { ...play.car, heading: Math.PI / 2, speed: 5 } };
    blue.fire();
    blue.fire();
    expect([asked, view().balls]).toEqual([["muzzle", "kick"], 1]);
    expect(blue.reading()).toEqual({ share: 0, state: "busy" });
    expect(calls.burst.mock.calls).toEqual([["shot", 1]]);
    run(120);
    expect(view().last?.x).toBeGreaterThan(105);
    expect(calls.burst).toHaveBeenLastCalledWith("loaded", 1);
    expect(blue.reading()).toEqual({ share: 1, state: "ready" });
  });

  it("the gun loads no faster for the next driver, and is silent while nobody sits there", async () => {
    const { play, blue, flying, press, run, calls, view, vehicle, asked } = two();
    await flying();
    blue.fire();
    run(60);
    blue.play.mode = WALKING;
    blue.play.vehicle = vehicleOf(redHatchback);
    Object.assign(play, { vehicle, mode: DRIVING });
    expect(calls.gauge.mock.calls[0]?.[1]()).toEqual({ share: 0.5, state: "busy" });
    expect(view().reload).toBe(0.5);
    press("fire");
    expect(asked).toEqual(["muzzle", "kick"]);
    run(59);
    expect(calls.burst).not.toHaveBeenCalledWith("loaded", 1);
    run(1);
    expect(calls.burst).toHaveBeenLastCalledWith("loaded", 1);
    press("fire");
    expect(asked).toHaveLength(4);
    calls.burst.mockClear();
    play.mode = WALKING;
    run(120);
    expect(calls.burst).not.toHaveBeenCalledWith("loaded", 1);
    expect(view().reload).toBe(1);
  });

  it("two tanks fire at the same time, and each loads for itself", async () => {
    const { play, blue, flying, press, run, view } = two();
    Object.assign(play, { vehicle: gun().vehicle, mode: DRIVING });
    await flying();
    press("fire");
    blue.fire();
    expect(view().balls).toBe(2);
    run(120);
    press("fire");
    expect([view().reload, blue.reading()?.share]).toEqual([0, 1]);
  });

  it("both get the shot that they asked for while the paint loaded", async () => {
    const { play, blue, press, loaded, view } = two();
    Object.assign(play, { vehicle: gun().vehicle, mode: DRIVING });
    press("fire");
    blue.fire();
    await loaded();
    expect(view().balls).toBe(2);
  });

  it("who has asked reads that the paint does not load, and the other one does not", async () => {
    const { blue, calls } = two();
    openThrows.mockRejectedValueOnce(new Error("offline"));
    blue.fire();
    await vi.waitFor(() => expect(wordsOf(blue.note)).toEqual([["load", say().load.missing]]));
    expect(calls.note).not.toHaveBeenCalled();
  });
});

describe("an error", () => {
  it("leaves the camera of the airplane nothing to look at", async () => {
    const { flying, press, picture, parts, play } = setup({ start: inFlight() });
    await flying();
    press("drop");
    picture();
    expect(play.flight?.view.watched).toHaveLength(1);
    parts.breakNext("balloons");
    picture();
    expect(play.flight?.view.watched).toEqual([]);
  });

  it("makes new balloons, twice, and then the game goes on without them", async () => {
    const { flying, press, view, parts, picture, scene, slots, run } = setup({
      start: inFlight(200),
    });
    for (let life = 1; life <= 3; life++) {
      if (life === 1) await flying();
      else {
        press("drop");
        await vi.waitFor(() => expect(view().balls).toBe(1));
      }
      expect(scene.children).toHaveLength(1);
      expect(openThrows).toHaveBeenCalledTimes(life);
      run(30);
      parts.breakNext("balloons");
      picture();
      expect(scene.children).toHaveLength(0);
    }
    expect(slots.size).toBe(0);
    expect(view().actions.drop.allowed()).toBe(false);
    press("drop");
    expect(view()).toMatchObject({ ready: false, balls: 0, load: "water" });
    expect(parts.caught).toMatchObject([{ part: "balloons", count: 3 }]);
  });

  it("while they load leaves nothing of the old ones in the scene", async () => {
    const { parts, picture, scene, loaded, press, view } = setup({ start: inFlight() });
    press("drop");
    parts.breakNext("balloons");
    picture();
    press("drop");
    await loaded();
    expect(openThrows).toHaveBeenCalledTimes(2);
    await Promise.all(openThrows.mock.results.map(({ value }) => value as Promise<unknown>));
    expect(scene.children).toHaveLength(1);
    // The press from before the error is lost, and does not take the place of the new one.
    expect(view().balls).toBe(1);
  });
});

it("the scenes of the tests have no balloons", () => {
  const { slots, values } = throwGame({ scenes: true });
  const made = throwGame({ scenes: true });
  installThrows(made.game);
  expect([made.slots.size, slots.size]).toEqual([0, 0]);
  expect(made.values).toEqual(values);
});

it("the first balloon holds water", async () => {
  const { flying, press, run, view } = setup({ start: inFlight(5) });
  await flying();
  press("drop");
  run(120);
  expect(view().last).toMatchObject({ load: "water", colour: WATER });
});
