// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: whose vehicle it is. A vehicle belongs to a player while they sit in it. The one that they
 * keep (`play.keeps`, the car of the start in a race) is theirs also when it stands empty or burnt.
 * Nothing is stored for a vehicle, so no way out of it can leave an old owner behind.
 */
import type { VehicleModel } from "../car/vehicleModel";
import type { Player } from "./player";

/** The owner among the players; undefined for a vehicle that anybody may take. */
export const ownerOf = (players: readonly Player[], vehicle: VehicleModel): Player | undefined =>
  players.find(({ play }) => play.keeps === vehicle) ??
  players.find((player) => player.play.vehicle === vehicle && player.place().state === "car");

/** Whether a player may get into a vehicle: it is theirs or nobody's. */
export function mayTake(
  players: readonly Player[],
  vehicle: VehicleModel,
  player: Pick<Player, "play">,
) {
  const owner = ownerOf(players, vehicle);
  return owner === undefined || owner === player;
}
