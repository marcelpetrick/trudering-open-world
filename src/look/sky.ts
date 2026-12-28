// SPDX-License-Identifier: GPL-3.0-or-later
// needs a GPU: renders the skydome, bakes its lighting with PMREM and reads back its horizon.
import {
  Color,
  FloatType,
  PerspectiveCamera,
  PMREMGenerator,
  RGBAFormat,
  Scene,
  WebGLRenderTarget,
  Vector3,
  type Texture,
  type WebGLRenderer,
} from "three";
import { Sky } from "./vendor/skyDome";
import { horizonFog } from "./atmosphere";
import type { LightState } from "./light";
import { createRehearsal, unlessLost } from "./rehearsal";

/** A clear late-morning sky. Its own clouds and sun are off: clouds.ts draws better ones for less. */
const SKY_UNIFORMS = {
  turbidity: 2.2,
  rayleigh: 2.2,
  mieCoefficient: 0.004,
  mieDirectionalG: 0.8,
  cloudCoverage: 0,
  showSunDisc: 0,
};

/** One uniform of the Sky shader; throws if three.js renamed it. */
function uniform(sky: Sky, name: string): { value: unknown } {
  const found = sky.material.uniforms[name];
  if (!found) throw new Error(`The three.js Sky has no uniform ${name}.`);
  return found;
}

/** The views and the pixels per side of each, for the colour of the horizon. */
const VIEWS = 8;
const SIDE = 4;
/** The measured colour, for a graphics card that goes away before it has answered. */
export const USUAL_HORIZON = [5.428, 7.581, 8.911] as const;

/** Draws the sky a few degrees above the horizon, all around, as one row of small pictures. */
function drawHorizon(renderer: WebGLRenderer, sky: Sky): WebGLRenderTarget {
  const target = new WebGLRenderTarget(VIEWS * SIDE, SIDE, { type: FloatType, format: RGBAFormat });
  // Each picture clears only its own part.
  target.scissorTest = true;
  const scene = new Scene();
  scene.add(sky);
  const camera = new PerspectiveCamera(20, 1, 0.1, 10);
  const previous = renderer.getRenderTarget();
  for (let view = 0; view < VIEWS; view++) {
    const angle = (view / VIEWS) * Math.PI * 2;
    camera.position.set(0, 0, 0);
    camera.lookAt(Math.cos(angle), 0.07, Math.sin(angle));
    target.viewport.set(view * SIDE, 0, SIDE, SIDE);
    target.scissor.copy(target.viewport);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  }
  renderer.setRenderTarget(previous);
  scene.remove(sky);
  return target;
}

/** Average sky radiance (linear) of the horizon. The page goes on until the card has answered. */
export async function horizonColor(renderer: WebGLRenderer, sky: Sky): Promise<Color> {
  const target = drawHorizon(renderer, sky);
  const pixels = new Float32Array(VIEWS * SIDE * SIDE * 4);
  await unlessLost(renderer.getContext(), () =>
    renderer.readRenderTargetPixelsAsync(target, 0, 0, VIEWS * SIDE, SIDE, pixels),
  );
  target.dispose();
  const sum = new Color(0, 0, 0);
  for (let pixel = 0; pixel < pixels.length; pixel += 4) {
    sum.r += (pixels[pixel] as number) / (pixels.length / 4);
    sum.g += (pixels[pixel + 1] as number) / (pixels.length / 4);
    sum.b += (pixels[pixel + 2] as number) / (pixels.length / 4);
  }
  return sum.r > 0 ? sum : sum.setRGB(...USUAL_HORIZON);
}

/** Clouds and the disc of the sun are left out of the baked lighting and the horizon colour. */
export function clearSky(sunDirection: Vector3): Sky {
  const sky = new Sky();
  (uniform(sky, "sunPosition").value as Vector3).copy(sunDirection).multiplyScalar(450_000);
  for (const [name, value] of Object.entries(SKY_UNIFORMS)) uniform(sky, name).value = value;
  sky.scale.setScalar(5);
  return sky;
}

/** Bakes the light of the sky; it lives only on the graphics card. */
function bakeWith(pmrem: PMREMGenerator, sky: Sky): WebGLRenderTarget {
  const lightingScene = new Scene();
  lightingScene.add(sky);
  const light = pmrem.fromScene(lightingScene, 0.04);
  lightingScene.remove(sky);
  return light;
}

function bakeLight(renderer: WebGLRenderer, sky: Sky): WebGLRenderTarget {
  const pmrem = new PMREMGenerator(renderer);
  const light = bakeWith(pmrem, sky);
  pmrem.dispose();
  return light;
}

/**
 * Has the shaders built that turn the reflections of the cars into light: three.js does that when it
 * compiles the first car. Resolves, once they are built, with a function that lets go of them.
 */
export async function prepareReflections(renderer: WebGLRenderer, reflections: Texture) {
  const { stage, ready } = createRehearsal(renderer);
  const trial = new PMREMGenerator(stage);
  trial.fromEquirectangular(reflections).dispose();
  await ready();
  return () => trial.dispose();
}

/** Bakes the sky into the light of the scene (PMREM). Resolves with the colour of its horizon. */
async function lightWith(scene: Scene, renderer: WebGLRenderer, sky: Sky, fogTint: number) {
  const { stage, ready } = createRehearsal(renderer);
  // The shaders stay until this generator goes, so the real work finds them built.
  const trial = new PMREMGenerator(stage);
  drawHorizon(stage, sky).dispose();
  bakeWith(trial, sky).dispose();
  await ready();
  const horizon = horizonFog(await horizonColor(renderer, sky), fogTint);
  scene.environment = bakeLight(renderer, sky).texture;
  trial.dispose();
  return horizon;
}

/**
 * The physically based sky (three.js Sky) with its sun in the direction of the shadow light, and its
 * light. `light` starts the work and resolves with the colour of the horizon for the haze, so distant
 * ground fades into the sky behind it. daySky.ts draws the sky. The baked light is always that of the
 * day: the night only dims it (REQ-075).
 */
export function createSkyLight(
  scene: Scene,
  renderer: WebGLRenderer,
  toSun: LightState["toSun"],
  fogTint: number,
) {
  const direction = new Vector3().copy(toSun).normalize();
  const dome = clearSky(direction);
  return {
    dome,
    light: () => lightWith(scene, renderer, dome, fogTint),
    /** REQ-080: bakes the light again after a lost graphics context. */
    relight: () => {
      const clear = clearSky(direction);
      scene.environment = bakeLight(renderer, clear).texture;
      clear.geometry.dispose();
      clear.material.dispose();
    },
  };
}
