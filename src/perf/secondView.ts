// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: a second view of the same player for the scenes of the tests, below the first one. main.ts
 * takes it only in the scene-test build, so the game that ships has none of it.
 */
import type { View } from "../views/view";
import type { Views } from "../views/list";

/** Opens the second view, or moves its camera; without a look it goes, and the first has the canvas. */
export function createSecondView(views: Pick<Views, "all" | "join" | "leave">) {
  let second: View | undefined;
  return (look?: SceneCamera) => {
    if (look) {
      const [first] = views.all as [View];
      second ??= views.join(first);
      const { position } = second.camera;
      position.copy(look.eye);
      second.camera.lookAt(look.target.x, look.target.y, look.target.z);
    } else if (second) {
      views.leave(second);
      second = undefined;
    }
  };
}
