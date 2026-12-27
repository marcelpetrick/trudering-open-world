// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-006, REQ-015, REQ-057: looking around and zooming, on foot and in the airplane: a drag and the
 * wheel on the picture, and what the touch layer makes of the fingers. In a vehicle the camera
 * follows by itself.
 */
import { turnPlaneCamera, zoomPlaneCamera } from "../plane/camera";
import type { LookDelta } from "../touch/core";
import { currentMode } from "./mode";
import { DRAG_RATE, orbitTurn, orbitZoom } from "./orbitCamera";
import type { Play } from "./play";

export function createPointer(
  canvas: Pick<HTMLCanvasElement, "addEventListener" | "setPointerCapture">,
  play: Pick<Play, "flight" | "mode" | "orbit">,
) {
  const looks = () => play.flight !== undefined || currentMode(play.mode) === "walk";
  /** Turns the view by yaw and pitch (rad). */
  function look({ yaw, pitch }: LookDelta) {
    if (play.flight) turnPlaneCamera(play.flight.view, yaw, pitch);
    else if (looks()) play.orbit = orbitTurn(play.orbit, yaw, pitch);
  }
  /** Zooms in units of the wheel; a negative number zooms in. */
  function zoom(delta: number) {
    if (play.flight) zoomPlaneCamera(play.flight.view, delta);
    else if (looks()) play.orbit = orbitZoom(play.orbit, delta);
  }

  let drag: { id: number; x: number; y: number } | undefined;
  canvas.addEventListener("pointerdown", (event) => {
    if (!looks() || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    look({ yaw: (drag.x - x) * DRAG_RATE, pitch: (y - drag.y) * DRAG_RATE });
    drag = { id: event.pointerId, x, y };
  });
  const endDrag = () => {
    drag = undefined;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (!looks()) return;
      event.preventDefault();
      zoom(event.deltaY);
    },
    { passive: false },
  );
  return { look, zoom };
}
