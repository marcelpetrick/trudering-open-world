// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the people and the traffic go on once in each step, and each view shows them.
import { PerspectiveCamera } from "three";
import { describe, expect, it, vi } from "vitest";
import { cityPlayer, createCrowd, type CrowdOptions } from "../../../src/city/crowd";
import type { People } from "../../../src/npc/scene";
import type { Player } from "../../../src/players/player";
import { STEP } from "../../../src/game/walker";
import { fakePlayer } from "../game/players";

const site = { x: 5, z: 6, yaw: 0.5, y: 1 };
function player(id: number, state = "foot", more: object = {}): Player {
  return fakePlayer(id, {
    place: () => ({ state, x: 10 * id, z: 0 }),
    play: {
      walker: { x: 10 * id, z: 0 },
      car: { x: 10 * id, z: 3, heading: 0, speed: 0 },
      vehicle: { spec: { mass: 1000 + id } },
      picnic: { phase: "idle" },
      ...more,
    },
  });
}

describe("REQ-104 what the city sees of a player", () => {
  it("is their place, their vehicle, and on foot also themselves", () => {
    const one = player(1);
    expect(cityPlayer(one, { x: 7, z: 8 })).toEqual({
      ...{ who: { id: 1 }, x: 7, z: 8, walker: one.play.walker },
      ...{ car: one.play.car, vehicle: one.play.vehicle.spec, picnic: undefined },
    });
    expect(cityPlayer(player(1, "car"), site).walker).toBeUndefined();
  });

  it("is no vehicle that flies over the heads", () => {
    const car = (toss: object) => cityPlayer(player(1, "car", { toss }), site).car;
    expect(car({ vehicle: { height: 4 } })).toBeDefined();
    expect(car({ vehicle: undefined })).toBeDefined();
    expect(car({ vehicle: { height: 4.1 } })).toBeUndefined();
  });

  it("is their picnic while they have one", () => {
    const { picnic } = cityPlayer(player(1, "picnic", { picnic: { phase: "eat", site } }), site);
    expect(picnic).toMatchObject({ x: 5, z: 6, yaw: 0.5 });
    expect(picnic?.halfSize).toBeGreaterThan(0.5);
  });
});

describe("REQ-104 the crowd in the frame", () => {
  function crowd(change: Partial<CrowdOptions> = {}, begun = true) {
    const layer = { begun, step: vi.fn<People["step"]>(), show: vi.fn<People["show"]>() };
    const [one, other] = [new PerspectiveCamera(), new PerspectiveCamera()];
    const options: CrowdOptions = {
      npcs: { now: layer as unknown as People },
      players: [player(0), player(1)],
      cameras: () => [one, other],
      focus: ({ id }) => ({ x: 100 * id, z: 1 }),
      streets: () => ({ dentedPolice: 2 }),
      // An arrest scene has the camera of the second view.
      clear: (camera) => (camera === other ? 3 : 0),
      scenes: false,
      ...change,
    };
    const made = createCrowd(options);
    return {
      ...{ layer, one, other },
      step: (now: Parameters<typeof made.step>[0]) => {
        made.step(now);
      },
      show: (now: Parameters<typeof made.show>[0], camera: PerspectiveCamera) => {
        made.show(now, camera);
      },
    };
  }
  const now = (steps: number, rest = 0) => ({ seconds: 0.02, steps, rest });

  it("steps once round all players, with the cameras of all views where they are now", () => {
    const { layer, one, other, step } = crowd();
    other.position.set(1, 2, 3);
    step(now(1));
    const [[seconds, view, cameras]] = layer.step.mock.calls as [Parameters<People["step"]>];
    expect(layer.step).toHaveBeenCalledTimes(1);
    expect(seconds).toBe(STEP);
    expect(view.dentedPolice).toBe(2);
    expect(view.players.map(({ who, x, z }) => [who.id, x, z])).toEqual([
      [0, 0, 1],
      [1, 100, 1],
    ]);
    expect(cameras).toEqual([one, other]);
    expect(other.matrixWorld.elements.slice(12, 15)).toEqual([1, 2, 3]);
  });

  it("does nothing in a picture without a step, but fills the streets of a new layer", () => {
    const old = crowd();
    old.step(now(0));
    expect(old.layer.step).not.toHaveBeenCalled();
    const fresh = crowd({}, false);
    fresh.step(now(0));
    expect(fresh.layer.step.mock.calls[0]?.[0]).toBe(0);
  });

  it("shows each view how far the picture is after the step before", () => {
    const { layer, one, other, show } = crowd();
    other.position.set(1, 2, 3);
    show(now(1, STEP / 4), one);
    show(now(1, STEP / 4), other);
    const shown = { seconds: 0.02, share: 0.25 };
    expect(layer.show.mock.calls).toEqual([
      [{ ...shown, camera: one, clear: 0 }],
      [{ ...shown, camera: other, clear: 3 }],
    ]);
    expect(other.matrixWorld.elements.slice(12, 15)).toEqual([1, 2, 3]);
  });

  it("shows the last step itself in a scene of the tests", () => {
    const { layer, one, show } = crowd({ scenes: true });
    show(now(1, STEP / 4), one);
    expect(layer.show.mock.calls[0]?.[0].share).toBe(1);
  });

  it("waits while there is no layer", () => {
    const { layer, one, step, show } = crowd({ npcs: { now: undefined } });
    step(now(1));
    show(now(1), one);
    expect([layer.step.mock.calls, layer.show.mock.calls]).toEqual([[], []]);
  });
});
