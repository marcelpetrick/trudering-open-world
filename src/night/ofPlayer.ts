// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-075: what the lamps read from a player. */
import { currentMode } from "../game/mode";
import type { Player } from "../players/player";
import type { PlayerVehicle } from "./lamps";

/** `out`: the arrest scene takes the driver out of the vehicle. */
export const vehicleOf = ({ play }: Pick<Player, "play">, out: boolean): PlayerVehicle => ({
  ...{ root: play.vehicle.root, damage: play.session.damage },
  id: play.vehicle.spec.taken ?? play.vehicle.spec.id,
  // As the driver in the vehicle (src/game/driving.ts).
  driven: currentMode(play.mode) === "car" && play.session.wreck === undefined && !out,
  braking: play.car.drive?.braking ?? false,
});
