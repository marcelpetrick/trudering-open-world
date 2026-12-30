// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: the arches of the course in the city, and the arrow of each racer in their own picture. */
import type { Object3D } from "three";
import type { Person } from "../../../players/open";
import type { View } from "../../../views/view";
import { archMaterials, buildArches } from "./arches";
import { arrowLayer, arrowMaterials, createArrow } from "./arrow";
import type { ArchPlace } from "./contract";

export interface SceneHost {
  readonly gates: readonly ArchPlace[];
  readonly groundAt: (x: number, z: number) => number;
  /** Adds a group once its shaders are built. */
  readonly join: (group: Object3D) => () => void;
  readonly night: () => boolean;
}

/** The arrow of a walker counts from here (m), a little below the top of the head: all of it is in the half. */
const FIGURE = 1.4;

/** The top of the vehicle that somebody sits in, or the head of who walks. */
export function roofOf({ play, walkerFrame }: Pick<Person, "play" | "walkerFrame">) {
  if (play.mode.ground === "walk")
    return { x: walkerFrame.x, y: walkerFrame.y + FIGURE, z: walkerFrame.z };
  const { root } = play.vehicle;
  const { x, y, z } = root.position;
  return { x, y: y + play.vehicle.spec.height, z };
}

export function openScene({ gates, groundAt, join, night }: SceneHost) {
  const arches = buildArches(gates, groundAt, archMaterials());
  const materials = arrowMaterials();
  const arrows = [0, 1].map((racer) => createArrow(racer, materials));
  arches.group.add(...arrows.map(({ group }) => group));
  join(arches.group);
  return {
    /** The lamps of the arches: the next gate of each racer. */
    light(next: readonly (number | undefined)[]) {
      arches.show(next);
    },
    /** Once for each picture of a view: the arrow of its racer to their next gate. */
    point(at: number, person: Person, { camera }: View, next: number | undefined) {
      camera.layers.enable(arrowLayer(at));
      const aim = next === undefined ? undefined : arches.aimOf(next);
      arrows[at]?.point(roofOf(person), aim, camera, night());
    },
  };
}
export type RaceScene = ReturnType<typeof openScene>;
