// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104, REQ-026: one step of the streets for everybody at the keyboard.
import { describe, expect, it, vi } from "vitest";
import { redHatchback, tank } from "../../../src/car/spec";
import { stepStreets } from "../../../src/city/step";
import { fakePlayer } from "../game/players";

/** Somebody at (x, 0) with a walker and a car of their own. */
function person(id: number, x: number, more: object = {}, state = "foot") {
  const play = {
    ...{ walker: { name: `walker ${id}` }, car: { name: `car ${id}` }, picnic: { phase: "idle" } },
    ...{ vehicle: { spec: id === 0 ? redHatchback : tank }, mode: { ground: "walk" } },
    ...more,
  };
  return fakePlayer(id, { place: () => ({ state, x, z: 0 }), play });
}

describe("the step of the streets", () => {
  const eye = { x: 0, y: 2, z: 0 };
  const now = { eye, seconds: 12, now: 3400, clock: 99 };
  it("shows the name of the street of the player nearest to the eye, and the lights", () => {
    const signs = { update: vi.fn() };
    const streetLife = { update: vi.fn() };
    const flying = person(1, 1, { flight: { plane: "plane 1" } });
    stepStreets({ signs, streetLife }, { ...now, players: [person(0, 9), flying] });
    expect(signs.update.mock.calls).toEqual([
      [eye, "walk", { name: "walker 1" }, { name: "car 1" }, "plane 1", 99],
    ]);
    expect(streetLife.update.mock.calls).toEqual([[12, 3400]]);
  });

  it("has the names without the street life, and no plane on the ground", () => {
    const signs = { update: vi.fn() };
    stepStreets({ signs, streetLife: undefined }, { ...now, players: [person(0, 9)] });
    expect(signs.update.mock.calls[0]?.[4]).toBeUndefined();
  });
});
