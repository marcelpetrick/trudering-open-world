// SPDX-License-Identifier: GPL-3.0-or-later
// needs a GPU: feeds facade vertex attributes into Three.js WebGL material shaders.
import { MeshStandardMaterial, type WebGLProgramParametersWithUniforms } from "three";
import { GLOW_FUNCTIONS, GLOW_ON_WALL, glowUniforms } from "../night/windowGlow";
import { STOREY_HEIGHT } from "./facade";
import { DOOR_SILL, GARAGE_SILL, PIPE_ASIDE, PIPE_HALF, PUBLIC_MARK } from "./facadeGeometry";
import { inject } from "./groundMaterial";
import { plainBatching } from "./plainBatching";
import { WALL_SURFACES, type HouseSurfaces } from "./surfaces";

const LAYER = Object.fromEntries(WALL_SURFACES.map((name, layer) => [name, layer])) as Record<
  (typeof WALL_SURFACES)[number],
  number
>;
const STOREY = STOREY_HEIGHT.toFixed(2);

/** Shared by the walls, plinths and roofs: the images, their relief and small helpers. */
const surfaceShader = (relief: boolean) => `
uniform highp sampler2DArray lookWallColours;
uniform float lookWallReady[${WALL_SURFACES.length}];
${
  relief
    ? `uniform highp sampler2DArray lookWallNormals;
uniform float lookWallRelief[${WALL_SURFACES.length}];`
    : ""
}

// Brightness and tint of a finish relative to its mean (0.35, linear); 1 without its image.
vec3 lookSurface(int layer, vec2 uv) {
  vec3 image = texture(lookWallColours, vec3(uv.x, -uv.y, float(layer))).rgb / 0.35;
  return mix(vec3(1.0), image, lookWallReady[layer]);
}

// Slope of the relief of a finish: x to the right, y up; flat without its image.
vec2 lookSlope(int layer, vec2 uv) {
  ${
    relief
      ? "return (texture(lookWallNormals, vec3(uv.x, -uv.y, float(layer))).xy * 2.0 - 1.0) * lookWallRelief[layer];"
      : "return vec2(0.0);"
  }
}

// A number from 0 to 1 that differs per building and use; whole seeds keep it stable.
float lookPick(float seed, float use) {
  return fract(seed * 0.6180340 + use * 0.7548777);
}

float lookHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float lookNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(lookHash(vec3(i, 1.0)), lookHash(vec3(i + vec2(1.0, 0.0), 1.0)), f.x),
    mix(lookHash(vec3(i + vec2(0.0, 1.0), 1.0)), lookHash(vec3(i + vec2(1.0), 1.0)), f.x), f.y);
}

float lookCourse(vec2 uv, vec2 dimensions, vec2 joints, vec2 aa) {
  float row = floor(uv.y / dimensions.y);
  vec2 offset = vec2(mod(row, 2.0) * dimensions.x * 0.5, 0.0);
  vec2 place = mod(uv + offset, dimensions);
  vec2 edges = smoothstep(joints - aa, joints + aa, min(place, dimensions - place));
  return edges.x * edges.y;
}

float lookBox(vec2 p, vec2 halfSize, vec2 aa) {
  vec2 rect = 1.0 - smoothstep(halfSize - aa, halfSize + aa, abs(p));
  return rect.x * rect.y;
}`;

/**
 * REQ-079: glass mirrors the sky, on high only. The light of the sky is far too weak for that, so
 * the mirror of a pane gets more of it. Low down it shows the dark line of the houses and trees
 * across the street, higher up the sky with some clouds. All of it follows the light of the sky. That
 * light is the dimmed sky of the day, so at night the pane adds nothing to it: it would look lit.
 */
const MIRROR = (glass: string, seed: string) => `
        #ifdef USE_ENVMAP
        if (${glass} > 0.01) {
          vec3 mirrored = transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, normal), viewMatrix);
          float around = atan(mirrored.z, mirrored.x);
          float roofs = 0.05 + 0.16 * lookNoise(vec2(around * 7.0 + ${seed}, 3.0));
          float open = smoothstep(roofs - 0.015, roofs + 0.015, mirrored.y);
          vec2 cloudy = mirrored.xz / max(mirrored.y + 0.12, 0.12);
          float cloud = smoothstep(0.45, 0.8, lookNoise(cloudy * 1.7) * 0.65 + lookNoise(cloudy * 4.3) * 0.35);
          vec3 view = mix(vec3(0.55, 0.57, 0.54),
            mix(mix(vec3(3.2), vec3(5.4, 4.9, 4.5), cloud), vec3(1.0), lookNight), open);
          radiance *= mix(vec3(1.0), view, ${glass});
        }
        #endif
        #include <lights_fragment_end>`;

/** Puts each piece of code in the place of its anchor, or throws without the anchor. */
const patched = (source: string, steps: readonly (readonly [anchor: string, code: string])[]) =>
  steps.reduce((text, [anchor, code]) => inject(text, anchor, code), source);

