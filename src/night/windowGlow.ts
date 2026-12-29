// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: the lit windows of the night, as a part of the wall shader (src/look/facadeMaterial.ts). It is
 * always there and one number switches it on, so no shader is built at the switch and by day the walls stay
 * as they are. Which window is lit follows from the house, the wall, the storey and the column alone: it is
 * the same one each time, near and far.
 */
import { light } from "../look/light";

type Rgb = readonly [red: number, green: number, blue: number];

/** The share of the lit windows that are warm, cold, or blue from a television. */
export const LIGHT_KINDS = [0.8, 0.13, 0.07] as const;
/** Their light, linear: a warm lamp, a cold one, and a television. */
export const LAMP_COLOURS = [
  [1, 0.53, 0.19],
  [0.72, 0.87, 1],
  [0.09, 0.2, 0.5],
] as const satisfies readonly Rgb[];

/** The part of the windows that is lit: in most houses, and where nobody is up or at home. */
const LIT = 0.43;
const QUIET = 0.06;
/** So many houses are quiet. With them about a third of all windows is lit. */
const QUIET_HOUSES = 0.25;
/** Schools, shops, halls and offices: those with wide windows and those with a public use. */
const LIT_WIDE = 0.05;

/** How bright a lit room is in the glass. */
const STRENGTH = 1.1;
/** From here to there (m) the windows fade into the mean glow of their wall, or they would flicker. */
const FADE = [90, 160] as const;
/** The mean of a room, its curtains, blinds and frames, as a share of its lamp; compared in pictures. */
const MEAN_ROOM = 0.3;

const number = (value: number) => value.toFixed(3);
const vec3 = (colour: Rgb) => `vec3(${colour.map(number).join(", ")})`;

/** The mean light of the lit windows. */
export const meanLight = (): Rgb =>
  [0, 1, 2].map((i) =>
    LIGHT_KINDS.reduce(
      (sum, part, kind) => sum + part * ((LAMP_COLOURS[kind] as Rgb)[i] as number),
      0,
    ),
  ) as unknown as Rgb;
export const MEAN_LIGHT = vec3(meanLight());

const [warm, cold, television] = LAMP_COLOURS;

/** Whole numbers go in, so each pixel of a window gets the same answer. */
export const GLOW_FUNCTIONS = `
float glowPick(float place, float house, float use) {
  float p = fract(place * 0.1031 + house * 0.1379 + use * 0.0973);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
float glowShare(float seed, float wide) {
  return wide > 0.5 ? ${number(LIT_WIDE)} : glowPick(7.0, seed, 1.0) < ${number(QUIET_HOUSES)} ? ${number(QUIET)} : ${number(LIT)};
}
float glowLit(float column, float storey, float wall, float seed, float wide) {
  return glowPick(column + 64.0 * storey, seed + 256.0 * wall, 2.0) < glowShare(seed, wide) ? 1.0 : 0.0;
}
float glowKind(float column, float storey, float wall, float seed, float wide) {
  float pick = glowPick(column + 64.0 * storey, seed + 256.0 * wall, 3.0);
  return wide > 0.5 ? 1.0 : pick < ${number(LIGHT_KINDS[0])} ? 0.0 : pick < ${number(LIGHT_KINDS[0] + LIGHT_KINDS[1])} ? 1.0 : 2.0;
}
vec3 glowColour(float kind) {
  return kind < 0.5 ? ${vec3(warm)} : kind < 1.5 ? ${vec3(cold)} : ${vec3(television)};
}`;

/** Reads the numbers of the wall shader; the glow is added to what the wall sends back. */
export const GLOW_ON_WALL = `
if (lookNight > 0.0) {
  float wall16 = floor(vLookFacadeColor.a + 0.5);
  float wide = large || publicUse ? 1.0 : 0.0;
  vec3 lamp = glowColour(glowKind(column, storey, wall16, seed, wide));
  float tone = glowPick(column + 64.0 * storey, seed + 256.0 * wall16, 4.0);
  // The room lies far behind the glass: brightest around its lamp, darker towards the floor, with a
  // cupboard at its back wall.
  vec2 back = cell + slide * 1.6;
  vec2 lampWay = (back - vec2((tone - 0.5) * windowHalf.x, windowHalf.y * 0.8)) / vec2(0.8, 0.9);
  float roomGlow = 0.28 + 1.05 * exp(-dot(lampWay, lampWay));
  roomGlow *= 1.0 - 0.5 * lookBox(back - vec2(sign(tone - 0.5) * 0.45, -0.75), vec2(0.38, 0.55 + 0.6 * tone), metreAA + 0.03);
  // Curtains and nets let the light through softly.
  roomGlow = mix(roomGlow, 0.55 * fold, large ? 0.0 : max(drapes, net));
  vec3 near = lamp * roomGlow * (0.65 + 0.5 * fract(tone * 13.0)) * panes *
    glowLit(column, storey, wall16, seed, wide);
  // Light from the hall in the glass of some front doors.
  near += ${vec3(warm)} * 0.4 * doorGlass * step(glowPick(3.0, seed, 5.0), glowShare(seed, wide));
  // The same light, spread over the wall.
  vec3 far = (wide > 0.5 ? ${vec3(cold)} : ${MEAN_LIGHT}) * ${number(MEAN_ROOM)} * glowShare(seed, wide) *
    4.0 * windowHalf.x * windowHalf.y / (bay * STOREY) *
    step(0.0, facadeV) * (1.0 - step(storeys, storey)) * step(1.35, bay);
  totalEmissiveRadiance += lookNight * ${number(STRENGTH)} *
    mix(near, far, smoothstep(${number(FADE[0])}, ${number(FADE[1])}, length(vViewPosition)));
}`;

/** 0 by day, 1 at night. The shader takes the number of now with each picture. */
export const glowUniforms = {
  lookNight: {
    get value(): number {
      return light.now.lamps;
    },
  },
};
