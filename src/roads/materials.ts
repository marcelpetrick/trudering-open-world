// SPDX-License-Identifier: GPL-3.0-or-later
import { MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, type Texture } from "three";
import { plainBatching } from "../look/plainBatching";
import type { RoadMaterial } from "./format";

/** How the shader varies a surface so that it does not look flat and tiled. */
export type RoadLook = "asphalt" | "paving" | "kerb" | "paint" | "grass" | "mown" | "rubber";
export const ROAD_FADE = { start: 85, end: 115 };

export interface RoadMaterialSpec {
  /** Colour (sRGB hex); with a texture it tints the texture. */
  color: number;
  roughness: number;
  /** Metres per texture repeat; the UVs are world metres divided by this. */
  repeat: number;
  /** Metres per texture repeat along z if the texture has rectangular tiles. */
  repeatZ?: number;
  /** File in web/public/textures/roads/, credited in credits.ts. */
  texture?: string;
  /**
   * Polygon offset factor: a negative value draws the surface in front of the terrain it
   * lies on. Paint has the most negative value, so it wins over the asphalt below it.
   */
  offset: number;
  /** Share of the colour saturation removed from the texture (0 keeps it, 1 is grey). */
  desaturate: number;
  look: RoadLook;
}

export const ROAD_MATERIALS: Record<RoadMaterial, RoadMaterialSpec> = {
  // Grey asphalt: the tint darkens the light "clean asphalt" photo a little, so shade on it still shows.
  asphalt: {
    color: 0xe0e0e0,
    roughness: 0.92,
    repeat: 4,
    texture: "asphalt.webp",
    offset: -1,
    desaturate: 0.6,
    look: "asphalt",
  },
  // The concrete texture holds 3 × 6 slabs, each 0.50 m by 0.30 m here.
  paving: {
    color: 0xd2d2d2,
    roughness: 0.85,
    repeat: 1.5,
    repeatZ: 1.8,
    texture: "paving.webp",
    offset: -1,
    desaturate: 0.75,
    look: "paving",
  },
  // Light grey kerb stone, also on the kerb faces.
  concrete: {
    color: 0xe8e8e8,
    roughness: 0.75,
    repeat: 1,
    texture: "concrete.webp",
    offset: -1,
    desaturate: 0.9,
    look: "kerb",
  },
  paint: { color: 0xeeeeea, roughness: 0.6, repeat: 1, offset: -2, desaturate: 0, look: "paint" },
  // Grass verge (Grünstreifen) between the kerb and a separate sidewalk.
  grass: { color: 0x5f7d3c, roughness: 1, repeat: 1, offset: -1, desaturate: 0, look: "grass" },
  // The sports ground (REQ-069), in the colours of the aerial photo.
  turf: { color: 0x6fa75f, roughness: 0.95, repeat: 1, offset: -1, desaturate: 0, look: "mown" },
  lawn: { color: 0x5a7338, roughness: 1, repeat: 1, offset: -1, desaturate: 0, look: "mown" },
  track: { color: 0xb05a4c, roughness: 0.95, repeat: 1, offset: -1, desaturate: 0, look: "rubber" },
  court: { color: 0x9c4444, roughness: 0.95, repeat: 1, offset: -1, desaturate: 0, look: "rubber" },
  sand: { color: 0xd8cbb0, roughness: 1, repeat: 1, offset: -1, desaturate: 0, look: "grass" },
};

/** Texture repeats along the paving texture: 3 slabs across and 6 rows (running bond). */
export const PAVING_SLABS = { across: 3, rows: 6 } as const;

