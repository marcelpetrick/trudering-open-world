// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the views of the game, and which part of the canvas each of them has. With two of them the
 * canvas is cut across: each view is as wide as before and half as high, so nobody sees less to the
 * side. The camera of the first view is there before anybody has joined, for the picture of the start.
 */
import { MathUtils, PerspectiveCamera, Vector3, type Camera, type Vector3Like } from "three";
import type { Player } from "../players/player";
import { WHOLE, stacked, type Rectangle, type View } from "./view";

/**
 * The field of view (degrees, from top to bottom) in a part of the canvas, of a lens that has `fov` on
 * the whole one: as wide as there, and less high.
 */
export function fovIn(fov: number, { width, height }: Rectangle): number {
  if (width === height) return fov;
  const half = Math.tan(MathUtils.degToRad(fov / 2));
  return 2 * MathUtils.radToDeg(Math.atan((half * height) / width));
}

/** What a view has without a player: a camera with its lens, its place in the canvas and its shake. */
function createEye(camera: PerspectiveCamera, asked: number) {
  let fov = asked;
  let { aspect } = camera;
  const shift = new Vector3();
  function focus() {
    const lens = { fov: fovIn(fov, eye.rectangle), aspect };
    if (lens.fov === camera.fov && lens.aspect === camera.aspect) return;
    Object.assign(camera, lens).updateProjectionMatrix();
  }
  const eye = {
    ...{ camera, rectangle: WHOLE },
    /** The field of view that was asked for, without the cut of the canvas. */
    asked: () => fov,
    setFov: (next: number) => {
      fov = next;
      focus();
    },
    /** Its part of a canvas that is so many times as wide as high. */
    place: (rectangle: Rectangle, canvas: number) => {
      eye.rectangle = rectangle;
      aspect = (canvas * rectangle.width) / rectangle.height;
      focus();
    },
    shake: (by: Vector3Like | undefined) => {
      if (by) camera.position.add(shift.copy(by));
    },
    steady: () => {
      camera.position.sub(shift);
      shift.set(0, 0, 0);
    },
  };
  return eye;
}
type Eye = ReturnType<typeof createEye>;

/** `changed` hears how many views there are as soon as each of them has its new part. */
export function createViews(camera: PerspectiveCamera, changed: (count: number) => void) {
  const first = createEye(camera, camera.fov);
  const eyes: Eye[] = [first];
  const all: View[] = [];
  const cameras = [camera];
  const others: PerspectiveCamera[] = [];
  let canvas = camera.aspect;

  function cut() {
    const parts = stacked(eyes.length);
    eyes.forEach((eye, at) => {
      eye.place(parts[at] as Rectangle, canvas);
    });
  }
  function count() {
    cut();
    changed(eyes.length);
  }
  return {
    /** The views, the cameras, and the cameras after the first; the lists stay the same objects. */
    ...{ all, cameras, others },
    first: first as Pick<View, "setFov">,
    /** The canvas is so many times as wide as high. */
    fit: (aspect: number) => {
      canvas = aspect;
      cut();
    },
    /** Asks whether a camera follows a player. */
    follows: (camera: Camera) => (player: Player) =>
      all.some((view) => view.camera === camera && view.player === player),
    /** One more view, below the others. */
    join: ({ player, page }: Pick<View, "player" | "page">): View => {
      let eye = first;
      if (all.length > 0) {
        // Without what hangs on the camera.
        eye = createEye(new PerspectiveCamera().copy(camera, false), first.asked());
        eyes.push(eye);
        for (const list of [cameras, others]) list.push(eye.camera);
      }
      const view = Object.assign(eye, { player, page });
      all.push(view);
      count();
      return view;
    },
    /** The others get its part. The first view stays: its camera is that of the game. */
    leave: (view: View) => {
      const at = all.indexOf(view);
      if (at < 1) return;
      for (const list of [all, eyes, cameras]) list.splice(at, 1);
      others.splice(at - 1, 1);
      count();
    },
  };
}
export type Views = ReturnType<typeof createViews>;
