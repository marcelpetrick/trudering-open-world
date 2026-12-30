// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-001, REQ-043, REQ-104: the steps of a player on foot and the view around them.
import { describe, expect, it, vi } from "vitest";
import { stepIntensity } from "../../../src/audio/footsteps";
import { CHASE_BASE_FOV } from "../../../src/car/camera";
import { cameraPosition } from "../../../src/game/orbitCamera";
import type { Seat } from "../../../src/game/play";
import { RUN_SPEED, STEP, WALK_SPEED } from "../../../src/game/walker";
import { picnicMotion } from "../../../src/picnic/state";
import { createOnFoot, EYE_HEIGHT, type FootOptions } from "../../../src/players/onFoot";
import { NO_PASTIMES } from "../../../src/players/noPastimes";
import { mountPogo } from "../../../src/pogo/physics";
import { GROUND, heightAt } from "../game/flatGame";
import { lawOf } from "../game/players";
import { flatPerson, moment, thrownAt } from "./people";

const SITE = { x: 21, z: 7, yaw: 0, ground: heightAt };

function setup(more: Partial<FootOptions> = {}, id = 0, roads = true) {
  const { person, play, press } = flatPerson(id);
  const police = lawOf({ busy: false });
  const seats = new Set<Seat>(["walk", "inside"]);
  const porch = { busy: false, look: vi.fn() };
  const pastimes = {
    ...NO_PASTIMES,
    ...{ stand: vi.fn(), glide: vi.fn(() => false), bounce: vi.fn(), landing: false },
  };
  const calls = { setFov: vi.fn(), placeCamera: vi.fn(), stepErrands: vi.fn() };
  const footstep = vi.fn();
  const foot = createOnFoot(
    person,
    {
      ...{ audio: { footstep }, police },
      world: { heightAt, roads: roads ? { surfaceAt: () => "sidewalk" as const } : undefined },
    },
    { ...calls, pastimes, porch, rules: () => ({ seats }), ...more },
  );
  const walk = (keys: readonly string[], steps: number, rest = 0) => {
    person.actions.clear();
    for (const key of keys) person.actions.down(key, false, undefined);
    foot.read();
    foot.walk(moment(steps, rest));
  };
  return {
    ...calls,
    ...{ person, play, press, police, seats, porch, pastimes, footstep, foot, walk },
  };
}

