// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: one rectangle of the canvas with its camera and its display. It follows one player and only
 * reads them and the city. (`game.view` is something else: the values for the browser tests.)
 *
 * THE RULE for each part that chooses by the camera what is drawn, and that keeps its choice for the
 * next picture. A picture draws one view after the other. So a part with one memory for "the camera"
 * loses it with each view, and works and uploads everything anew, twice for each picture. Do one of
 * these:
 *
 * 1. One memory for each view, when the choice depends on what this camera sees or did before. The
 *    street does it (`Sight` in src/street/packing.ts). Keep the memory in a WeakMap by the camera of
 *    the view: it goes with the view, and nobody has to clear it.
 * 2. One choice for all views, when only the distance counts. Take the cameras of all views at once
 *    (`cameras` in list.ts, nearest() in src/look/eyes.ts). The street signs, the tiles, the trees and
 *    the houses do it.
 *
 * A buffer that all views share is no memory of a view. What it holds stands beside it, once:
 * `slots` in packing.ts, `shown` in src/signs/index.ts, `centre` in src/look/sunCasters.ts. Fill it
 * when it is drawn for this view and only where it differs. What only a cached map reads is chosen
 * when the map is drawn. What is the same for all views, as a wheel that turns, runs once for each
 * picture. After a lost graphics context three.js sends the whole buffer again, so what stands beside
 * it stays true (REQ-080). What a view owns on the graphics card leaves it in `changed` of list.ts, as
 * its shadow maps do.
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
