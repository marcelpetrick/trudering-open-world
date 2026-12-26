// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073, REQ-080: the place of the people and the traffic in the scene. After an error the guard
 * takes the layer out and makes a new one. That one joins the scene when its shaders are built, so that
 * its first picture does not stop the game. The people move and stand in the way already, so they are
 * unseen for a second at most.
 */
import type { Object3D } from "three";

interface Layer {
  readonly object3d: Object3D;
  /** Frees what the graphics card holds for it. */
  dispose(): void;
}

/** So long at most a new layer waits for its shaders (ms). */
export const MOST_WAIT = 1000;

/** `build` makes the shaders of a layer ready. The layer comes in also when that fails. */
export function createLayerPlace<T extends Layer>(
  scene: Pick<Object3D, "add" | "remove">,
  build: (group: T["object3d"]) => Promise<unknown>,
) {
  let now: T | undefined;
  let first = true;
  return {
    /** The first layer joins at once: the start of the game builds the shaders of the whole scene. */
    put(layer: T) {
      now = layer;
      const join = () => {
        // The guard may have taken it away in the meantime.
        if (now === layer) scene.add(layer.object3d);
      };
      if (first) join();
      else {
        const enough = new Promise((done) => setTimeout(done, MOST_WAIT));
        void Promise.race([build(layer.object3d), enough]).then(join, join);
      }
      first = false;
    },
    /** Takes the layer out, also one that has not joined yet, and frees it. */
    clear() {
      const before = now;
      now = undefined;
      if (!before) return;
      scene.remove(before.object3d);
      before.dispose();
    },
  };
}
