// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: draws a view into its part of the canvas. The edges lie on whole pixels of the canvas, so two
 * views meet without a gap. three.js counts in units of the page, from the lower edge of the canvas.
 */
import { Vector2, type PerspectiveCamera, type WebGLRenderer } from "three";
import { WHOLE, type View } from "./view";

type Canvas = Pick<
  WebGLRenderer,
  | "getPixelRatio"
  | "getSize"
  | "getDrawingBufferSize"
  | "setViewport"
  | "setScissor"
  | "setScissorTest"
>;

/**
 * `work` draws for the camera of the view. Before that `fit` hears the height of the part in pixels and
 * the field of view in it, for the size of the particles. One view on the whole canvas sets nothing.
 */
export function createPort(renderer: Canvas, fit: (pixels: number, fov: number) => void) {
  const buffer = new Vector2();
  const size = new Vector2();
  return (
    { camera, rectangle: part }: Pick<View, "camera" | "rectangle">,
    work: (camera: PerspectiveCamera) => void,
  ) => {
    const { x: across, y: down } = renderer.getDrawingBufferSize(buffer);
    if (part === WHOLE) {
      fit(down, camera.fov);
      work(camera);
      return;
    }
    const ratio = renderer.getPixelRatio();
    const left = Math.round(part.left * across);
    const right = Math.round((part.left + part.width) * across);
    const top = Math.round(part.top * down);
    const bottom = Math.round((part.top + part.height) * down);
    const box = [left, down - bottom, right - left, bottom - top].map((value) => value / ratio) as [
      ...[x: number, y: number, width: number, height: number],
    ];
    renderer.setViewport(...box);
    renderer.setScissor(...box);
    renderer.setScissorTest(true);
    try {
      fit(bottom - top, camera.fov);
      work(camera);
    } finally {
      renderer.setScissorTest(false);
      renderer.getSize(size);
      renderer.setViewport(0, 0, size.x, size.y);
    }
  };
}
