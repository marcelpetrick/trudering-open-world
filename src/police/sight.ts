// SPDX-License-Identifier: GPL-3.0-or-later
/** Whether a camera of the game sees a place, so that the police car (REQ-051) comes and goes unseen. */
import { Frustum, Matrix4, Sphere, type Camera } from "three";

/** A sphere around a car, with its middle this far above the ground, in metres. */
const CAR_RADIUS = 3;
const MIDDLE = 1;

/** `cameras`: those of all views (REQ-104), as the list is at each `refresh`. */
export function createSight(
  cameras: readonly Camera[],
  heightAt: (x: number, z: number) => number,
) {
  let frustums: readonly Frustum[] = [];
  const projection = new Matrix4();
  const probe = new Sphere(undefined, CAR_RADIUS);
  /** Takes over the views of the cameras now; call it once per frame. */
  function refresh() {
    frustums = cameras.map((camera) => {
      camera.updateMatrixWorld();
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      return new Frustum().setFromProjectionMatrix(projection);
    });
  }
  refresh();
  /** Houses in between do not count, so a hidden place may count as seen. */
  const canSee = (x: number, z: number): boolean => {
    probe.center.set(x, heightAt(x, z) + MIDDLE, z);
    return frustums.some((frustum) => frustum.intersectsSphere(probe));
  };
  return { refresh, canSee };
}
