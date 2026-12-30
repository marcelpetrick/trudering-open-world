// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the scene and the camera that looks at it: the size of the canvas, the field of view, the
 * look of the world (src/look/install.ts), the night and the red flash. main.ts makes each once.
 */
import {
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector2,
  Vector3,
  type Object3D,
  type WebGLRenderer,
} from "three";
import { CHASE_BASE_FOV } from "../car/camera";
import { installLook } from "../look/install";
import { unlessLost } from "../look/rehearsal";
import type { NightHost as NightParts } from "../night/open";
import { createTimeOfDay, type TimeOfDayHost } from "../night/timeOfDay";
import type { Player } from "../players/player";
import { MOVER_LAYER, createSun } from "../shadows";
import { createSpeedFlash, type StreetLife } from "../street";
import { MAX_PIXEL_RATIO, choosePixelRatio, viewportSize } from "../viewport";
import { createViews } from "./list";
import { openEffects, type PictureGuard } from "./picture";
import type { View } from "./view";

/** Far clip plane before the look sets its own (src/look/atmosphere.ts). */
const FAR = 1400;

export interface ViewHost {
  readonly page: Pick<Window, "innerWidth" | "innerHeight" | "devicePixelRatio"> & {
    addEventListener(type: "resize", listener: () => void): void;
  };
  readonly renderer: WebGLRenderer;
  readonly gl: Pick<WebGL2RenderingContext, "isContextLost">;
  readonly guard: PictureGuard;
}

export function openView({ page, renderer, gl, guard }: ViewHost) {
  const scene = new Scene();
  // The look (installLook below) sets the sky, the fog and the strength of this fill.
  scene.add(new HemisphereLight(0xdce9ff, 0xa39a81, 1.65));

  // Buildings and trees shadow into cached maps, the car and the walker into one per frame.
  const sunShadows = createSun();
  scene.add(...sunShadows.objects);

  const camera = new PerspectiveCamera(CHASE_BASE_FOV, 1, 0.2, FAR);
  camera.layers.enable(MOVER_LAYER);
  const views = createViews(camera, sunShadows.keep);
  const fx = openEffects(guard, scene);
  const { effects } = fx;
  const drawingBuffer = new Vector2();
  const wantedSize = new Vector2();
  /** REQ-073: the share of its full size that the picture has (src/look/pictureSize.ts). */
  let share = 1;

  /** Sets the size of the particles, which depends on the picture and its field of view. */
  const sizeEffects = () => {
    effects.setViewport(renderer.getDrawingBufferSize(drawingBuffer).y, camera.fov);
  };
  function resize() {
    // A window can have no size for a moment (REQ-080).
    const { width, height, aspect } = viewportSize(page.innerWidth, page.innerHeight);
    // A zoom of the browser and another monitor change the pixels too (REQ-001).
    const ratio = choosePixelRatio(page.devicePixelRatio, MAX_PIXEL_RATIO, share);
    const fits = renderer.getSize(drawingBuffer).equals(wantedSize.set(width, height));
    if (fits && renderer.getPixelRatio() === ratio) return;
    renderer.setPixelRatio(ratio);
    // Each of the two makes new buffers, so another ratio alone does it once.
    if (!fits) {
      renderer.setSize(width, height);
      views.fit(aspect);
    }
    sizeEffects();
  }
  page.addEventListener("resize", resize);
  resize();
  // Sky, light and fog for the chosen quality (D-023).
  const look = installLook(renderer, scene, camera, sunShadows, guard.missing);
  /** Where the camera looks. */
  const lookAt = new Vector3();
  /** Gives the picture this share of its full size, and the canvas the size of the window. */
  function fit(next: number) {
    share = next;
    resize();
  }
  /** Sets the field of view of the projection, and the particle size that depends on it. */
  function setFov(fov: number) {
    if (camera.fov === fov) return;
    views.first.setFov(fov);
    sizeEffects();
  }
  /** Points the camera at a place: behind the car, in a scene, or where it stands for good. */
  function placeCamera({ eye, target }: SceneCamera) {
    camera.position.set(eye.x, eye.y, eye.z);
    lookAt.set(target.x, target.y, target.z);
    camera.lookAt(lookAt);
  }
  /** REQ-073: a new layer waits for its shaders, but not for a graphics card that has gone away. */
  const compile = (group: Object3D) =>
    unlessLost(gl, () => renderer.compileAsync(group, camera, scene));

  return {
    ...{ scene, sunShadows, camera, views, look, fx, effects, lookAt },
    ...{ resize, fit, setFov, placeCamera, compile },
  };
}

export interface NightHost
  extends Pick<TimeOfDayHost, "compile" | "cover" | "keep">, Pick<NightParts, "lampSources"> {
  readonly renderer: WebGLRenderer;
  readonly guard: PictureGuard;
  readonly load: (file: string, signal: AbortSignal) => Promise<ArrayBuffer>;
}

/** REQ-075: the night loads when it is chosen; the first picture shows it already. */
export function openTimeOfDay({ renderer, guard, load, lampSources, ...host }: NightHost) {
  const { missing } = guard;
  return createTimeOfDay({
    open: async () => {
      const night = await (
        await import("../night/open")
      ).openNight({
        // The start waits for the stars, but not for ever.
        load: (file) => load(file, AbortSignal.timeout(10_000)),
        ...{ missing, renderer, lampSources },
      });
      const lampPart = guard.part("lamps of the night", { off: night.lamps.off });
      return { ...night, lamps: lampPart.wrap(night.lamps, {}) };
    },
    ...{ ...host, missing },
  });
}

/**
 * REQ-022: the red flash of a speed camera in the street, or of the police. Call the result for each
 * picture with the clock (ms), the views and the police: each player sees their own flash in their own
 * part of the canvas (REQ-104). The cameras in the street are those of the test scenes, which have one
 * player: their flash is in the first view. Without the street life there is none.
 */
export function openFlash(
  page: Document,
  streetLife: Pick<StreetLife, "flashOpacity"> | undefined,
) {
  const flashes: ReturnType<typeof createSpeedFlash>[] = [];
  const growTo = (count: number) => {
    while (flashes.length < count)
      flashes.push(
        createSpeedFlash(
          () => page.createElement("div"),
          (element) => page.body.append(element),
          flashes.length,
        ),
      );
  };
  if (streetLife) growTo(1);
  return (
    now: number,
    views: readonly Pick<View, "player" | "rectangle">[],
    police: { readonly of: (who: Player) => { readonly flash: number } },
  ) => {
    if (!streetLife) return;
    growTo(views.length);
    flashes.forEach((flash, at) => {
      const view = views[at];
      const own = view ? police.of(view.player).flash : 0;
      flash.update(Math.max(at ? 0 : streetLife.flashOpacity(now), own), view?.rectangle);
    });
  };
}
