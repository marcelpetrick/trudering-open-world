// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: whose vehicle it is: that of the player in it, and the one that a player keeps.
import { describe, expect, it } from "vitest";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { mayTake, ownerOf } from "../../../src/players/owner";
import { fakePlayer } from "../game/players";

const vehicle = (name: string) => ({ name }) as unknown as VehicleModel;
function person(id: number, own: VehicleModel, keeps?: VehicleModel) {
  const now = { state: "car" };
  const play = { vehicle: own, keeps };
  return { now, play, player: fakePlayer(id, { play, place: () => now }) };
}

describe("REQ-104 the owner of a vehicle", () => {
  it("is who sits in it, and nobody once they are out", () => {
    const [car, bus] = [vehicle("car"), vehicle("bus")];
    const [red, blue] = [person(0, car), person(1, bus)];
    const players = [red.player, blue.player];
    expect([ownerOf(players, car), ownerOf(players, bus)]).toEqual(players);
    expect(mayTake(players, car, red.player)).toBe(true);
    expect(mayTake(players, car, blue.player)).toBe(false);
    red.now.state = "foot";
    expect(ownerOf(players, car)).toBeUndefined();
    expect(mayTake(players, car, blue.player)).toBe(true);
  });

  it("stays who keeps it, on foot and in another vehicle", () => {
    const [start, taken] = [vehicle("start"), vehicle("taken")];
    const [red, blue] = [person(0, start, start), person(1, vehicle("other"))];
    const players = [blue.player, red.player];
    red.now.state = "foot";
    expect(ownerOf(players, start)).toBe(red.player);
    red.now.state = "car";
    red.play.vehicle = taken;
    expect([ownerOf(players, start), ownerOf(players, taken)]).toEqual([red.player, red.player]);
    expect([mayTake(players, start, red.player), mayTake(players, start, blue.player)]).toEqual([
      ...[true, false],
    ]);
  });

  it("is nobody for a vehicle of the street", () => {
    const { player } = person(0, vehicle("car"));
    expect(ownerOf([player], vehicle("parked"))).toBeUndefined();
  });
});
