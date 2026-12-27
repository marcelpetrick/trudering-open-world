// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096: when the player may drop a balloon, which one, and what happens without the late part.
import type { InstancedMesh } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { say } from "../../../src/text/language";
import { WATER } from "../../../src/throws/burst";
import { openThrows as openPart } from "../../../src/throws/open";
import { installThrows } from "../../../src/throws/scene";
import { FLYING, flightAt, throwGame, type Setup } from "./game";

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
  const press = (id: "drop" | "load") => view().actions[id].press();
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
    await vi.waitFor(() => expect(calls.note).toHaveBeenCalledWith("load", say().load.missing));
    press("drop");
    await loaded();
    expect(view().balls).toBe(1);
  });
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
    expect(calls.note.mock.calls).toEqual([
      ["load", say().load.nowPaint, 1500],
      ["load", say().load.nowWater, 1500],
    ]);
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

describe("an error", () => {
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
    const { parts, picture, scene, loaded, press } = setup({ start: inFlight() });
    press("drop");
    parts.breakNext("balloons");
    picture();
    press("drop");
    await loaded();
    expect(openThrows).toHaveBeenCalledTimes(2);
    await Promise.all(openThrows.mock.results.map(({ value }) => value as Promise<unknown>));
    expect(scene.children).toHaveLength(1);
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
