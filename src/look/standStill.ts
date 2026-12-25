// SPDX-License-Identifier: GPL-3.0-or-later
import type { Object3D } from "three";

/**
 * Tells three.js that an object and all its parts never move again. Otherwise it works out the
 * place of each of them in every picture (REQ-073). Call it when they stand where they belong.
 */
export function standStill(object: Object3D): void {
  object.updateWorldMatrix(true, true);
  object.traverse((part) => {
    part.matrixAutoUpdate = false;
    part.matrixWorldAutoUpdate = false;
  });
}
