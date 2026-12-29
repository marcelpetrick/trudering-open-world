// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-102: the thrown vehicle turns over once in the air, and the camera flies along: it stays on the
 * side where it was, goes back a little at the top and is behind the vehicle again at the landing.
 */
import { Vector3, type Camera, type Object3D } from "three";
import type { Play } from "../game/play";
import { placeOf, smooth, type Throw } from "./arc";

/** So much farther away and higher (m) is the camera at the top of the arc. */
const AWAY = 7;
const HIGHER = 2.5;
/** The vehicle leans so far to a side (radians), first to one and then to the other. */
const LEANS = 0.35;

export interface ViewGame {
  readonly play: Pick<Play, "vehicle" | "chase">;
  readonly camera: Camera;
  readonly groundAt: (x: number, z: number) => number;
  readonly calm: () => boolean;
}

export function createTossView({ play, camera, groundAt, calm }: ViewGame) {
  let tilted: Object3D | undefined;
  /** Where the camera was from the vehicle at the start of the throw. */
  let side: { readonly x: number; readonly y: number; readonly z: number } | undefined;
  const middle = new Vector3();
  const turned = new Vector3();

  function level() {
    if (!tilted) return;
    tilted.rotation.x = tilted.rotation.z = 0;
    tilted = undefined;
  }

  return {
    /** After the vehicle is in its place. `watched`: the player sits in it, so the camera goes too. */
    show(flying: Throw | undefined, watched: boolean) {
      const { root, spec } = play.vehicle;
      if (tilted !== root || !flying) level();
      if (!flying) {
        side = undefined;
        return;
      }
      const at = placeOf(flying);
      const round = Math.PI * at.share;
      tilted = root;
      root.rotation.order = "YXZ";
      // Nose up and over the tail, about its middle and not about its wheels.
      root.rotation.x = calm() ? 0 : -2 * Math.PI * smooth(at.share);
      root.rotation.z = calm() ? 0 : LEANS * Math.sin(2 * round);
      middle.set(0, spec.height / 2, 0);
      turned.copy(middle).applyEuler(root.rotation);
      root.position.set(at.x, at.y, at.z).add(middle).sub(turned);
      const { chase } = play;
      if (!watched || !chase) return;
      side ??= {
        x: chase.position.x - flying.from.x,
        y: Math.max(1, chase.position.y - flying.from.y),
        z: chase.position.z - flying.from.z,
      };
      const top = Math.sin(round) ** 2;
      const away = 1 + (AWAY * top) / Math.hypot(side.x, side.z);
      const [x, z] = [at.x + side.x * away, at.z + side.z * away];
      const position = { x, y: Math.max(at.y + side.y + HIGHER * top, groundAt(x, z) + 1), z };
      const lookAt = { x: at.x, y: at.y + spec.camera.target, z: at.z };
      // The camera behind the vehicle goes on from there after the landing.
      play.chase = { ...chase, position, lookAt };
      camera.position.set(position.x, position.y, position.z);
      camera.lookAt(lookAt.x, lookAt.y, lookAt.z);
    },
    end: level,
  };
}
