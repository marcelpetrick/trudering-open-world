// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: what the lamps read from a player.
import { Object3D } from "three";
import { expect, it } from "vitest";
import { vehicleOf } from "../../../src/night/ofPlayer";
import { fakePlayer } from "../game/players";

const root = new Object3D();
const damage = { health: 80 };
const of = (parts: object = {}, out = false) => {
  const play = {
    ...{ vehicle: { root, spec: { id: "bus" } }, session: { damage }, car: {} },
    ...{ mode: { ground: "car", flying: false }, ...parts },
  };
  return vehicleOf(fakePlayer(0, { play }), out);
};

it("is the vehicle with its damage, and a taken car by its type", () => {
  expect(of()).toEqual({ root, damage, id: "bus", driven: true, braking: false });
  expect(of({ vehicle: { root, spec: { id: "hatchback", taken: 3 } } }).id).toBe(3);
});

it("is driven only by a player who sits in it, while it is whole and nobody arrests them", () => {
  expect(of({ mode: { ground: "walk", flying: false } }).driven).toBe(false);
  expect(of({ mode: { ground: "car", flying: true } }).driven).toBe(false);
  expect(of({ session: { damage, wreck: {} } }).driven).toBe(false);
  expect(of({}, true).driven).toBe(false);
});

it("brakes as its driver does", () => {
  expect(of({ car: { drive: { braking: true } } }).braking).toBe(true);
  expect(of({ car: { drive: { braking: false } } }).braking).toBe(false);
});
