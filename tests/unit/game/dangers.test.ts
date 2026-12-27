// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-045: the part of `Game` that tells what an animal runs away from.
import { expect, it } from "vitest";
import type { Body } from "../../../src/game/bodies";
import { dangersOf, LOW } from "../../../src/game/dangers";
import type { PlayerPlace, PlayerState } from "../../../src/game/playerPlace";
import { RUN_SPEED, WALK_SPEED } from "../../../src/game/walker";

const EAST = Math.PI / 2;
const player = (state: PlayerState, more: Partial<PlayerPlace> = {}): PlayerPlace => ({
  ...{ state, x: 3, z: 4, heading: EAST, speed: 0, height: 0 },
  ...more,
});
const kinds = (place: PlayerPlace) => dangersOf(place, []).map(({ kind }) => kind);

it("tells somebody who walks from somebody who runs or bounces", () => {
  expect(kinds(player("foot"))).toEqual(["walker"]);
  expect(kinds(player("foot", { speed: WALK_SPEED }))).toEqual(["walker"]);
  expect(kinds(player("foot", { speed: RUN_SPEED }))).toEqual(["runner"]);
  expect(kinds(player("picnic"))).toEqual(["walker"]);
  expect(kinds(player("pogo"))).toEqual(["runner"]);
});

it("hears the airplane and the parachute only when they are low", () => {
  for (const state of ["plane", "chute"] as const) {
    expect(kinds(player(state, { height: LOW - 0.1 }))).toEqual(["noise"]);
    expect(kinds(player(state, { height: LOW }))).toEqual([]);
  }
});

it("does not count a player in a house, or one in a vehicle twice", () => {
  expect(kinds(player("inside"))).toEqual([]);
  expect(kinds(player("car", { speed: 10 }))).toEqual([]);
});

it("gives the place and the way of the player", () => {
  const [walker] = dangersOf(player("foot", { speed: 1 }), []);
  expect(walker).toMatchObject({ x: 3, z: 4 });
  expect(walker?.vx).toBeCloseTo(1, 12);
  expect(walker?.vz).toBeCloseTo(0, 12);
});

it("gives each vehicle with its box, along its nose or along its slide", () => {
  const car: Body = { x: 1, z: 2, heading: EAST, speed: -5, halfLength: 2, halfWidth: 1 };
  const [backwards, thrown] = dangersOf(player("inside"), [car, { ...car, vx: 0, vz: 7 }]);
  expect(backwards).toMatchObject({ kind: "vehicle", x: 1, z: 2 });
  expect(backwards?.box).toBe(car);
  expect(backwards?.vx).toBeCloseTo(-5, 12);
  expect(backwards?.vz).toBeCloseTo(0, 12);
  expect(thrown).toMatchObject({ kind: "vehicle", vx: 0, vz: 7 });
});
