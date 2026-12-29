// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-098: the siren and the blue lights of the police car that the player drives. */
import type { VehicleModel } from "./vehicleModel";

type Siren = Pick<VehicleModel, "siren">;

/** The horn key switches it; false for a vehicle without one, which honks. */
export function pressSiren({ siren }: Siren): boolean {
  if (!siren) return false;
  siren.on = !siren.on;
  return true;
}

/** Tells in each step whether it sounds. It ends when nobody drives the car any more. */
export function sirenSounds({ siren }: Siren, driven: boolean): boolean {
  if (siren && !driven) siren.on = false;
  return siren?.on === true;
}