/** Gives a material the images and the renderer that copies them to the graphics card. */
function useSurfaces(
  material: MeshStandardMaterial,
  surfaces: HouseSurfaces,
  key: string,
  compile: (shader: WebGLProgramParametersWithUniforms) => void,
) {
  material.customProgramCacheKey = () => `${key}-${surfaces.relief}`;
  material.onBeforeCompile = (shader, renderer) => {
    surfaces.attach(renderer);
    Object.assign(shader.uniforms, surfaces.uniforms);
    plainBatching(shader);
    compile(shader);
  };
}

/** Wall finishes: 0 plaster, 1 brick, 2 clinker, 3 wood, 4 concrete (WALL_MATERIALS). */
const WALL_FINISH = `
        // The finish: brightness, tint and relief come from the image, the colour from the data.
        // Until the image arrives (or when it is missing) the courses and boards are drawn.
        vec3 wall = vLookFacadeColor.rgb;
        vec3 image = vec3(1.0);
        vec2 slope = vec2(0.0);
        float drawn = 1.0;
        if (finish < 0.5 || (finish > 3.5 && !large)) {
          int layer = lookPick(seed, 3.0) < 0.35 ? ${LAYER["plaster-smooth"]} : ${LAYER["plaster-rough"]};
          image = lookSurface(layer, uv / 2.4);
          slope = lookSlope(layer, uv / 2.4) * (layer == ${LAYER["plaster-smooth"]} ? 3.0 : 1.7);
        } else if (finish < 2.5) {
          float clinker = step(1.5, finish);
          int layer = clinker > 0.5 ? ${LAYER.clinker} : ${LAYER.brick};
          vec2 place = uv / mix(2.5, 1.35, clinker);
          image = lookSurface(layer, place);
          slope = lookSlope(layer, place) * 1.5;
          vec2 brickSize = mix(vec2(0.252, 0.079), vec2(0.224, 0.061), clinker);
          float brick = lookCourse(uv, brickSize, vec2(0.006, 0.005), metreAA);
          vec2 masonry = floor(vec2(uv.x + mod(floor(uv.y / brickSize.y), 2.0) * brickSize.x * 0.5, uv.y) / brickSize);
          float tone = lookHash(vec3(masonry, 3.0));
          vec3 mortar = mix(wall * 0.72, vec3(0.34, 0.30, 0.25), 0.60 - 0.24 * clinker);
          vec3 courses = mix(mortar, wall * (0.84 + tone * 0.3), brick);
          wall = mix(wall, courses, detail * (1.0 - lookWallReady[layer]));
        } else if (finish < 3.5) {
          // Boards stand upright on most sheds and lie flat on the others.
          bool upright = lookPick(seed, 5.0) < 0.7;
          vec2 place = (upright ? uv.yx : uv) / 1.25;
          image = lookSurface(${LAYER.wood}, place);
          slope = lookSlope(${LAYER.wood}, place) * 1.4;
          if (upright) slope = slope.yx;
          float along = upright ? uv.x : uv.y;
          float joint = smoothstep(0.009, 0.012 + metreAA.x, abs(mod(along, 0.14) - 0.07));
          float board = 0.91 + 0.16 * lookHash(vec3(floor(along / 0.14), seed, 2.0));
          wall *= mix(1.0, mix(0.58, board, joint), detail * (1.0 - lookWallReady[${LAYER.wood}]));
        } else {
          image = mix(vec3(1.0), lookSurface(${LAYER.plinth}, uv / 2.6), 0.4);
          slope = lookSlope(${LAYER.plinth}, uv / 2.6) * 0.7;
          float panel = lookCourse(uv + vec2(0.0, 0.02), vec2(2.4, 1.5), vec2(0.008), metreAA);
          wall *= mix(1.0, mix(0.72, 1.0, panel), detail);
        }
        wall *= mix(vec3(1.0), image, 0.25 + 0.75 * detail);
        // Weather: wide soft stains, splash water above the plinth and streaks below the sills.
        float stains = lookNoise(uv * vec2(0.45, 0.23) + seed) * 0.65 + lookNoise(uv * vec2(1.9, 0.8) + seed) * 0.35;
        wall *= 0.93 + 0.11 * stains;
        float splash = exp(-max(facadeV - 0.35, 0.0) / 0.28) * (0.35 + 0.65 * lookNoise(uv * vec2(2.6, 5.0)));
        wall *= mix(vec3(1.0), vec3(0.72, 0.70, 0.62), splash * 0.6);`;

/**
 * REQ-079: the downpipe beside the end of a wall, on high only. It stands 7 cm in front of the wall
 * with a clip every 2 m, and its shade lies beside it. lookDoor.x holds its place (facadeGeometry.ts).
 * At a flat angle it stops at the end of its wall, or it would slide off and vanish.
 */
