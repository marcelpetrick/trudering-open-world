// SPDX-License-Identifier: GPL-3.0-or-later
// Needs WebGL for renderer capability checks and sky lighting.
import {
  CustomToneMapping,
  FogExp2,
  HemisphereLight,
  SRGBColorSpace,
  type BoxGeometry,
  type Mesh,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type ShaderMaterial,
  type Texture,
  type WebGLRenderer,
} from "three";
import { ATMOSPHERE_PRESETS, airAt } from "./atmosphere";
import type { Eye } from "./eyes";
import { lookQuality } from "./settings";
import type { StreetLamps } from "./lampLight";
import type { Probe } from "../perf/frameProfile";
import { optional } from "../guard/files";
import { createReflectionMap, repaintReflections } from "../car/reflections";
import { DAY, light } from "./light";
import { createSkyLight, prepareReflections } from "./sky";

interface SunShadows {
  setStrength(day: number): void;
  split(): void;
}

interface LookWorld {
  look?:
    | {
        update(
          x: number,
          z: number,
          upload: (texture: Texture) => void,
          others: readonly Eye[],
        ): void;
        loaded(): string[];
      }
    | undefined;
}

/**
 * Sets up the look (D-023). High uses the shadow light's sun, PMREM sky light and horizon fog.
 * Low uses the earlier hemisphere light and fog, and a cheap sky (REQ-075).
 */
export function installLook(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  sunShadows: SunShadows,
  missing: (text: string) => void,
) {
  const gl = renderer.getContext();
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const rendererName = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "";
  const requested = lookQuality(window, rendererName);
  const quality = gl.getExtension("EXT_color_buffer_float") ? requested : "low";
  const atmosphere = ATMOSPHERE_PRESETS[quality];
  renderer.toneMapping = CustomToneMapping;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.info.autoReset = false;
  camera.far = atmosphere.far;
  camera.updateProjectionMatrix();

  sunShadows.setStrength(atmosphere.sun);

  const fog = new FogExp2(atmosphere.fogColor, atmosphere.fogDensity);
  scene.fog = fog;
  scene.background = fog.color;
  let sky: ReturnType<typeof createSkyLight> | undefined;
  if (quality === "high") {
    sunShadows.split();
    sky = createSkyLight(scene, renderer, DAY.toSun, atmosphere.fogTint);
  }
  /** The sky that the player sees by day (REQ-075). */
  let daySky: Mesh<BoxGeometry, ShaderMaterial> | undefined;
  let nightSky: Object3D | undefined;
  let nightLamps: StreetLamps | undefined;
  /** The haze of the day; high measures it in the sky. */
  const dayHaze = fog.color.clone();
  /** The light of the sky and of the reflections, made beside the download of the world (REQ-073). */
  async function lit() {
    const [letGo, horizon, skies] = await Promise.all([
      prepareReflections(renderer, createReflectionMap()),
      sky?.light(),
      optional("The sky", () => import("./daySky"), undefined, missing),
    ]);
    if (horizon) dayHaze.copy(horizon);
    if (skies) {
      daySky = sky
        ? skies.dressSky(sky.dome, DAY.toSun, dayHaze)
        : skies.createFlatSky(DAY.toSun, dayHaze);
      daySky.visible = !nightSky;
      scene.add(daySky);
    }
    shine();
    return letGo;
  }
  // The scene's hemisphere fill (views/open.ts) is kept; the sky light replaces most of it on high.
  const fills: HemisphereLight[] = [];
  scene.traverse((object) => {
    if (object instanceof HemisphereLight) fills.push(object);
  });
  if (fills.length === 0) {
    const fill = new HemisphereLight(0xdce9ff, 0xa39a81);
    scene.add(fill);
    fills.push(fill);
  }
  let shone = light.version;
  function shine() {
    const { now } = light;
    const air = airAt(quality, now);
    renderer.toneMappingExposure = air.exposure;
    scene.environmentIntensity = air.environment;
    if (now.haze === undefined) fog.color.copy(dayHaze);
    else fog.color.setHex(now.haze);
    for (const fill of fills) {
      fill.intensity = air.hemisphere;
      fill.color.setHex(air.skyColour);
      fill.groundColor.setHex(air.groundColour);
    }
  }
  shine();
  /** REQ-079: the haze, the fill and what the cars mirror follow a change of the light. */
  function followLight() {
    if (light.version === shone) return;
    shone = light.version;
    shine();
    repaintReflections();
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
    lit: lit(),
    /**
     * Once for each picture, before the first view: `others` are the cameras of the views beside the
     * first one (REQ-104). Renderer statistics then cover every pass of the frame.
     */
    begin(world: LookWorld, seconds: number, others: readonly Eye[], profile?: Probe) {
      renderer.info.reset();
      shown = world;
      profile?.begin("tiles");
      world.look?.update(camera.position.x, camera.position.z, upload, others);
      profile?.end("tiles");
      followLight();
      // The clouds drift.
      if (daySky) (daySky.material.uniforms.skyTime as { value: number }).value = seconds;
    },
    /** Draws the world for the camera of one view. */
    render: (eye: PerspectiveCamera) => {
      nightLamps?.light(renderer, eye);
      renderer.render(scene, eye);
      nightLamps?.rest();
    },
    /** REQ-075: this sky and its lamps take the place of the day; without them the day comes back. */
    cover: (night: Object3D | undefined, lamps: StreetLamps | undefined) => {
      nightLamps = lamps;
      if (nightSky) scene.remove(nightSky);
      nightSky = night;
      if (night) scene.add(night);
      if (daySky) daySky.visible = !night;
    },
    /** REQ-080: makes the sky light again after a lost context. */
    restore: () => {
      sky?.relight();
      renderer.info.reset();
    },
  };
}
