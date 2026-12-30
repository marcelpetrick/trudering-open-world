// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the people and the traffic in the frame. They live once for the whole city, round all
 * players, in fixed steps of 1/60 s; each view then draws them where they are between two steps.
 */
import type { Camera } from "three";
import type { PlayerMoment } from "../game/frame";
import { onFoot } from "../game/playerPlace";
import { STEP } from "../game/walker";
import type { CityPlayer, NpcView } from "../npc";
import type { PeopleScene } from "../npc/scene";
import { PICNIC_HALF_SIZE } from "../picnic/placement";
import type { Player } from "../players/player";

/** A vehicle that flies higher than this (m) is in nobody's way (REQ-102). */
const OVER_HEADS = 4;

type XZ = Readonly<{ x: number; z: number }>;
type Passed = Pick<PlayerMoment, "seconds" | "steps" | "rest">;

export interface CrowdOptions {
  readonly npcs: Pick<PeopleScene, "now">;
  readonly players: readonly Player[];
  readonly cameras: () => readonly Camera[];
  /** What a player looks at: themselves, or the place of a camera that flies alone. */
  readonly focus: (player: Player) => XZ;
  /** What else is in the streets now. */
  readonly streets: () => Pick<NpcView, "police" | "dentedPolice" | "lying">;
  /** Nobody within so many metres of a camera is drawn (REQ-061). */
  readonly clear: (camera: Camera) => number;
  /** The scenes of the tests show the last step itself. */
  readonly scenes: boolean;
}

/** What the people and the drivers see of a player. */
export function cityPlayer(player: Player, { x, z }: XZ): CityPlayer {
  const { play } = player;
  const { picnic } = play;
  return {
    // Only the number: events and people keep it, and the tests read them as plain values.
    ...{ who: { id: player.id }, x, z },
    walker: onFoot(player.place()) ? play.walker : undefined,
    car: (play.toss?.vehicle?.height ?? 0) > OVER_HEADS ? undefined : play.car,
    vehicle: play.vehicle.spec,
    picnic:
      picnic.phase === "idle"
        ? undefined
        : {
            ...{ x: picnic.site.x, z: picnic.site.z, yaw: picnic.site.yaw },
            halfSize: PICNIC_HALF_SIZE,
          },
  };
}

export function createCrowd(options: CrowdOptions) {
  const { npcs, players, cameras, focus, streets, clear, scenes } = options;
  return {
    /** One step. Without one it only fills the streets of a layer that is new. */
    step({ steps }: Passed) {
      const npc = npcs.now;
      if (!npc || (steps === 0 && npc.begun)) return;
      const all = cameras();
      for (const camera of all) camera.updateMatrixWorld();
      const around = players.map((player) => cityPlayer(player, focus(player)));
      npc.step(steps * STEP, { ...streets(), players: around }, all);
    },
    /** Puts everybody where this camera sees them. */
    show({ seconds, rest }: Passed, camera: Camera) {
      camera.updateMatrixWorld();
      npcs.now?.show({ camera, seconds, share: scenes ? 1 : rest / STEP, clear: clear(camera) });
    },
  };
}