const DOWNPIPE = `
        float piped = step(0.05, vLookDoor.x) * (1.0 - hasDoor) * step(0.12, facadeV);
        float pipeShift = clamp(slide.x * 0.07, -${(PIPE_ASIDE - PIPE_HALF).toFixed(3)}, ${(PIPE_ASIDE - PIPE_HALF).toFixed(3)});
        vec2 pipeCell = vec2(uv.x - vLookDoor.x - pipeShift, facadeV - slide.y * 0.07);
        float clip = step(abs(mod(pipeCell.y, 2.0) - 1.0), 0.02);
        float pipeShade = 1.0 - smoothstep(0.03, 0.13, abs(uv.x - vLookDoor.x + 0.03));
        surface *= 1.0 - 0.3 * piped * pipeShade;
        float pipeHalf = 0.05 + ${(PIPE_HALF - 0.05).toFixed(3)} * clip;
        float pipe = piped * (1.0 - smoothstep(pipeHalf - metreAA.x, pipeHalf + metreAA.x, abs(pipeCell.x)));
        float pipePick = lookPick(seed, 11.0);
        vec3 pipeColour = pipePick < 0.6 ? vec3(0.30, 0.31, 0.32)
          : pipePick < 0.85 ? vec3(0.155, 0.080, 0.045) : vec3(0.62, 0.61, 0.58);
        surface = mix(surface, pipeColour * (1.0 - 0.25 * clip), pipe);`;

/**
 * Colours and metre-scale detail for the merged wall mesh. Windows, frames, curtains, shutters
 * and doors are drawn per window bay; they lie behind the wall plane, so they shift with the
 * view like real reveals.
 */
