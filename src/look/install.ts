// SPDX-License-Identifier: GPL-3.0-or-later
// Needs WebGL for renderer capability checks and sky lighting.
import {
  AgXToneMapping,
  FogExp2,
  HemisphereLight,
  SRGBColorSpace,
  Vector3,
  type DirectionalLight,
  type PerspectiveCamera,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from "three";
import { ATMOSPHERE_PRESETS } from "./atmosphere";
import { lookQuality } from "./settings";
import type { Probe } from "../perf/frameProfile";
import { createReflectionMap } from "../car/reflections";
import { createSkyLight, prepareReflections } from "./sky";

interface SunShadows {
  sun: DirectionalLight;
  follow(x: number, y: number, z: number): boolean;
}

interface LookWorld {
  look?:
    | {
        update(x: number, z: number, upload: (texture: Texture) => void): void;
        loaded(): string[];
      }
    | undefined;
}

/**
 * Sets up the look (D-023). High uses the shadow light's sun, PMREM sky light and horizon fog.
 * Low uses the earlier flat sky colour, hemisphere light and fog.
 */
export function installLook(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  sunShadows: SunShadows,
) {
  const gl = renderer.getContext();
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const rendererName = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "";
  const requested = lookQuality(window, rendererName);
  const quality = gl.getExtension("EXT_color_buffer_float") ? requested : "low";
  const atmosphere = ATMOSPHERE_PRESETS[quality];
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = atmosphere.exposure;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.info.autoReset = false;
  camera.far = atmosphere.far;
  camera.updateProjectionMatrix();

  // Place the sun once, so its direction is known (D-012 keeps its offset fixed).
  sunShadows.follow(0, 0, 0);
  const { sun } = sunShadows;
  const sunDirection = new Vector3().subVectors(sun.position, sun.target.position).normalize();

  const fog = new FogExp2(atmosphere.fogColor, atmosphere.fogDensity);
  scene.fog = fog;
  let sky: ReturnType<typeof createSkyLight> | undefined;
  if (quality === "high") {
    sky = createSkyLight(scene, renderer, sunDirection, atmosphere.fogTint);
    scene.background = null;
    scene.environmentIntensity = atmosphere.environment;
    sun.intensity = atmosphere.sun;
    sun.color.setHex(0xffefd9);
  } else {
    scene.background = fog.color;
  }
  /** The light of the sky and of the reflections, made beside the download of the world (REQ-073). */
  async function light() {
    const [letGo, horizon] = await Promise.all([
      prepareReflections(renderer, createReflectionMap()),
      sky?.light(),
    ]);
    if (horizon) fog.color.copy(horizon);
    return letGo;
  }
  // The scene's hemisphere fill (main.ts) is kept; the sky light replaces most of it on high.
  const fills: HemisphereLight[] = [];
  scene.traverse((object) => {
    if (object instanceof HemisphereLight) fills.push(object);
  });
  if (fills.length === 0) {
    const fill = new HemisphereLight(0xdce9ff, 0xa39a81);
    scene.add(fill);
    fills.push(fill);
  }
  for (const fill of fills) {
    fill.intensity = atmosphere.hemisphere;
    if (quality === "high") {
      fill.color.setHex(0xeef1f4);
      fill.groundColor.setHex(0x8f7f62);
    }
  }

  let shown: LookWorld | undefined;
  const upload = (texture: Texture) => {
    renderer.initTexture(texture);
  };
  Object.defineProperty(window, "__look", {
    value: Object.freeze({
      quality,
      /** Ground tiles on screen now (format 2 only). */
      get tiles() {
        return shown?.look?.loaded() ?? [];
      },
    }),
  });

  return {
    quality,
    /** Await it before the first picture. Call its answer once all materials are compiled. */
    lit: light(),
    /** Draws one frame. Renderer statistics then cover every pass of the frame. */
    render(world: LookWorld, seconds: number, profile?: Probe) {
      renderer.info.reset();
      shown = world;
      profile?.begin("tiles");
      world.look?.update(camera.position.x, camera.position.z, upload);
      profile?.end("tiles");
      sky?.tick(seconds);
      renderer.render(scene, camera);
    },
    /** REQ-080: makes the sky light again after a lost context. */
    restore: () => {
      sky?.relight();
      renderer.info.reset();
    },
  };
}
