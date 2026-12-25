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
  type Vector3,
  type WebGLRenderer,
} from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { horizonFog } from "./atmosphere";

/** A clear late-morning sky with a few fair-weather clouds. */
const SKY_UNIFORMS = {
  turbidity: 2.2,
  rayleigh: 2.2,
  mieCoefficient: 0.004,
  mieDirectionalG: 0.8,
  cloudCoverage: 0.22,
  cloudDensity: 0.35,
  cloudElevation: 0.6,
  cloudScale: 0.00025,
};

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

/** Average sky radiance (linear) a few degrees above the horizon, all around. */
function horizonColor(renderer: WebGLRenderer, sky: Sky): Color {
  const target = new WebGLRenderTarget(4, 4, { type: FloatType, format: RGBAFormat });
  const scene = new Scene();
  scene.add(sky);
  const camera = new PerspectiveCamera(20, 1, 0.1, 10);
  const pixels = new Float32Array(4 * 4 * 4);
  const sum = new Color(0, 0, 0);
  const previous = renderer.getRenderTarget();
  for (let view = 0; view < 8; view++) {
    const angle = (view / 8) * Math.PI * 2;
    camera.position.set(0, 0, 0);
    camera.lookAt(Math.cos(angle), 0.07, Math.sin(angle));
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, 4, 4, pixels);
    for (let pixel = 0; pixel < 16; pixel++) {
      sum.r += (pixels[pixel * 4] as number) / 128;
      sum.g += (pixels[pixel * 4 + 1] as number) / 128;
      sum.b += (pixels[pixel * 4 + 2] as number) / 128;
    }
  }
  renderer.setRenderTarget(previous);
  scene.remove(sky);
  target.dispose();
  return sum;
}

/** Clouds and the disc of the sun are left out of the baked lighting and the horizon colour. */
function clearSky(sunDirection: Vector3): Sky {
  const sky = createSky(sunDirection);
  uniform(sky, "cloudCoverage").value = 0;
  uniform(sky, "showSunDisc").value = 0;
  sky.scale.setScalar(5);
  return sky;
}

/** Bakes the light of the sky; it lives only on the graphics card. */
function bakeLight(renderer: WebGLRenderer, sky: Sky): WebGLRenderTarget {
  const lightingScene = new Scene();
  lightingScene.add(sky);
  const pmrem = new PMREMGenerator(renderer);
  const light = pmrem.fromScene(lightingScene, 0.04);
  lightingScene.remove(sky);
  pmrem.dispose();
  return light;
}

/**
 * Adds the physically based sky (three.js Sky) with its sun in the direction of the shadow
 * light, and bakes it into the scene's environment light (PMREM). Returns the horizon colour
 * for the fog, so distant ground fades into the sky behind it.
 */
export function installSky(
  scene: Scene,
  renderer: WebGLRenderer,
  sunDirection: Vector3,
  fogTint: number,
) {
  const sky = clearSky(sunDirection);
  const horizon = horizonFog(horizonColor(renderer, sky), fogTint);
  scene.environment = bakeLight(renderer, sky).texture;

  uniform(sky, "cloudCoverage").value = SKY_UNIFORMS.cloudCoverage;
  uniform(sky, "showSunDisc").value = 1;
  // Give the visible horizon and the mist the same colour, including below the far terrain edge.
  // Three.js mixes fog in after tone mapping, in the output colour space, so the sky does too.
  const outputHorizon = new Color();
  horizon.getRGB(outputHorizon, SRGBColorSpace);
  sky.material.uniforms.lookHorizon = { value: outputHorizon };
  const colourSpace = "#include <colorspace_fragment>";
  if (!sky.material.fragmentShader.includes(colourSpace)) {
    throw new Error("The three.js Sky shader has no colour space step.");
  }
  sky.material.fragmentShader = `uniform vec3 lookHorizon;\n${sky.material.fragmentShader}`.replace(
    colourSpace,
    `${colourSpace}\ngl_FragColor.rgb = mix(lookHorizon, gl_FragColor.rgb, smoothstep(0.0, 0.16, direction.y));`,
  );
  sky.material.needsUpdate = true;
  sky.scale.setScalar(10_000);
  sky.frustumCulled = false;
  // Drawn last: the depth test then skips every pixel already covered.
  sky.renderOrder = 1000;
  scene.add(sky);
  return {
    sky,
    horizon,
    /** Lets the clouds drift (seconds). */
    tick: (seconds: number) => {
      uniform(sky, "time").value = seconds;
    },
    /** REQ-080: bakes the light again after a lost graphics context. */
    relight: () => {
      const clear = clearSky(sunDirection);
      scene.environment = bakeLight(renderer, clear).texture;
      clear.geometry.dispose();
      clear.material.dispose();
    },
  };
}