export function createFacadeMaterial(surfaces: HouseSurfaces) {
  const material = new MeshStandardMaterial({ roughness: 0.93, vertexColors: true });
  useSurfaces(material, surfaces, "look-facade", (shader) => {
    Object.assign(shader.uniforms, glowUniforms);
    shader.vertexShader = patched(shader.vertexShader, [
      [
        "#include <common>",
        `#include <common>
        attribute vec4 lookFacadeLayout;
        attribute vec3 lookFacadeColor;
        attribute vec4 lookWallStyle;
        attribute vec4 lookDoor;
        varying vec4 vLookFacadeLayout;
        varying vec4 vLookFacadeColor;
        varying vec4 vLookWallStyle;
        varying vec4 vLookDoor;`,
      ],
      [
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vLookFacadeLayout = lookFacadeLayout;
        // The fourth number tells the walls of a house apart, 0 to 15: it comes from their bay width.
        vLookFacadeColor = vec4(lookFacadeColor, floor(16.0 * fract(lookFacadeLayout.z * 37.7)));
        vLookWallStyle = lookWallStyle;
        vLookDoor = lookDoor;`,
      ],
    ]);
    shader.fragmentShader = patched(shader.fragmentShader, [
      [
        "#include <common>",
        `#include <common>
        varying vec4 vLookFacadeLayout;
        varying vec4 vLookFacadeColor;
        varying vec4 vLookWallStyle;
        varying vec4 vLookDoor;
        uniform float lookNight;
        ${surfaceShader(surfaces.relief)}
        ${GLOW_FUNCTIONS}`,
      ],
      [
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 uv = vLookFacadeLayout.xy;
        float facadeV = uv.y;
        vec2 metreAA = clamp(fwidth(uv), vec2(0.002), vec2(0.18));
        // Interpolation can move a whole number a little, so round it.
        vec4 wallStyle = floor(vLookWallStyle + 0.5);
        float finish = wallStyle.x;
        float seed = wallStyle.w;
        float detail = 1.0 - smoothstep(25.0, 115.0, length(vViewPosition));
        // The wall axes in view space, and how far the view slides per metre behind the wall.
        vec3 lookOut = normalize(vNormal);
        // A flat cap on a parapet has no upright axis; any fixed one does.
        vec3 upright = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
        if (abs(dot(upright, lookOut)) > 0.99) upright = (viewMatrix * vec4(0.0, 0.0, -1.0, 0.0)).xyz;
        vec3 lookRight = normalize(cross(upright, lookOut));
        vec3 lookUp = cross(lookOut, lookRight);
        vec3 eye = normalize(vViewPosition);
        vec2 slide = -vec2(dot(eye, lookRight), dot(eye, lookUp)) / max(dot(eye, lookOut), 0.2);

        float garage = step(vLookDoor.z, -0.5);
        // On a slope the door stands higher in the wall (vLookDoor.w).
        float threshold = mix(${DOOR_SILL.toFixed(2)}, ${GARAGE_SILL.toFixed(2)}, garage) + vLookDoor.w;
        vec2 doorHalf = vec2(vLookDoor.y, abs(vLookDoor.z)) * 0.5;
        vec2 doorCell = uv - vec2(vLookDoor.x, doorHalf.y + threshold);
        float hasDoor = step(0.5, vLookDoor.y);
        float casing = lookBox(doorCell, doorHalf + vec2(0.09, 0.08), metreAA) * hasDoor;
        float doorway = lookBox(doorCell, doorHalf, metreAA) * hasDoor;

        float bay = max(vLookFacadeLayout.z, 0.01);
        // A whole number, rounded: 3.0000001 storeys would draw scraps of a fourth.
        float storeys = floor(vLookFacadeLayout.w + 0.5);
        // The rest is the mark of a public building, for the lit windows.
        bool publicUse = vLookFacadeLayout.w - storeys > ${(PUBLIC_MARK / 2).toFixed(3)};
        float storey = floor(facadeV / ${STOREY});
        float column = floor(uv.x / bay);
        vec2 cell = vec2(uv.x - (column + 0.5) * bay, facadeV - (storey + 0.52) * ${STOREY});
        // Schools, halls and offices have wide windows, homes have smaller ones.
        bool large = finish > 3.5 && storeys > 0.5 && garage < 0.5 && bay > 2.2;
        float shuttered = wallStyle.y;
        float french = wallStyle.z * step(0.5, storey);
        vec2 windowHalf = vec2(min(0.5 + 0.2 * lookPick(seed, 1.0), bay * 0.3), 0.62 + 0.08 * lookPick(seed, 2.0));
        if (large) windowHalf = vec2(min(1.3, bay * 0.41), 0.8);
        // Two leaves, each half a window wide, must fit beside the window.
        if (shuttered > 0.5) windowHalf.x = min(windowHalf.x, bay * 0.25 - 0.05);
        if (french > 0.5) {
          windowHalf.y = 1.06;
          cell.y += 0.36;
        }
        // A window whose glass or shutters would touch the door gives way to it.
        float windowReach = windowHalf.x * (1.0 + shuttered) + 0.16;
        float windowMiddle = (storey + 0.52) * ${STOREY} - 0.36 * french;
        float doorBay = hasDoor *
          (1.0 - step(doorHalf.y + 0.08 + windowHalf.y + 0.16, abs(windowMiddle - doorHalf.y - threshold))) *
          (1.0 - step(doorHalf.x + 0.09 + windowReach, abs((column + 0.5) * bay - vLookDoor.x)));
        float windowVisible = step(0.0, facadeV) * (1.0 - step(storeys, storey)) *
          step(1.35, bay) * (1.0 - casing) * (1.0 - doorBay);
        float opening = lookBox(cell, windowHalf, metreAA) * windowVisible;
        ${WALL_FINISH}
        float below = -windowHalf.y - cell.y;
        float streaks = step(0.0, below) * exp(-below / 0.4) * windowVisible * step(abs(cell.x), windowHalf.x + 0.1) *
          lookNoise(vec2(uv.x * 14.0, storey + seed)) * (1.0 - french);
        wall *= 1.0 - 0.16 * streaks;
        // Ground occlusion; the pipeline bakes only the eave term into the vertex colour.
        wall *= 1.0 - 0.35 * exp(-max(facadeV, 0.0) / 1.5);

        // Some rendered houses have a pale band around the windows.
        float band = step(finish, 0.5) * (1.0 - shuttered) * (1.0 - french) * step(lookPick(seed, 4.0), 0.45);
        vec3 surface = mix(wall, mix(wall, vec3(0.86, 0.85, 0.81), 0.7),
          band * lookBox(cell, windowHalf + 0.12, metreAA) * windowVisible);
        float wallRough = 0.93;

        // The window: a reveal 13 cm deep, the frame with its sashes, glass and what is behind it.
        vec2 pane = cell + slide * 0.13;
        float inside = lookBox(pane, windowHalf, metreAA);
        float soffit = smoothstep(windowHalf.y - metreAA.y, windowHalf.y + metreAA.y, pane.y);
        vec3 reveal = wall * mix(0.62, 0.36, soffit);
        float sashes = large ? 3.0 : french > 0.5 || windowHalf.x > 0.46 ? 2.0 : 1.0;
        float sashWidth = 2.0 * windowHalf.x / sashes;
        float sashEdge = abs(fract((pane.x + windowHalf.x) / sashWidth + 0.5) - 0.5) * sashWidth;
        vec2 frameHalf = windowHalf - vec2(0.06, 0.065);
        float glass = lookBox(pane, frameHalf, metreAA) *
          smoothstep(0.042 - metreAA.x, 0.042 + metreAA.x, sashEdge);
        if (large) glass *= smoothstep(0.03 - metreAA.y, 0.03 + metreAA.y, abs(pane.y - 0.28));
        float woodFrame = lookPick(seed, 6.0);
        vec3 frameColour = large || woodFrame < 0.68 ? vec3(0.80, 0.80, 0.77)
          : woodFrame < 0.9 ? vec3(0.16, 0.085, 0.045) : vec3(0.085, 0.095, 0.105);
        float windowHash = lookHash(vec3(column, storey, seed));
        vec2 room = cell + slide * 0.32;
        float fold = 0.88 + 0.12 * cos(room.x * 58.0) * (1.0 - smoothstep(0.01, 0.05, metreAA.x));
        float drapes = step(0.45, windowHash) * smoothstep(0.52, 0.6, abs(room.x) / windowHalf.x);
        float net = step(0.72, windowHash) * 0.7;
        vec3 behind = mix(vec3(0.030, 0.032, 0.036), vec3(0.075, 0.070, 0.060), smoothstep(-windowHalf.y, windowHalf.y, room.y));
        behind = mix(behind, vec3(0.36, 0.35, 0.32) * fold, large ? 0.0 : max(drapes, net));
        vec3 windowColour = mix(frameColour, behind, glass);
        // Light falls in from above: the lintel and the sides shade the frame and the glass.
        windowColour *= 1.0 - 0.5 * smoothstep(windowHalf.y - 0.2, windowHalf.y, pane.y)
          - 0.2 * smoothstep(windowHalf.x - 0.12, windowHalf.x, abs(pane.x));
        // Roller shutters, on houses without wing shutters; some are partly down.
        float rolled = step(0.80, fract(windowHash * 7.0)) * (1.0 - shuttered) * (large ? 0.0 : 1.0);
        vec2 slats = cell + slide * 0.07;
        float drop = windowHalf.y * (1.0 - 2.0 * (0.25 + 0.75 * fract(windowHash * 31.0)));
        rolled *= smoothstep(drop - metreAA.y, drop + metreAA.y, slats.y);
        float slat = fract(slats.y / 0.052);
        float slatFade = 1.0 - smoothstep(0.012, 0.05, metreAA.y);
        vec3 slatColour = mix(vec3(0.62, 0.61, 0.57), vec3(0.40, 0.37, 0.32), step(0.6, lookPick(seed, 7.0)));
        slatColour *= 1.0 - 0.45 * slatFade * smoothstep(0.75, 1.0, slat);
        windowColour = mix(windowColour, slatColour * (1.0 - 0.4 * smoothstep(windowHalf.y - 0.15, windowHalf.y, slats.y)), rolled);
        glass *= (1.0 - rolled) * inside * opening;
        surface = mix(surface, mix(reveal, windowColour, inside), opening);

        // Sill with its shadow.
        float sill = lookBox(cell + vec2(0.0, windowHalf.y + 0.02), vec2(windowHalf.x + 0.06, 0.028), metreAA) * windowVisible;
        float sillShade = lookBox(cell + vec2(0.0, windowHalf.y + 0.085), vec2(windowHalf.x + 0.05, 0.05), metreAA + 0.025) * windowVisible;
        surface *= 1.0 - 0.3 * sillShade * (1.0 - opening);
        surface = mix(surface, vec3(0.52, 0.51, 0.48), sill);

        // Wing shutters: a frame with louvres, wide enough to close the window.
        vec2 leaf = vec2(abs(cell.x) - windowHalf.x * 1.5 - 0.035, cell.y);
        vec2 leafHalf = vec2(windowHalf.x * 0.5 - 0.005, windowHalf.y + 0.01);
        float shade = lookBox(leaf + vec2(-0.02, 0.04), leafHalf + 0.02, metreAA + 0.035) * shuttered * windowVisible;
        surface *= 1.0 - 0.38 * shade * (1.0 - opening);
        float shutters = lookBox(leaf, leafHalf, metreAA) * shuttered * windowVisible;
        float louvred = lookBox(leaf, leafHalf - 0.055, metreAA) * step(0.05, abs(leaf.y));
        float louvre = fract(leaf.y / 0.055);
        float shutterPick = lookPick(seed, 8.0);
        vec3 shutterColour = shutterPick < 0.4 ? vec3(0.050, 0.115, 0.070)
          : shutterPick < 0.7 ? vec3(0.150, 0.070, 0.036)
          : shutterPick < 0.85 ? vec3(0.150, 0.190, 0.215) : vec3(0.230, 0.055, 0.045);
        shutterColour *= mix(1.0, mix(0.72, 0.45 + 0.7 * (1.0 - louvre), slatFade), louvred);
        surface = mix(surface, shutterColour, shutters);

        // French doors upstairs have a railing in front of them.
        vec2 rail = cell - slide * 0.07 + vec2(0.0, windowHalf.y);
        float railWidth = windowHalf.x + 0.07;
        float bars = lookBox(rail - vec2(0.0, 0.93), vec2(railWidth, 0.022), metreAA);
        bars = max(bars, lookBox(rail - vec2(0.0, 0.09), vec2(railWidth, 0.014), metreAA));
        float rod = 1.0 - smoothstep(0.008, 0.008 + metreAA.x, abs(mod(rail.x, 0.11) - 0.055));
        rod = mix(rod, 0.17, smoothstep(0.02, 0.06, metreAA.x));
        bars = max(bars, lookBox(rail - vec2(0.0, 0.5), vec2(railWidth, 0.42), metreAA) * rod);
        bars *= french * windowVisible;
        surface = mix(surface, lookPick(seed, 9.0) < 0.6 ? vec3(0.10, 0.105, 0.11) : vec3(0.70, 0.70, 0.67), bars);
        glass *= (1.0 - bars) * (1.0 - sill);

        ${surfaces.relief ? DOWNPIPE : "float pipe = 0.0;"}

        // Doors: a casing, a leaf 10 cm behind the wall, and sectional doors on garages.
        float doorPick = lookPick(seed, 10.0);
        vec3 casingColour = finish < 0.5 ? mix(wall, vec3(0.80, 0.79, 0.75), 0.75) : vec3(0.52, 0.49, 0.43);
        surface = mix(surface, mix(casingColour, vec3(0.42, 0.42, 0.40), garage), casing);
        vec2 leafCell = doorCell + slide * 0.10;
        float leafInside = lookBox(leafCell, doorHalf, metreAA);
        // A wide house door has two leaves that are mostly glass; their handles meet in the middle.
        float twoLeaves = step(1.0, doorHalf.x) * (1.0 - garage);
        float seam = lookBox(leafCell, vec2(0.012, doorHalf.y), metreAA) * twoLeaves;
        float leafWidth = mix(doorHalf.x, doorHalf.x * 0.5, twoLeaves);
        leafCell.x = mix(leafCell.x, leafWidth - abs(leafCell.x), twoLeaves);
        vec3 timber = doorPick < 0.45 ? vec3(0.190, 0.095, 0.045)
          : doorPick < 0.65 ? vec3(0.095, 0.055, 0.032)
          : doorPick < 0.8 ? vec3(0.62, 0.61, 0.57)
          : doorPick < 0.92 ? vec3(0.075, 0.085, 0.095) : vec3(0.045, 0.100, 0.062);
        float panels = lookBox(vec2(leafCell.x, abs(leafCell.y + 0.42) - 0.23), vec2(leafWidth - 0.17, 0.17), metreAA);
        float panelRim = lookBox(vec2(leafCell.x, abs(leafCell.y + 0.42) - 0.23), vec2(leafWidth - 0.145, 0.195), metreAA) - panels;
        float light = lookBox(leafCell - vec2(0.0, 0.46), vec2(leafWidth - 0.19, 0.36), metreAA);
        light = max(light, panels * twoLeaves);
        float handle = lookBox(leafCell - vec2(leafWidth - 0.1, 0.0), vec2(0.018, 0.09), metreAA);
        vec3 leafColour = timber * (1.0 - 0.45 * panelRim) * (0.94 + 0.12 * lookNoise(uv * vec2(30.0, 3.0)));
        leafColour = mix(leafColour, vec3(0.11, 0.115, 0.11), light);
        leafColour = mix(leafColour, vec3(0.45, 0.45, 0.43), handle);
        leafColour *= 1.0 - 0.7 * seam;
        float section = abs(fract((leafCell.y + doorHalf.y) / 0.5) - 0.5) * 0.5;
        float groove = 1.0 - smoothstep(0.010, 0.014 + metreAA.y, 0.25 - section);
        vec3 roller = doorPick < 0.45 ? vec3(0.60, 0.60, 0.57)
          : doorPick < 0.7 ? vec3(0.33, 0.34, 0.34)
          : doorPick < 0.88 ? vec3(0.20, 0.115, 0.060) : vec3(0.10, 0.11, 0.12);
        leafColour = mix(leafColour, roller * (1.0 - 0.5 * groove), garage);
        leafColour *= 1.0 - 0.45 * smoothstep(doorHalf.y - 0.22, doorHalf.y, leafCell.y);
        surface = mix(surface, mix(casingColour * 0.45, leafColour, leafInside), doorway);
        float doorGlass = light * leafInside * doorway * (1.0 - garage);
        float stepFace = lookBox(uv - vec2(vLookDoor.x, 0.31 + vLookDoor.w), vec2(doorHalf.x + 0.12, 0.09), metreAA)
          * hasDoor * (1.0 - garage);
        surface = mix(surface, vec3(0.42, 0.40, 0.36) * lookSurface(${LAYER.plinth}, uv / 1.5), stepFace);

        float covered = max(max(max(opening, sill), max(shutters, bars)), max(casing, stepFace));
        float panes = glass;
        glass = max(glass, doorGlass);
        wallRough = mix(wallRough, 0.55, covered);
        covered = max(covered, pipe);
        glass *= 1.0 - pipe;
        slope *= (1.0 - covered) * detail;
        ${surfaces.relief ? "slope.x += pipe * clamp(pipeCell.x / 0.05, -0.9, 0.9);" : ""}
        slope.y += shutters * louvred * slatFade * (0.5 - louvre) * 0.9;
        slope.y += rolled * opening * inside * slatFade * (0.5 - slat) * 0.8;
        // Every pane hangs a little differently, so neighbours mirror another part of the sky.
        slope += glass * (vec2(windowHash, fract(windowHash * 17.0)) - 0.5) * 0.05;
        diffuseColor.rgb *= surface;`,
      ],
      [
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(wallRough, 0.07, glass);`,
      ],
      [
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        ${GLOW_ON_WALL.replace("STOREY", STOREY)}`,
      ],
      [
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        normal = normalize(normal + lookRight * slope.x + lookUp * slope.y);`,
      ],
      [
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
        // Double glazing mirrors more than plaster: two panes with two faces each.
        material.specularColor = mix(material.specularColor, vec3(0.13), glass);
        material.specularColorBlended = mix(material.specularColorBlended, vec3(0.13), glass);`,
      ],
      [
        "#include <lights_fragment_end>",
        surfaces.relief ? MIRROR("glass", "seed") : "#include <lights_fragment_end>",
      ],
    ]);
  });
  return material;
}

