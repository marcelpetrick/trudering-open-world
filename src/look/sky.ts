// SPDX-License-Identifier: GPL-3.0-or-later
// needs a GPU: renders the skydome, bakes its lighting with PMREM and reads back its horizon.
import {
  Color,
  FloatType,
  PerspectiveCamera,
  PMREMGenerator,
  RGBAFormat,
  SRGBColorSpace,
  Scene,
  WebGLRenderTarget,
  type Texture,
  type Vector3,
  type WebGLRenderer,
} from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { horizonFog } from "./atmosphere";
import { createRehearsal, unlessLost } from "./rehearsal";

/** A clear late-morning sky with a few fair-weather clouds. */
const SKY_UNIFORMS = {
  turbidity: 2.2,
  rayleigh: 2.2,
  mieCoefficient: 0.004,
  mieDirectionalG: 0.8,
  cloudCoverage: 0.22,
  cloudDensity: 0.5,
  cloudElevation: 0.6,
  cloudScale: 0.00025,
};

/** The sky as drawn, in proportion to the light that it gives: a blue one, not a white one. */
const SKY_LEVEL = 0.1;

/** One uniform of the Sky shader; throws if three.js renamed it. */
function uniform(sky: Sky, name: string): { value: unknown } {
  const found = sky.material.uniforms[name];
  if (!found) throw new Error(`The three.js Sky has no uniform ${name}.`);
  return found;
}

function createSky(sunDirection: Vector3) {
  const sky = new Sky();
  (uniform(sky, "sunPosition").value as Vector3).copy(sunDirection).multiplyScalar(450_000);
  for (const [name, value] of Object.entries(SKY_UNIFORMS)) uniform(sky, name).value = value;
  return sky;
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
  const sky = createSky(sunDirection);
  uniform(sky, "cloudCoverage").value = 0;
  uniform(sky, "showSunDisc").value = 0;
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

/**
 * Adds the physically based sky (three.js Sky) with its sun in the direction of the shadow
 * light, and bakes it into the scene's environment light (PMREM). Resolves with the horizon colour
 * for the fog, so distant ground fades into the sky behind it.
 */
async function addSky(scene: Scene, renderer: WebGLRenderer, sky: Sky, fogTint: number) {
  const { stage, ready } = createRehearsal(renderer);
  // The shaders stay until this generator goes, so the real work finds them built.
  const trial = new PMREMGenerator(stage);
  drawHorizon(stage, sky).dispose();
  bakeWith(trial, sky).dispose();
  await ready();
  const horizon = horizonFog(await horizonColor(renderer, sky), fogTint);
  scene.environment = bakeLight(renderer, sky).texture;
  trial.dispose();

  uniform(sky, "cloudCoverage").value = SKY_UNIFORMS.cloudCoverage;
  uniform(sky, "showSunDisc").value = 1;
  // Give the visible horizon and the mist the same colour, including below the far terrain edge.
  // Three.js mixes fog in after tone mapping, in the output colour space, so the sky does too.
  const outputHorizon = new Color();
  horizon.getRGB(outputHorizon, SRGBColorSpace);
  sky.material.uniforms.lookHorizon = { value: outputHorizon };
  const cloudLight = "0.22 * 0.04";
  const output = /#include <tonemapping_fragment>\s*#include <colorspace_fragment>/;
  const { fragmentShader } = sky.material;
  if (!output.test(fragmentShader) || !fragmentShader.includes(cloudLight)) {
    throw new Error("The three.js Sky shader has changed: update its patch.");
  }
  // White clouds: the light of three.js is too weak for them, and the air on the way takes green and
  // blue from it, which made them mauve.
  sky.material.fragmentShader = `uniform vec3 lookHorizon;\n${fragmentShader}`
    .replace(cloudLight, "vec3( 0.034, 0.062, 0.062 )")
    .replace(
      output,
      (steps) =>
        `gl_FragColor.rgb *= ${SKY_LEVEL};\n${steps}\ngl_FragColor.rgb = mix(lookHorizon, gl_FragColor.rgb, smoothstep(0.0, 0.16, direction.y));`,
    );
  sky.material.needsUpdate = true;
  sky.scale.setScalar(10_000);
  sky.frustumCulled = false;
  // Drawn last: the depth test then skips every pixel already covered.
  sky.renderOrder = 1000;
  scene.add(sky);
  return horizon;
}

/**
 * The sky with its light. The caller may change `sunDirection` and then call `turn`. `light` starts the
 * work and resolves with the colour of the horizon.
 */
export function createSkyLight(
  scene: Scene,
  renderer: WebGLRenderer,
  sunDirection: Vector3,
  fogTint: number,
) {
  const sky = clearSky(sunDirection);
  const relight = () => {
    const clear = clearSky(sunDirection);
    scene.environment = bakeLight(renderer, clear).texture;
    clear.geometry.dispose();
    clear.material.dispose();
  };
  return {
    light: () => addSky(scene, renderer, sky, fogTint),
    /** Lets the clouds drift (seconds). */
    tick: (seconds: number) => {
      uniform(sky, "time").value = seconds;
    },
    /** REQ-080: bakes the light again after a lost graphics context. */
    relight,
    /** REQ-079: the sun stands elsewhere now. */
    turn: () => {
      (uniform(sky, "sunPosition").value as Vector3).copy(sunDirection).multiplyScalar(450_000);
      const before = scene.environment?.renderTarget;
      relight();
      before?.dispose();
    },
  };
}