/** GLSL helpers: a hash and value noise in world metres. */
const NOISE = /* glsl */ `
float roadHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float roadNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), u.x),
             mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

/** Scattered asphalt repairs, each with a soft edge and a stable position in world metres. */
const ASPHALT_REPAIRS = /* glsl */ `
float roadRepair(vec2 p) {
  vec2 cell = floor(p / 5.0);
  vec2 random = vec2(roadHash(cell + 17.2), roadHash(cell + 73.5));
  vec2 centre = 2.5 + 1.8 * (random - 0.5);
  vec2 size = mix(vec2(0.35, 0.65), vec2(0.95, 1.3), random);
  vec2 edge = abs(p - 5.0 * cell - centre) - size;
  float mask = 1.0 - smoothstep(-0.06, 0.06, max(edge.x, edge.y));
  return mask * step(0.6, roadHash(cell + 39.4));
}
`;

/** Fragment code per look: it changes diffuseColor and roughnessFactor. */
const LOOKS: Record<RoadLook, string> = {
  // Macro variation hides the tiling; darker, smoother tyre tracks run 0.85 m either side of
  // each lane centre of a two-lane road. Walking asphalt (half width 0) is a little lighter.
  asphalt: /* glsl */ `
    float macro = 0.6 * roadNoise(vRoadWorld.xz / 9.0) + 0.4 * roadNoise(vRoadWorld.xz / 31.0);
    diffuseColor.rgb *= 0.8 + 0.37 * macro;
    float halfWidth = vRoadAcross.y;
    if (halfWidth > 0.0) {
      float wear = smoothstep(0.35, 0.8, roadNoise(vRoadWorld.xz / 1.5));
      float repair = roadRepair(vRoadWorld.xz);
      diffuseColor.rgb *= 1.0 + 0.14 * wear - 0.24 * repair;
      roughnessFactor += 0.05 * wear - 0.08 * repair;
      if (halfWidth > 0.5) {
        float side = abs(vRoadAcross.x);
        float lane = halfWidth * 0.5;
        vec2 offset = (vec2(side - lane) + vec2(0.85, -0.85)) / 0.3;
        vec2 bands = exp(-offset * offset);
        float track = bands.x + bands.y;
        track *= 0.7 + 0.3 * roadNoise(vRoadWorld.xz / 3.0);
        track *= 1.0 - 0.65 * repair;
        diffuseColor.rgb *= 1.0 - 0.19 * track;
        roughnessFactor -= 0.12 * track;
      }
    } else {
      diffuseColor.rgb *= 1.1;
    }
  `,
  // Every slab gets its own slight brightness and warmth.
  paving: /* glsl */ `
    vec2 slabUv = vec2(vRoadWorld.x, -vRoadWorld.z) / roadRepeat;
    float row = floor(slabUv.y * ${PAVING_SLABS.rows.toFixed(1)});
    float shift = mod(row, 2.0) > 0.5 ? 0.5 : 0.0;
    float col = floor(slabUv.x * ${PAVING_SLABS.across.toFixed(1)} - shift);
    float slab = roadHash(vec2(col, row) + 0.37);
    diffuseColor.rgb *= 0.9 + 0.2 * slab;
    diffuseColor.rgb *= mix(vec3(0.98, 0.99, 1.02), vec3(1.02, 1.0, 0.97), roadHash(vec2(row, col)));
    diffuseColor.rgb *= 0.94 + 0.12 * roadNoise(vRoadWorld.xz / 6.0);
  `,
  kerb: /* glsl */ `
    diffuseColor.rgb = mix(vec3(0.52), diffuseColor.rgb, 0.32);
    diffuseColor.rgb *= 0.94 + 0.1 * roadNoise(vRoadWorld.xz * 1.7 + vRoadWorld.y);
  `,
  paint: "",
  grass: /* glsl */ `
    diffuseColor.rgb *= 0.75 + 0.35 * roadNoise(vRoadWorld.xz / 0.7);
    diffuseColor.rgb *= 0.9 + 0.2 * roadNoise(vRoadWorld.xz / 7.0);
  `,
  // The mower drives up and down: a light and a dark stripe, each 5.5 m wide.
  mown: /* glsl */ `
    float stripe = smoothstep(-0.06, 0.06, sin(vRoadAcross.x * 3.14159265 / 5.5));
    diffuseColor.rgb *= mix(0.88, 1.08, stripe);
    diffuseColor.rgb *= 0.86 + 0.16 * roadNoise(vRoadWorld.xz / 0.15);
    diffuseColor.rgb *= 0.92 + 0.16 * roadNoise(vRoadWorld.xz / 6.0);
  `,
  rubber: /* glsl */ `
    diffuseColor.rgb *= 0.88 + 0.16 * roadNoise(vRoadWorld.xz * 8.0);
    diffuseColor.rgb *= 0.92 + 0.14 * roadNoise(vRoadWorld.xz / 5.0);
  `,
};

interface ShaderSource {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, { value: unknown }>;
}

/** Replaces the anchor or throws, so a three.js update that moves an anchor fails the tests. */
function inject(source: string, anchor: string, code: string): string {
  if (!source.includes(anchor)) throw new Error(`Shader anchor ${anchor} not found.`);
  return source.replace(anchor, code);
}

/**
 * Adds the look of the spec to the standard shader: world position and the offset across the
 * road go to the fragment shader, which removes part of the texture colour and varies it.
 */
export function patchShader(shader: ShaderSource, spec: RoadMaterialSpec, fade: boolean): void {
  plainBatching(shader);
  shader.uniforms.roadRepeat = { value: [spec.repeat, spec.repeatZ ?? spec.repeat] };
  shader.uniforms.roadDesaturate = { value: spec.desaturate };
  shader.vertexShader = inject(
    inject(
      shader.vertexShader,
      "#include <common>",
      "#include <common>\nattribute vec2 across;\nvarying vec2 vRoadAcross;\nvarying vec3 vRoadWorld;",
    ),
    "#include <begin_vertex>",
    "#include <begin_vertex>\nvRoadAcross = across;\nvRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
  );
  const head = `#include <common>