/**
 * Roofs: the measured roof colour (vertex colour). Pitched faces get flat interlocking tiles
 * laid along the slope; slate, standing seams and the gravel of flat roofs are drawn.
 */
export function createRoofMaterial(surfaces: HouseSurfaces) {
  const material = new MeshStandardMaterial({ roughness: 0.82, vertexColors: true });
  useSurfaces(material, surfaces, "look-roof", (shader) => {
    if (surfaces.relief) Object.assign(shader.uniforms, glowUniforms);
    shader.vertexShader = patched(shader.vertexShader, [
      [
        "#include <common>",
        `#include <common>
        attribute float lookRoofStyle;
        varying float vLookRoofStyle;
        varying vec3 vLookRoofPosition;
        varying vec3 vLookRoofNormal;`,
      ],
      [
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vLookRoofStyle = lookRoofStyle;
        vLookRoofPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        vLookRoofNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      ],
    ]);
    shader.fragmentShader = patched(shader.fragmentShader, [
      [
        "#include <common>",
        `#include <common>
        varying vec3 vLookRoofPosition;
        varying vec3 vLookRoofNormal;
        varying float vLookRoofStyle;
        uniform sampler2D lookRoofTiles;
        uniform float lookRoofReady;
        ${
          surfaces.relief
            ? `uniform sampler2D lookRoofNormal;
        uniform float lookRoofRelief;
        uniform float lookNight;`
            : ""
        }
        ${surfaceShader(surfaces.relief)}`,
      ],
      [
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 roofNormal = normalize(vLookRoofNormal);
        float pitched = (1.0 - smoothstep(0.96, 0.995, roofNormal.y)) * step(0.25, roofNormal.y);
        vec2 downhill = normalize(roofNormal.xz + vec2(1e-5));
        // Along the eave, and down the slope.
        vec2 roofUv = vec2(dot(vLookRoofPosition.xz, vec2(-downhill.y, downhill.x)),
          dot(vLookRoofPosition.xz, downhill) / max(roofNormal.y, 0.3));
        float roofLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float trim = 0.0;
        #ifdef USE_COLOR_ALPHA
          trim = 1.0 - step(253.5 / 255.0, vColor.a);
        #endif
        float far = length(vViewPosition);
        float fade = 1.0 - smoothstep(60.0, 220.0, far);
        vec2 roofAA = clamp(fwidth(roofUv), vec2(0.002), vec2(0.25));
        float style = floor(vLookRoofStyle + 0.5);
        // The aerial photo is hazy and bluish: give fired clay its colour back, make grey roofs
        // neutral, and darken roofs that the sun bleached in the photo.
        float clay = smoothstep(1.05, 1.35, diffuseColor.r / max(diffuseColor.b, 0.001));
        vec3 roofColour = mix(vec3(roofLuma), diffuseColor.rgb, mix(0.45 * pitched, 1.3, clay));
        roofColour *= mix(vec3(1.0), vec3(1.06, 0.98, 0.78), clay);
        roofColour *= mix(1.0, 0.24 / max(roofLuma, 0.24), pitched * 0.85);
        diffuseColor.rgb = mix(max(roofColour, vec3(0.0)), diffuseColor.rgb, trim);

        // Flat interlocking tiles, about 30 x 34 cm: the image, or drawn courses without it.
        vec2 tileUv = roofUv / 8.0;
        float tile = texture2D(lookRoofTiles, tileUv).g / 0.35;
        float course = fract(roofUv.y / 0.34);
        float joint = abs(fract(roofUv.x / 0.30 + 0.5 * mod(floor(roofUv.y / 0.34), 2.0)) - 0.5) * 0.30;
        float drawnTile = (1.0 - 0.45 * smoothstep(0.82, 1.0, course)) *
          (1.0 - 0.25 * (1.0 - smoothstep(0.006, 0.010 + roofAA.x, joint)));
        drawnTile = mix(drawnTile, 0.93, smoothstep(0.06, 0.2, roofAA.y));
        tile = mix(drawnTile, mix(1.0, tile, 0.45), lookRoofReady);
        // Moss and weather in wide patches, stronger towards the eaves.
        float moss = lookNoise(vLookRoofPosition.xz * 0.35) * 0.6 + lookNoise(roofUv * vec2(1.7, 0.6)) * 0.4;
        tile *= 0.90 + 0.18 * moss;
        float gravel = 0.9 + 0.2 * lookHash(vec3(floor(vLookRoofPosition.xz / 0.05), 5.0)) *
          (1.0 - smoothstep(12.0, 30.0, far));
        gravel *= mix(1.0, lookSurface(${LAYER.plinth}, vLookRoofPosition.xz / 3.1).g, 0.35);

        float slateRow = floor(roofUv.y / 0.25);
        vec2 slateCell = abs(mod(roofUv + vec2(mod(slateRow, 2.0) * 0.16, 0.0), vec2(0.32, 0.25))
          - vec2(0.16, 0.125));
        float slateJoint = max(smoothstep(0.150 - roofAA.x, 0.16, slateCell.x),
          smoothstep(0.118 - roofAA.y, 0.125, slateCell.y));
        float seam = 1.0 - smoothstep(0.008, 0.009 + roofAA.x, abs(mod(roofUv.x, 0.54) - 0.27));
        float finishFade = 1.0 - smoothstep(32.0, 100.0, far);
        float cover = tile;
        if (style > 1.5) cover = 1.0 + seam * 0.24 * finishFade;
        else if (style > 0.5) cover = 1.0 - slateJoint * 0.26 * finishFade;
        cover = mix(gravel, cover, pitched);
        diffuseColor.rgb *= mix(clamp(mix(1.0, cover, fade), 0.25, 1.9), 1.0, trim);

        // Small parts: chimneys of brick, and roof windows that mirror the sky.
        float chimney = trim * step(roofNormal.y, 0.3) * step(vColor.b * 2.5, vColor.r);
        vec2 chimneyUv = vec2(dot(vLookRoofPosition.xz, vec2(-roofNormal.z, roofNormal.x)), vLookRoofPosition.y);
        diffuseColor.rgb *= mix(vec3(1.0), lookSurface(${LAYER.brick}, chimneyUv / 2.5) * 0.8, chimney);
        float roofGlass = trim * step(vColor.r * 2.0, vColor.b);
        diffuseColor.rgb *= mix(1.0, 0.3, roofGlass);
        vec2 roofSlope = vec2(0.0);
        ${
          surfaces.relief
            ? `float tiled = pitched * (1.0 - step(0.5, style)) * (1.0 - trim) * fade;
        roofSlope = (texture2D(lookRoofNormal, tileUv).xy * 2.0 - 1.0) * lookRoofRelief * tiled * 0.95;`
            : ""
        }`,
      ],
      [
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.45, step(1.5, style) * pitched * (1.0 - trim));
        roughnessFactor = mix(roughnessFactor, 0.08, roofGlass);`,
      ],
      [
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        vec3 uphill = vec3(-downhill.x * roofNormal.y, sqrt(max(1.0 - roofNormal.y * roofNormal.y, 0.0)), -downhill.y * roofNormal.y);
        vec3 roofBend = vec3(-downhill.y, 0.0, downhill.x) * roofSlope.x + uphill * roofSlope.y;
        normal = normalize(normal + (viewMatrix * vec4(roofBend, 0.0)).xyz);`,
      ],
      [
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
        material.specularColor = mix(material.specularColor, vec3(0.13), roofGlass);
        material.specularColorBlended = mix(material.specularColorBlended, vec3(0.13), roofGlass);`,
      ],
      [
        "#include <lights_fragment_end>",
        surfaces.relief ? MIRROR("roofGlass", "0.0") : "#include <lights_fragment_end>",
      ],
    ]);
  });
  return material;
}

