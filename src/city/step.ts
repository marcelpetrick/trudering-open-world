// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: one step of the city. It runs once for everybody, however many play: the streets, the people
 * and the traffic get the list of the players and know none of them by name. Where a part can follow one
 * player only, it takes the one who is nearest to what it shows.
 */
import type { Camera } from "three";
import { onFoot } from "../game/playerPlace";
import type { PeopleScene } from "../npc/scene";
import type { NpcView } from "../npc/simulation";
import { PICNIC_HALF_SIZE } from "../picnic/placement";
import { nearestPlayer, type Player } from "../players/player";
import { VIEW } from "../police/arrestView";
import type { createPoliceModel } from "../police/model";
import type { PoliceScene } from "../police/scene";
import type { installStreetSigns } from "../signs/wire";
import type { StreetLife } from "../street";
import type { Breakables } from "../street/breakables";

/** So high above the ground (m) a thrown vehicle is over everybody (REQ-102). */
const OVER_HEADS = 4;

type Signs = Awaited<ReturnType<typeof installStreetSigns>>;

export interface StreetsNow {
  readonly players: readonly Player[];
  /** The place of the camera. */
  readonly eye: Parameters<Signs["update"]>[0];
  /** The simulated seconds, and the clock of the lights (ms), which a scene turns by hand. */
  readonly seconds: number;
  readonly now: number;
  /** The clock of the browser (ms). */
  readonly clock: number;
}

/** The posts with the names of the streets, and the lights at the junctions. */
export function stepStreets(
  { signs, streetLife }: { signs: Pick<Signs, "update">; streetLife: StreetLights | undefined },
  { players, eye, seconds, now, clock }: StreetsNow,
) {
  const { mode, walker, car, flight } = nearestPlayer(players, eye).play;
  signs.update(eye, mode.ground, walker, car, flight?.plane, clock);
  streetLife?.update(seconds, now);
}
type StreetLights = Pick<StreetLife, "update">;

export interface PeopleCity {
  readonly npcs: Pick<PeopleScene, "now">;
  readonly breakables: Pick<Breakables, "lying">;
  readonly police: Pick<PoliceScene, "patrol" | "films">;
  readonly policeModel: Pick<ReturnType<typeof createPoliceModel>, "ownShapes"> | undefined;
  /** The horns of the traffic go with their cars (REQ-078). */
  readonly moveHorns: () => void;
}

export interface PeopleNow {
  readonly seconds: number;
  readonly players: readonly Player[];
  /** The place that the people and the traffic follow. */
  readonly focus: { readonly x: number; readonly z: number };
  /** Whom they see in the arrest scene. */
  readonly cast: ReturnType<PoliceScene["show"]>;
  readonly camera: Camera;
}

/** The people and the traffic: the last of all that moves, as they make way for everybody. */
export function stepPeople(
  { npcs, breakables, police, policeModel, moveHorns }: PeopleCity,
  { seconds, players, focus, cast, camera }: PeopleNow,
) {
  const npc = npcs.now;
  if (!npc) return;
  camera.updateMatrixWorld();
  const player = nearestPlayer(players, focus);
  const { picnic, toss, walker, car, vehicle } = player.play;
  const view: NpcView = {
    x: focus.x,
    z: focus.z,
    walker: onFoot(player.place()) ? walker : undefined,
    // High in the air it is in nobody's way (REQ-102).
    car: (toss?.vehicle?.height ?? 0) > OVER_HEADS ? undefined : car,
    vehicle: vehicle.spec,
    police: police.patrol && [...police.patrol.boxes, ...cast],
    dentedPolice: policeModel?.ownShapes,
    lying: breakables.lying(),
    picnic: picnic.phase === "idle" ? undefined : blanket(picnic.site),
  };
  npc.update(seconds, view, camera, police.films ? VIEW.clear : 0);
  moveHorns();
}

const blanket = ({ x, z, yaw }: { x: number; z: number; yaw: number }) => {
  return { x, z, yaw, halfSize: PICNIC_HALF_SIZE };
};
