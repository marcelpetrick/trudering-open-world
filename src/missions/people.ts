// SPDX-License-Identifier: GPL-3.0-or-later
// The pedestrians who can ask the player for help (REQ-050).
import type { WalkGraph } from "../npc/graph";
import {
  pedestrianPose,
  pedestrianState,
  type Pedestrian,
  type PedestrianState,
} from "../npc/pedestrians";
import type { Person } from "./director";

/** Who jumps aside, shakes off water or paint, or scolds the player asks nobody. */
const BUSY: readonly PedestrianState[] = ["flee", "splashed", "scold"];

/** Where everyone is now. */
export function peopleNow(walk: WalkGraph, pedestrians: readonly Pedestrian[]): Person[] {
  return pedestrians.map((person) => {
    const { x, z } = pedestrianPose(walk, person);
    return { id: person.id, x, z, busy: BUSY.includes(pedestrianState(walk, person)) };
  });
}
