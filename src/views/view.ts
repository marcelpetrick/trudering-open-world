// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: one rectangle of the canvas with its camera and its display. It follows one player and only
 * reads them and the city. (`game.view` is something else: the values for the browser tests.)
 */
import type { PerspectiveCamera, Vector3Like } from "three";
import type { Player } from "../players/player";

/** Shares of the canvas, 0 to 1, from its left and its upper edge. */
export interface Rectangle {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}
export const WHOLE: Rectangle = { left: 0, top: 0, width: 1, height: 1 };
/** Parts of the canvas for so many views, from the top down: each one is as wide as the canvas. */
export const stacked = (count: number): readonly Rectangle[] =>
  count === 1
    ? [WHOLE]
    : Array.from({ length: count }, (_, i) => ({
        ...WHOLE,
        ...{ top: i / count, height: 1 / count },
      }));

export interface View {
  /** Whom it follows. */
  readonly player: Player;
  /** The camera of the world outside. */
  readonly camera: PerspectiveCamera;
  readonly rectangle: Rectangle;
  /** The box of its display in the page. */
  readonly page: HTMLElement;
  /** Its field of view as on the whole canvas (degrees, from top to bottom). */
  readonly setFov: (fov: number) => void;
  /** Moves its camera by this (m) for one picture; `steady` takes it back. */
  readonly shake: (by: Vector3Like | undefined) => void;
  readonly steady: () => void;
}

/** The one view of a part that knows no second one yet, as `soloPlayer` in src/players/player.ts. */
export const soloView = ({ views }: { readonly views: readonly View[] }) => views[0] as View;