uniform vec2 roadRepeat;
uniform float roadDesaturate;
varying vec2 vRoadAcross;
varying vec3 vRoadWorld;
${NOISE}
${spec.look === "asphalt" ? ASPHALT_REPAIRS : ""}`;
  const look = `#include <roughnessmap_fragment>
{
  float grey = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey), roadDesaturate);
${LOOKS[spec.look]}
}`;
  shader.fragmentShader = inject(
    inject(shader.fragmentShader, "#include <common>", head),
    "#include <roughnessmap_fragment>",
    look,
  );
  if (fade) {
    shader.fragmentShader = inject(
      shader.fragmentShader,
      "#include <alphahash_fragment>",
      `
      diffuseColor.a *= 1.0 - smoothstep(${ROAD_FADE.start.toFixed(1)}, ${ROAD_FADE.end.toFixed(1)},
        distance(vRoadWorld.xz, cameraPosition.xz));
      #include <alphahash_fragment>`,
    );
  }
}

/** One material per surface; a given texture is tinted by the colour and varied by the look. */
export function createRoadMaterials(
  textures: Partial<Record<RoadMaterial, Texture>>,
  fade = false,
): Record<RoadMaterial, MeshStandardMaterial> {
  const make = (name: RoadMaterial) => {
    const spec = ROAD_MATERIALS[name];
    const map = textures[name] ?? null;
    if (map) {
      map.wrapS = RepeatWrapping;
      map.wrapT = RepeatWrapping;
      map.colorSpace = SRGBColorSpace;
      map.anisotropy = 8;
    }
    const material = new MeshStandardMaterial({
      color: spec.color,
      map,
      // Blended, not dropped pixel by pixel: that broke the far streets up into dots.
      transparent: fade,
      roughness: spec.roughness,
      polygonOffset: true,
      polygonOffsetFactor: spec.offset,
      polygonOffsetUnits: 4 * spec.offset,
    });
    material.name = `roads ${name}`;
    material.onBeforeCompile = (shader) => patchShader(shader, spec, fade);
    material.customProgramCacheKey = () => `roads-${spec.look}-${fade}`;
    return material;
  };
  return Object.fromEntries(
    (Object.keys(ROAD_MATERIALS) as RoadMaterial[]).map((name) => [name, make(name)]),
  ) as Record<RoadMaterial, MeshStandardMaterial>;
}

/**
 * Puts the pictures of all surfaces on the graphics card while the game loads (REQ-073). Without
 * it the first path in view stopped the frame for about 100 ms.
 */
export function uploadRoadTextures(
  materials: Readonly<Record<RoadMaterial, MeshStandardMaterial>>,
  upload: (texture: Texture) => void,
): void {
  for (const { map } of Object.values(materials)) if (map) upload(map);
}
