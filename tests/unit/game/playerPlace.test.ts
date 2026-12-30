// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: one answer to where the player is, and whether they walk, drive or fly.
import { describe, expect, it } from "vitest";
import {
  onFoot,
  earPoint,
  playerEar,
  playerPlace,
  type PlayerSources,
} from "../../../src/game/playerPlace";
import { createNpcSimulation } from "../../../src/npc/simulation";
import { graphOf, lane } from "../npc/fixtures";
import { alone } from "../npc/alone";

const walker = { x: 1, z: 2, heading: 0.5, speed: 1.4 };
const car = { x: 30, z: -40, heading: -1, speed: -3 };
const pogo = { x: 4, y: 12, z: 5, heading: 0.2, vx: 3, vz: -4 };
const plane = { x: -7, y: 60, z: 9, heading: Math.PI / 2, vx: 20, vz: 5 };

/** On foot, unless the changes say something else. The ground rises to the east. */
const at = (changes: Partial<PlayerSources> = {}) =>
  playerPlace({
    ground: "walk",
    walker,
    car,
    pogo: undefined,
    seated: false,
    plane: undefined,
    groundAt: (x) => 10 + x / 4,
    ...changes,
  });

describe("where the player is", () => {
  it("is the walker on foot", () => {
    expect(at()).toEqual({ state: "foot", ...walker, height: 0 });
  });

  it("is the pogo stick, with the height of the jump and the speed over the ground", () => {
    const { x, z, heading } = pogo;
    expect(at({ pogo })).toEqual({ state: "pogo", x, z, heading, speed: 5, height: 1 });
  });

  it("is the walker at the picnic", () => {
    expect(at({ seated: true })).toEqual({ state: "picnic", ...walker, height: 0 });
  });

  it("is the figure under the parachute, high up and not on foot (REQ-071)", () => {
    const chute = { x: 8, y: 32, z: 1, heading: 2 };
    const place = at({ chute });
    expect(place).toEqual({ state: "chute", x: 8, z: 1, heading: 2, speed: 0, height: 20 });
    expect(onFoot(place)).toBe(false);
    expect(playerEar(place)).toEqual({ x: 8, z: 1, height: 20 });
  });

  it("is behind the door in a house: nobody meets them, and sounds come through the walls (REQ-065)", () => {
    const inside = at({ inside: true });
    expect(inside).toEqual({ state: "inside", ...walker, speed: 0, height: 0 });
    expect(onFoot(inside)).toBe(false);
    expect(playerEar(inside)).toEqual({ x: 1, z: 2, height: 60 });
  });

  it("is the vehicle while driving, with its signed speed", () => {
    expect(at({ ground: "car" })).toEqual({ state: "car", ...car, height: 0 });
  });

  it("is the airplane in the air, whatever waits on the ground", () => {
    const place = {
      state: "plane",
      x: -7,
      z: 9,
      heading: Math.PI / 2,
      speed: expect.closeTo(20, 9) as number,
      height: 51.75,
    };
    expect(at({ plane })).toEqual(place);
    expect(at({ plane, pogo })).toEqual(place);
    expect(at({ plane, seated: true })).toEqual(place);
    expect(at({ plane, ground: "car" })).toEqual(place);
  });

  it("counts only the speed along the nose of the airplane", () => {
    const heading = 0.6;
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    // 12 m/s ahead and 5 m/s to the side.
    const flying = { ...plane, heading, vx: 12 * sin + 5 * cos, vz: 12 * cos - 5 * sin };
    expect(at({ plane: flying }).speed).toBeCloseTo(12, 9);
  });

  it("gives the airplane a speed below 0 when it flies backwards, as for the car", () => {
    expect(at({ plane: { ...plane, vx: -8, vz: 0 } }).speed).toBeCloseTo(-8, 9);
  });
});

describe("on foot", () => {
  it("holds for walking, bouncing and sitting, not in the car or in the airplane", () => {
    const places = [at(), at({ pogo }), at({ seated: true }), at({ ground: "car" }), at({ plane })];
    expect(places.map((place) => [place.state, onFoot(place)])).toEqual([
      ["foot", true],
      ["pogo", true],
      ["picnic", true],
      ["car", false],
      ["plane", false],
    ]);
  });

  it("the traffic honks at a player on the lane, and drives on over the place of a take-off", () => {
    const street = graphOf([
      lane(
        [
          [0, 0],
          [0, -400],
        ],
        30,
        [],
        { to: 0 },
      ),
    ]);
    /** What a car does in 20 s that comes to the walker on its lane. */
    const reactions = (sources: Partial<PlayerSources>) => {
      const npc = createNpcSimulation(street, {
        seed: 4,
        carRing: { min: 20, max: 150, despawn: 400, target: 1 },
        pedestrianRing: { min: 20, max: 100, despawn: 200, target: 0 },
      });
      const standing = { x: 0, z: -130, heading: 0, speed: 0 };
      const player = at({ walker: standing, ...sources });
      const view = { x: 0, z: -130, walker: onFoot(player) ? standing : undefined };
      npc.step(1 / 60, alone(view));
      const [coming] = npc.cars;
      if (!coming) throw new Error("no car");
      Object.assign(coming, { lane: 0, s: 60, speed: 8, route: [] });
      let far = 0;
      for (let i = 0; i < 20 * 60; i++) {
        npc.step(1 / 60, alone(view));
        if (npc.cars.includes(coming)) far = Math.max(far, coming.s);
      }
      const honks = npc.events.filter(({ kind, id }) => kind === "honk" && id === coming.id);
      return { honks: honks.length, passed: far > 140 };
    };
    expect(reactions({})).toEqual({ honks: 1, passed: false });
    expect(reactions({ plane })).toEqual({ honks: 0, passed: true });
  });
});

describe("the ear of the player", () => {
  it("is at their place, and in the airplane as high as it flies", () => {
    expect(playerEar(at())).toEqual({ x: 1, z: 2, height: 0 });
    // A jump on the pogo stick makes no difference to the sounds.
    expect(playerEar(at({ pogo }))).toEqual({ x: 4, z: 5, height: 0 });
    expect(playerEar(at({ ground: "car" }))).toEqual({ x: 30, z: -40, height: 0 });
    expect(playerEar(at({ plane }))).toEqual({ x: -7, z: 9, height: 51.75 });
  });

  it("is a place above the ground of the world (REQ-045)", () => {
    const groundAt = (x: number) => 10 + x / 4;
    expect(earPoint(at(), groundAt)).toEqual({ x: 1, y: 10.25, z: 2 });
    expect(earPoint(at({ plane }), groundAt)).toEqual({ x: -7, y: 60, z: 9 });
  });
});
