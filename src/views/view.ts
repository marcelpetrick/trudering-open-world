// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: one rectangle of the canvas with its camera and its display. It follows one player and only
 * reads them and the city. (`game.view` is something else: the values for the browser tests.)
 */
import type { PerspectiveCamera } from "three";
import type { Player } from "../players/player";

/** Shares of the canvas, 0 to 1, from its left and its upper edge. */
export interface Rectangle {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}
export const WHOLE: Rectangle = { left: 0, top: 0, width: 1, height: 1 };

export interface View {
  /** Whom it follows. */
  readonly player: Player;
  /** The camera of the world outside. */
  readonly camera: PerspectiveCamera;
  readonly rectangle: Rectangle;
  /** The box of its display in the page. */
  readonly page: HTMLElement;
}

/** The one view of a part that knows no second one yet, as `soloPlayer` in src/players/player.ts. */
export const soloView = ({ views }: { readonly views: readonly View[] }) => views[0] as View;
