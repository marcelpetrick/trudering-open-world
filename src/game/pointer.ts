// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-006, REQ-015, REQ-057, REQ-061: looking around, and zooming on foot and in the airplane: a drag
 * and the wheel on the picture, and what the touch layer makes of the fingers. In a vehicle the
 * camera follows by itself; a drag turns it round the vehicle for a while (src/car/look.ts).
 */
import { restLook, turnLook } from "../car/look";
import { turnPlaneCamera, zoomPlaneCamera } from "../plane/camera";
import type { LookDelta } from "../touch/core";
import { currentMode } from "./mode";
import { DRAG_RATE, orbitTurn, orbitZoom } from "./orbitCamera";
import type { Play } from "./play";

export function createPointer(
  canvas: Pick<HTMLCanvasElement, "addEventListener" | "setPointerCapture">,
  play: Pick<Play, "chase" | "flight" | "mode" | "orbit">,
) {
  const zooms = () => play.flight !== undefined || currentMode(play.mode) === "walk";
  const looks = () => zooms() || currentMode(play.mode) === "car";
  /** Turns the view by yaw and pitch (rad). */
  function look({ yaw, pitch }: LookDelta) {
    if (play.flight) turnPlaneCamera(play.flight.view, yaw, pitch);
    else if (zooms()) play.orbit = orbitTurn(play.orbit, yaw, pitch);
    else if (play.chase)
      play.chase = { ...play.chase, look: turnLook(play.chase.look, yaw, pitch) };
  }
  /** The drag is over: the view round the vehicle may swing back. */
  function rest() {
    if (play.chase?.look) play.chase = { ...play.chase, look: restLook(play.chase.look) };
  }
  /** Zooms in units of the wheel; a negative number zooms in. */
  function zoom(delta: number) {
    if (play.flight) zoomPlaneCamera(play.flight.view, delta);
    else if (zooms()) play.orbit = orbitZoom(play.orbit, delta);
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
  /** Also when the window loses the focus or a dialog opens: then no pointerup may come. */
  const endDrag = () => {
    drag = undefined;
    rest();
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (!zooms()) return;
      event.preventDefault();
      zoom(event.deltaY);
    },
    { passive: false },
  );
  return { look, rest, zoom, stop: endDrag };
}
