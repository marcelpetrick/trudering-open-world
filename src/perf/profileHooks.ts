// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the benchmarks play the game with: the profiling run (`?profile`). Only that run loads this file
 * (REQ-073).
 */
import {
  WebGLRenderTarget,
  type DirectionalLight,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";
import type { Frame } from "../game/frame";
import { STEP } from "../game/walker";
import { WAYS } from "../input/keys";
import { STATIC_SHADOW_LAYER } from "../shadows";
import { update as updateTrees } from "../trees";
import type { FrameProfile } from "./frameProfile";
import { cardName, type Stage } from "./hooks";
import { inventory, layerNames, measureVariants, type Variant } from "./layers";

type ProfileState = NonNullable<NonNullable<Window["__game"]>["profile"]>;

export interface ProfileOptions extends Stage {
  readonly profile: FrameProfile;
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly shadows: Readonly<Record<"sun" | "far" | "movers", DirectionalLight>>;
  /** The objects of each layer now. */
  readonly groups: () => Readonly<Record<string, Object3D[]>>;
  /** The height of the camera's look-at point above the feet of the player (m). */
  readonly eyeHeight: number;
  /** The loop of the game on the clock of the browser, and on one of the caller. */
  readonly resume: () => void;
  readonly loop: Frame["loop"];
  /** The last steps of the loading. */
  readonly settleStart: () => Promise<void>;
  /** Puts the car on its way without a new car: the drives of tests/perf follow a path. */
  readonly place: ProfileState["place"];
  /** The state behind the game that the test view does not show (tests/perf/recorded.spec.ts). */
  readonly exact: ProfileState["exact"];
}

/** The hooks of the profiling run: `window.__game.profile`. */
export function createProfileHooks(game: ProfileOptions) {
  const { frame, gl, camera, lookAt, keys, profile, renderer, scene, shadows } = game;
  const { sun, far, movers } = shadows;
  let submitted: number | undefined;

  /**
   * The cost of the current view with one layer changed at a time, and the meshes and triangles
   * each layer holds. Blocks the page for a few frames.
   */
  function measureLayers() {
    const hide =
      (parts: readonly Object3D[]): Variant =>
      () => {
        const shown = parts.filter((part) => part.visible);
        for (const part of shown) part.visible = false;
        return () => shown.forEach((part) => (part.visible = true));
      };
    const groups = Object.entries(game.groups());
    const variants: Record<string, Variant> = Object.fromEntries(
      groups.map(([name, parts]) => [`no ${name}`, hide(parts)]),
    );
    variants["static shadow redraw"] = () => {
      const redraw = (on: boolean) => {
        sun.shadow.needsUpdate = far.shadow.needsUpdate = on;
      };
      redraw(true);
      return () => redraw(false);
    };
    variants["no mover shadow"] = () => {
      movers.castShadow = false;
      return () => (movers.castShadow = true);
    };
    const layers = measureVariants(variants, () => {
      // The look counts every pass of a frame, so the counters are reset by hand.
      renderer.info.reset();
      renderer.render(scene, camera);
      const { calls, triangles } = renderer.info.render;
      return { calls, triangles };
    });
    const contents = Object.fromEntries(groups.map(([name, parts]) => [name, inventory(parts)]));
    return { layers, contents };
  }

  /** Renders a reproducible view before the live profiling window starts. */
  const prepare: ProfileState["prepare"] = async (pose) => {
    let warmupTicks = 60;
    if (pose === "drive") {
      game.setMode({ ground: "car", flying: false });
      game.resetCar(game.carSpawn, 50 / 3.6);
      keys.add(WAYS.forward[0]);
    } else if (pose === "junction") {
      game.leavePogo();
      game.placeWalker({ x: 6, z: -360 }, -Math.PI * 0.75);
      game.turn({ yaw: game.walker().heading });
      warmupTicks = 360;
    } else if (pose === "fly") {
      game.setMode({ ground: "walk", flying: true });
      const { x, y, z } = game.walker();
      const target = { x, y: y + game.eyeHeight, z };
      game.placeCamera({ eye: { x: x + 220, y: target.y + 240, z: z + 300 }, target });
    }
    for (let tick = 0; tick < warmupTicks; tick++) frame.step(STEP, 1, 0);
    keys.clear();
    updateTrees(frame.now.ticks * STEP);
    await game.settle();
    frame.draw();
    const costs = measureLayers();
    frame.draw();
    game.ready();
    return {
      ...{ eye: camera.position.toArray(), target: lookAt.toArray(), fov: camera.fov },
      ...{ renderer: cardName(gl), ticks: frame.now.ticks, ...costs },
    };
  };

  return {
    state: (): ProfileState => ({
      sections: profile.summary(),
      counts: profile.counts(),
      reset() {
        profile.reset();
        submitted = undefined;
      },
      prepare,
      resume: game.resume,
      row: () => profile.row(),
      memory: renderer.info.memory,
      settle: game.settleStart,
      frames: game.loop,
      view: {
        ...{ renderer, scene, camera, movers: movers.shadow.camera },
        layerOf: layerNames(game.groups(), STATIC_SHADOW_LAYER),
        target: (width, height) => new WebGLRenderTarget(width, height, { stencilBuffer: true }),
      },
      place: game.place,
      exact: game.exact,
    }),
    /** A picture that began at `time` (ms) is on its way to the graphics card. */
    drawn(time: number) {
      if (submitted !== undefined) profile.add("interval", time - submitted);
      submitted = time;
    },
  };
}
