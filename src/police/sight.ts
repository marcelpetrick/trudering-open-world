// SPDX-License-Identifier: GPL-3.0-or-later
/** Whether the camera sees a place, so that the police car (REQ-051) comes and goes unseen. */
import { Frustum, Matrix4, Sphere, type Camera } from "three";

/** A sphere around a car, with its middle this far above the ground, in metres. */
const CAR_RADIUS = 3;
const MIDDLE = 1;

export function createSight(camera: Camera, heightAt: (x: number, z: number) => number) {
  const frustum = new Frustum();
  const projection = new Matrix4();
  const probe = new Sphere(undefined, CAR_RADIUS);
  /** Takes over the view of the camera now; call it once per frame. */
  function refresh() {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  }
  refresh();
  /** Houses in between do not count, so a hidden place may count as seen. */
  const canSee = (x: number, z: number): boolean => {
    probe.center.set(x, heightAt(x, z) + MIDDLE, z);
    return frustum.intersectsSphere(probe);
  };
  return { refresh, canSee };
}