describe("a player on foot", () => {
  it("walks by their keys, one errand step for each step, and is drawn between two steps", () => {
    const { walk, play, person, stepErrands, footstep, setFov } = setup();
    walk(["KeyW"], 60, STEP / 2);
    expect(play.walker.z).toBeGreaterThan(5.8);
    expect(play.walker.x).toBeCloseTo(20, 9);
    expect(stepErrands).toHaveBeenCalledTimes(60);
    expect(person.walkerFrame.z).toBeCloseTo((play.previousWalker.z + play.walker.z) / 2, 9);
    expect(person.walkerFrame.y).toBe(GROUND);
    expect(setFov).toHaveBeenCalledExactlyOnceWith(CHASE_BASE_FOV);
    expect(footstep.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(footstep.mock.lastCall?.[0]).toBe("paving");
    const loud = footstep.mock.lastCall?.[1] as number;
    expect(loud).toBeGreaterThan(0);
    expect(loud).toBeLessThanOrEqual(stepIntensity(WALK_SPEED, WALK_SPEED, RUN_SPEED));
  });

  it("walks on grass where the roads are not known", () => {
    const { walk, footstep } = setup({}, 0, false);
    walk(["KeyW"], 60);
    expect(footstep.mock.lastCall?.[0]).toBe("grass");
  });

  it("REQ-104 is one of two: the other one stands still and has a view of their own", () => {
    const [first, second] = [setup({}, 0), setup({ pastimes: NO_PASTIMES }, 1)];
    second.walk(["KeyW"], 60);
    first.walk([], 60);
    expect(first.play.walker).toMatchObject({ x: 20, z: 5 });
    expect(second.play.walker.z).toBeGreaterThan(5.8);
    expect(first.placeCamera).toHaveBeenCalledOnce();
    expect(second.placeCamera).toHaveBeenCalledOnce();
    expect(second.placeCamera.mock.lastCall).not.toEqual(first.placeCamera.mock.lastCall);
    expect(first.police.of).toHaveBeenCalledExactlyOnceWith(first.person);
  });

  it("wants nothing while the police are busy with them or a door opens", () => {
    const { person, police, porch, foot } = setup();
    person.actions.down("KeyW", false, undefined);
    const wish = () => {
      foot.read();
      return foot.wish.forward;
    };
    expect(foot.wish.forward).toBe(0);
    expect(wish()).toBe(1);
    police.busy = true;
    expect(wish()).toBe(0);
    police.busy = false;
    porch.busy = true;
    expect(wish()).toBe(0);
  });

  it("wants to go without any door", () => {
    const { person, foot } = setup({ porch: undefined });
    person.actions.down("KeyW", false, undefined);
    foot.read();
    foot.nearDoor({ view: "walk" });
    expect([foot.wish.forward, foot.strolls]).toEqual([1, true]);
  });

  it("gives the picnic its steps", () => {
    const { walk, play, stepErrands } = setup({
      pastimes: { ...NO_PASTIMES, picnicSteps: 60 },
    });
    walk(["KeyW"], 60);
    expect(play.walker.z).toBe(5);
    expect(stepErrands).toHaveBeenCalledTimes(60);
  });

  it("hangs under the parachute at its own height, and the figure is not raised", () => {
    const { walk, play, person, pastimes, foot, stepErrands } = setup();
    pastimes.glide.mockReturnValue(true);
    play.chute = { y: 40 } as never;
    person.walkerFrame.figureY = 41;
    walk(["KeyW"], 3);
    expect(pastimes.glide).toHaveBeenCalledExactlyOnceWith(3, foot.wish);
    expect([person.walkerFrame.y, foot.figureRaise]).toEqual([40, 0]);
    expect(stepErrands).not.toHaveBeenCalled();
  });

  it("jumps on the pogo stick, and the view rises half as high", () => {
    const { walk, play, person, pastimes, placeCamera, foot } = setup();
    play.pogo = mountPogo(play.walker, person.walkerWorld);
    person.pogoFrame.y = GROUND + 2;
    walk(["Space"], 2, 0.001);
    expect(pastimes.bounce).toHaveBeenCalledExactlyOnceWith(moment(2, 0.001), {
      ...foot.wish,
      jump: true,
    });
    expect(placeCamera.mock.lastCall?.[0]).toMatchObject({
      target: { y: GROUND + EYE_HEIGHT + 1 },
    });
    expect(foot.figureRaise).toBe(0);
  });

  it("stands on the smoothed ground of the gait (REQ-043)", () => {
    const { walk, play, person, foot } = setup();
    const { stride } = play.walker;
    play.walker = { ...play.walker, stride: { ...stride, base: GROUND + 0.1 } };
    play.previousWalker = play.walker;
    walk([], 0);
    expect(foot.figureRaise).toBeCloseTo(0.1, 9);
    expect(person.walkerFrame.y).toBe(GROUND);
  });

  it("flies back from the edge of the map, with the pogo stick or without it (REQ-102)", () => {
    const { walk, play, person, pastimes, stepErrands } = setup();
    const step = vi.fn();
    play.toss = { vehicle: undefined, figure: thrownAt(0, 0, step) };
    person.walkerFrame.y = 9;
    walk([], 3);
    expect([step, stepErrands].map(({ mock }) => mock.calls.length)).toEqual([3, 3]);
    expect(pastimes.stand).toHaveBeenCalledOnce();
    // The height is that of the walker, who is thrown.
    expect(person.walkerFrame.y).toBe(play.walker.y);
    expect(person.pogoFrame.x).toBe(0);
    play.pogo = mountPogo(play.walker, person.walkerWorld);
    walk([], 1);
    expect(person.pogoFrame.x).toBe(20);
    play.previousPogo = { ...play.pogo, x: 18 };
    walk([], 1, STEP / 2);
    expect(person.pogoFrame.x).toBeCloseTo(19, 9);
  });
});

describe("the view around them", () => {
  it("turns around the eyes, and looks up where the ground stops it", () => {
    const { walk, play, placeCamera } = setup();
    walk([], 0);
    const eyes = { x: 20, y: GROUND + EYE_HEIGHT, z: 5 };
    const eye = cameraPosition(play.orbit, eyes, heightAt);
    expect(placeCamera).toHaveBeenCalledExactlyOnceWith({ eye, target: eyes });
    play.orbit = { ...play.orbit, pitch: -0.9 };
    walk([], 0);
    const low = cameraPosition(play.orbit, eyes, heightAt);
    expect(low.raised).toBeGreaterThan(0);
    expect(placeCamera).toHaveBeenLastCalledWith({
      eye: low,
      target: { ...eyes, y: eyes.y + low.raised },
    });
  });

  it("goes down to the blanket at the picnic (REQ-012)", () => {
    const picnic = { phase: "sitting", tick: 0, site: SITE, pourOnPack: 0 } as const;
    const { walk, play, placeCamera } = setup({
      pastimes: { ...NO_PASTIMES, tea: picnicMotion(picnic) },
    });
    play.picnic = picnic;
    walk([], 0);
    const target = { x: 21, y: GROUND + EYE_HEIGHT - 1.03, z: 7 };
    const { yaw, pitch, distance } = play.orbit;
    const orbit = { yaw, pitch: pitch + (0.18 * (1.35 - pitch)) / 1.35, distance: distance * 0.7 };
    expect(placeCamera).toHaveBeenCalledExactlyOnceWith({
      eye: cameraPosition(orbit, target, heightAt),
      target,
    });
  });
});

describe("a player near a door (REQ-065)", () => {
  type All = ReturnType<typeof setup>;
  const near = ({ foot, porch }: All, view: "walk" | "car" = "walk") => {
    foot.nearDoor({ view });
    return [foot.strolls, porch.look.mock.lastCall?.[0] as unknown];
  };

  it("strolls, and the door looks at them", () => {
    const all = setup();
    expect(near(all)).toEqual([true, all.play.walker]);
    expect(near(all, "car")).toEqual([false, undefined]);
  });

  it.each<[string, (all: All) => unknown]>([
    ["on the pogo stick", ({ play }) => (play.pogo = {} as never)],
    ["under the parachute", ({ play }) => (play.chute = {} as never)],
    ["in the air at the edge", ({ play }) => (play.toss = { figure: {} } as never)],
    ["while they land", ({ pastimes }) => Object.assign(pastimes, { landing: true })],
    ["while the police are busy with them", ({ police }) => (police.busy = true)],
    ["at a picnic", ({ play }) => (play.picnic = { phase: "packing" } as never)],
  ])("does not stroll %s", (_, change) => {
    const all = setup();
    change(all);
    expect(near(all)).toEqual([false, undefined]);
  });

  it("REQ-104 finds no door where the rules have no houses", () => {
    const all = setup();
    all.seats.delete("inside");
    expect(near(all)).toEqual([true, undefined]);
  });

  it("walks in the house by its own directions, and the errands go on", () => {
    const { foot, person, play, stepErrands } = setup();
    const house = { facts: { heading: 1 }, step: vi.fn(), update: vi.fn() };
    play.orbit = { ...play.orbit, yaw: 3 };
    person.actions.down("KeyW", false, undefined);
    foot.read();
    foot.room(house, moment(2, STEP / 4));
    expect(house.step.mock.calls).toEqual([
      [foot.wish, 2],
      [foot.wish, 2],
    ]);
    expect(house.update).toHaveBeenCalledExactlyOnceWith({ ...play.orbit, yaw: 2 }, 0.25, 2 / 60);
    expect(stepErrands).toHaveBeenCalledTimes(2);
  });
});
