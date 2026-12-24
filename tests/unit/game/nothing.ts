// SPDX-License-Identifier: GPL-3.0-or-later
import { redHatchback } from "../../../src/car/spec";
import type { BodySources } from "../../../src/game/bodies";
import { IDLE_PICNIC } from "../../../src/picnic/state";

/** A world without bodies; the own vehicle is far away and the player at (0, 0). */
export const NOTHING: BodySources = {
  ...{ traffic: () => [], wrecks: () => [], parked: () => [], police: () => [], people: () => [] },
  vehicle: () => ({ car: { x: 500, z: 500, heading: 0, speed: 0 }, spec: redHatchback }),
  walker: () => ({ x: 0, z: 0 }),
  picnic: () => IDLE_PICNIC,
};
