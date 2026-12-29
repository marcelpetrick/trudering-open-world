// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the manhole covers of high quality. Each is one square on the street, and the shader of
// the markings draws the round cast iron on it. So a cover costs no picture and no draw call.
import type { Material, Mesh, WebGLProgramParametersWithUniforms } from "three";
import { lookQuality } from "../look/settings";

type HeightAt = (x: number, z: number) => number;

/** Half of the edge of the square, in metres: the ring around the cover and room for a soft edge. */
const HALF = 0.5;
/** The attribute "across" holds the metres from the middle plus this. On a line it is 0. */
const MARK = 10;
/** The slope is measured this far from the middle (m), so that a kerb beside the cover is not in it. */
const REACH = 0.1;
/** No street is as steep as this. What is steeper is a kerb. */
const STEEPEST = 0.15;

/** Whether this page has the covers of high quality. Tests and tools without a page have not. */
export const hasIronCovers = () => typeof window !== "undefined" && lookQuality() === "high";

function slope(before: number, after: number): number {
  const rise = (after - before) / (2 * REACH);
  return Math.abs(rise) < STEEPEST ? rise : 0;
}

/** The corners of the square around (x, z), along the slope of the street, with their "across". */
export function coverCorners(x: number, z: number, heightAt: HeightAt) {
  const y = heightAt(x, z);
  const alongX = slope(heightAt(x - REACH, z), heightAt(x + REACH, z));
  const alongZ = slope(heightAt(x, z - REACH), heightAt(x, z + REACH));
  return [-HALF, HALF].flatMap((dz) =>
    [-HALF, HALF].map((dx) => ({
      at: [x + dx, y + alongX * dx + alongZ * dz, z + dz] as const,
      across: [MARK + dx, MARK + dz] as const,
    })),
  );
}

/** Colour, roughness and relief. The light comes later, so a cover is dark at night. */
const IRON = /* glsl */ `
bool onCover = vRoadAcross.x > ${(MARK / 2).toFixed(1)};
vec2 coverRise = vec2(0.0);
{
  vec2 place = vRoadAcross - ${MARK.toFixed(1)};
  vec2 pixel = fwidth(vRoadWorld.xz);
  float metre = max(max(pixel.x, pixel.y), 0.0005);
  if (onCover) {
    float away = length(place);
    // The studs become one grey before they are thinner than two pixels.
    float fine = 1.0 - smoothstep(0.010, 0.022, metre);
    float grit = roadNoise(vRoadWorld.xz * 60.0);
    float dirt = roadNoise(vRoadWorld.xz * 5.0);
    // Studs of 24 mm, one in each 40 mm, between the plate in the middle and the rim.
    vec2 stud = (fract(place / 0.04) - 0.5) * 0.04;
    vec2 side = abs(stud);
    float inside = 0.012 - max(side.x, side.y);
    float field = smoothstep(0.076, 0.080, away) * (1.0 - smoothstep(0.250, 0.254, away));
    float top = mix(1.0, smoothstep(-0.5 * metre, 0.004 + 0.5 * metre, inside), field);
    float bevel = step(0.0, inside) * step(inside, 0.004) * field * fine;
    coverRise = -0.8 * bevel * (side.x > side.y ? vec2(sign(stud.x), 0.0) : vec2(0.0, sign(stud.y)));
    // The studs cover a third of their field.
    top = mix(mix(1.0, 0.36, field), top, fine);
    // A groove around the plate in the middle.
    float groove = 1.0 - smoothstep(0.003, 0.005 + metre, abs(away - 0.066));
    top *= 1.0 - groove * mix(0.3, 1.0, fine);
    vec3 iron = mix(vec3(0.008, 0.007, 0.007), vec3(0.040, 0.037, 0.034), top);
    iron *= 0.75 + 0.3 * grit + 0.2 * dirt;
    // The gap between the cover and its frame.
    float gap = 1.0 - smoothstep(0.004, 0.006 + metre, abs(away - 0.306));
    iron *= 1.0 - 0.9 * gap * (1.0 - smoothstep(0.02, 0.10, metre));
    // The ring of concrete around the frame, with a dark joint on both sides.
    float ring = smoothstep(-metre, metre, away - 0.350);
    float joint = max(1.0 - smoothstep(0.003, 0.006 + metre, abs(away - 0.353)), smoothstep(0.434, 0.445, away));
    vec3 concrete = vec3(0.150, 0.144, 0.132) * (0.68 + 0.3 * roadNoise(vRoadWorld.xz * 95.0) + 0.34 * dirt);
    concrete *= 1.0 - 0.55 * joint * fine;
    diffuseColor.rgb = mix(iron, concrete, ring);
    roughnessFactor = mix(mix(0.85, 0.5, top), 0.95, ring);
    // From afar a cover is less than a pixel high, so it goes before it can flicker.
    diffuseColor.a *= smoothstep(-metre, metre, 0.445 - away) * (1.0 - smoothstep(0.25, 0.70, metre));
    if (diffuseColor.a < 0.01) discard;
  }
}
`;

const RELIEF = /* glsl */ `
if (onCover) normal = normalize(normal - (viewMatrix * vec4(coverRise.x, 0.0, coverRise.y, 0.0)).xyz);
// The lines take no shadow, but a light cover in the shade of a tree would look lit.
bool coverShadow = receiveShadow && onCover;
#define receiveShadow coverShadow
`;

function after(source: string, anchor: string, code: string): string {
  if (!source.includes(anchor)) throw new Error(`Shader anchor ${anchor} not found.`);
  return source.replace(anchor, () => anchor + code);
}

/** Lets the markings `mesh` draw the squares of coverCorners as covers of cast iron. */
export function castCovers(mesh: Mesh, material: Material): void {
  const compile = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer) => {
    compile(shader, renderer);
    // The fade of the street is in the alpha by now.
    const cast = after(shader.fragmentShader, "#include <metalnessmap_fragment>", IRON);
    shader.fragmentShader = after(cast, "#include <normal_fragment_maps>", RELIEF);
  };
  material.customProgramCacheKey = () => "markings-iron-covers";
  mesh.receiveShadow = true;
}
