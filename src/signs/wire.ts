// SPDX-License-Identifier: GPL-3.0-or-later
// Street signs and the HUD street name for the scene (REQ-016). Glue: it needs a GPU (WebGL)
// and a page, so the e2e test covers it; its logic is in data.ts, layout.ts, atlas.ts,
// geometry.ts, instances.ts, streetLookup.ts and ../ui/streetName.ts.
import { Vector3, type Camera, type Scene } from "three";
import type { ModeState } from "../game/mode";
import type { FetchFile } from "../guard/worldFetch";
import { showStreetName, streetFocus, type Position } from "../ui/streetName";
import { signsOrNone } from "./data";
import { createStreetSigns, PLATES_NAME } from "./index";
import type { HeightAt } from "./instances";
import { loadSigns } from "./load";
import { createStreetLookup, createStreetTicker } from "./streetLookup";

declare global {
  interface Window {
    /** Read-only view of the street signs for the end-to-end tests; set once they are loaded. */
    readonly __streetSigns?: {
      /** Posts in the slice. */
      readonly posts: number;
      /** Posts and plates within the draw distance. */
      readonly drawn: { readonly posts: number; readonly plates: number };
      /** Frames in which the renderer drew the plates of the scene. */
      readonly plateFrames: number;
      /** Where a point (height above the ground at x, z) shows on the page, in CSS pixels. */
      screenPoint(x: number, z: number, height: number): { x: number; y: number; inView: boolean };
    };
  }
}

export interface StreetSignsSetup {
  scene: Scene;
  camera: Camera;
  /** The cameras of the other views, now and later (REQ-104): all views show one choice of posts. */
  others: readonly Camera[];
  heightAt: HeightAt;
  /** The street name line goes after this HUD element. */
  anchor: Element;
  /** signs.json, or null when the world has none. */
  url: URL | null;
  fetchFile: FetchFile;
  anisotropy: number;
  warn: (text: string) => void;
}

/**
 * Loads the signs, adds their meshes to the scene and puts the street name line under anchor.
 * When signs.json cannot be loaded, the game runs on without signs and names.
 */
export async function installStreetSigns(setup: StreetSignsSetup) {
  const { scene, camera, heightAt, anchor } = setup;
  const { signs, streets } = await signsOrNone(
    () => loadSigns(setup.url, setup.fetchFile),
    setup.warn,
  );
  const built = createStreetSigns(signs, heightAt, setup.anisotropy);
  scene.add(built.object3d);
  const show = (eye: Position & { y: number }) => {
    built.update([eye, ...setup.others.map(({ position }) => position)]);
  };

  const label = document.createElement("p");
  // Its look, as the sign at the corner, is in index.html.
  label.id = "street";
  anchor.after(label);

  // Counted by the renderer itself, so the plates count only once they are in the scene.
  let plateFrames = 0;
  const plates = scene.getObjectByName(PLATES_NAME);
  if (plates) plates.onAfterRender = () => void (plateFrames += 1);

  const nameAt = createStreetTicker(createStreetLookup(streets));
  Object.defineProperty(window, "__streetSigns", {
    value: Object.freeze({
      posts: signs.length,
      get drawn() {
        return built.stats();
      },
      get plateFrames() {
        return plateFrames;
      },
      screenPoint(x: number, z: number, height: number) {
        const point = new Vector3(x, heightAt(x, z) + height, z).project(camera);
        return {
          x: ((point.x + 1) / 2) * window.innerWidth,
          y: ((1 - point.y) / 2) * window.innerHeight,
          inView: Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) < 1,
        };
      },
    }),
  });

  return {
    /** Draws the posts near this camera, which is that of the first view, and near the others. */
    show,
    /** The streets with their names, for the big map (REQ-063). */
    lines: streets,
    /** The sign meshes, for the profiling run (tests/perf). */
    object3d: built.object3d,
    /** The street-name posts, which can be knocked over (REQ-041). */
    signs,
    /** Moves a bent or fallen post by a pose from where it stands (REQ-041). */
    setPostPose: built.setPostPose,
    /** Draws the posts near the camera and shows the street of the plane, the car or the walker. */
    update(
      cameraPos: { x: number; y: number; z: number },
      ground: ModeState["ground"],
      walker: Position,
      car: Position,
      plane: Position | undefined,
      nowMs: number,
    ) {
      show(cameraPos);
      const focus = streetFocus(ground, walker, car, plane);
      showStreetName(label, nameAt(focus.x, focus.z, nowMs));
    },
  };
}