/** Plinths and door steps: grey render; the vertex colour holds the ground occlusion. */
export function createPlinthMaterial(surfaces: HouseSurfaces) {
  const material = new MeshStandardMaterial({ roughness: 0.95, vertexColors: true });
  material.color.setRGB(0.74, 0.72, 0.68);
  useSurfaces(material, surfaces, "look-plinth", (shader) => {
    shader.vertexShader = patched(shader.vertexShader, [
      [
        "#include <common>",
        `#include <common>
        varying vec3 vLookPlace;
        varying vec3 vLookFace;`,
      ],
      [
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vLookPlace = (modelMatrix * vec4(position, 1.0)).xyz;
        vLookFace = normalize(mat3(modelMatrix) * objectNormal);`,
      ],
    ]);
    shader.fragmentShader = patched(shader.fragmentShader, [
      [
        "#include <common>",
        `#include <common>
        varying vec3 vLookPlace;
        varying vec3 vLookFace;
        ${surfaceShader(surfaces.relief)}`,
      ],
      [
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 face = normalize(vLookFace);
        bool level = face.y > 0.7;
        vec3 along = level ? vec3(1.0, 0.0, 0.0) : normalize(vec3(face.z, 0.0, -face.x));
        vec3 across = level ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
        vec2 plinthUv = vec2(dot(vLookPlace, along), dot(vLookPlace, across)) / 1.5;
        float near = 1.0 - smoothstep(25.0, 115.0, length(vViewPosition));
        diffuseColor.rgb *= mix(vec3(1.0), lookSurface(${LAYER.plinth}, plinthUv), 0.2 + 0.5 * near);
        vec2 plinthSlope = lookSlope(${LAYER.plinth}, plinthUv) * near;`,
      ],
      [
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        normal = normalize(normal + (viewMatrix * vec4(along * plinthSlope.x + across * plinthSlope.y, 0.0)).xyz);`,
      ],
    ]);
  });
  return material;
}
