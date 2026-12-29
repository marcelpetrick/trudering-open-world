// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: the material of the red cars, the buggies and the school buses in the traffic. The points
 * bring their colour and what they are made of (menuForm.ts); here the wheels turn, the body leans, the
 * lamps shine and a hit shows. It works as the material of the other cars (carMaterial.ts).
 */
import { DoubleSide, MeshPhysicalMaterial, Vector2, Vector4 } from "three";
import { COAT, createReflectionMap } from "../car/reflections";
import { GROUND_LIFT, REPLACE, after } from "./carMaterial";
import { ALL_SHAPES, RED_CAR } from "./carShapes";
import { KIND, PIECES, type Kind } from "./menuForm";
import { GEARS, MENU_SPECS } from "./streetVehicles";

/** What a hit has broken, as bits of one number: four lamps, four wheels, the glass, two bumpers. */
export const BROKEN = { lamp: 0, wheel: 4, glass: 8, bumper: 9 } as const;

const TYPES = MENU_SPECS.length;
/** How far (m) a hard hit moves the sheet of a car of 4 m; the big sheets of a bus move less. */
const CRUMPLE = 0.09;
const is = (kind: Kind) => `menuKind == ${kind}`;

const VARYINGS = `
varying vec3 vMenuPlace;
varying vec3 vMenuTint;
flat varying vec4 vMenuLook;
flat varying vec3 vMenuPaint;
flat varying vec4 vMenuLamps;
flat varying vec2 vMenuHarm;
flat varying vec2 vMenuHalf;
bool menuHas(float bit) { return mod(floor(vMenuHarm.y / exp2(bit) + 0.001), 2.0) > 0.5; }
`;

const VERTEX_HEADER = `
uniform vec4 menuHubs[${TYPES}];
uniform vec2 menuHalf[${TYPES}];
attribute vec3 tint;
attribute vec4 look;
attribute float instanceVariant;
attribute vec3 instancePaint;
attribute vec4 instancePose;
attribute vec4 instanceLamps;
attribute vec2 instanceHarm;
attribute vec4 instanceLeft;
${VARYINGS}vec2 menuTurn(vec2 p, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}
#define TURN(axes, angle) menuBody.axes = menuTurn(menuBody.axes, angle); objectNormal.axes = menuTurn(objectNormal.axes, angle)
`;

const VERTEX_FORM = `
int menuType = int(instanceVariant + 0.5) - ${RED_CAR};
float menuPiece = look.y;
vMenuPlace = position;
vMenuTint = tint;
vMenuLook = look;
vMenuPaint = instancePaint;
vMenuLamps = instanceLamps;
vMenuHarm = instanceHarm;
vMenuHalf = menuHalf[menuType];
vec3 menuBody = position;
vec3 objectNormal = normal;
bool menuGone = menuPiece > ${PIECES.bumper - 0.5} && menuHas(${BROKEN.bumper - PIECES.bumper}.0 + menuPiece);
if (menuPiece > 0.5 && menuPiece < ${PIECES.bumper - 0.5}) {
  vec4 hubs = menuHubs[menuType];
  bool ahead = menuPiece < 2.5;
  bool left = abs(menuPiece - 2.0) > 0.5 && menuPiece < 3.5;
  vec3 hub = vec3(left ? hubs.w : -hubs.w, hubs.z, ahead ? hubs.x : hubs.y);
  menuBody -= hub;
  TURN(yz, instancePose.x);
  if (ahead) { TURN(zx, instancePose.y); }
  menuBody += hub;
  menuGone = menuHas(${BROKEN.wheel - PIECES.wheel}.0 + menuPiece);
} else if (look.x < ${KIND.shade - 0.5}) {
  vec3 p = menuBody;
  menuBody += ${2 * CRUMPLE} / vMenuHalf.y * instanceHarm.x * smoothstep(0.3, 0.6, p.y) * vec3(
    sin(7.0 * p.y + 5.0 * p.z), 0.6 * sin(4.0 * p.x + 6.0 * p.z), sin(6.0 * p.x + 5.0 * p.y));
  menuBody.y -= 0.45;
  TURN(yz, instancePose.z);
  TURN(xy, instancePose.w);
  menuBody.y += 0.45;
}
if (abs(look.x - ${KIND.driver}.0) < 0.5 && instanceLamps.w < 0.5) menuGone = true;
// What a tank has pressed is lower there (REQ-082): four places from the rear to the front.
float menuAlong = clamp(1.5 * menuBody.z / vMenuHalf.y + 1.5, 0.0, 3.0);
menuBody.y *= dot(max(1.0 - abs(menuAlong - vec4(0.0, 1.0, 2.0, 3.0)), 0.0), instanceLeft);
if (menuGone) menuBody = vec3(0.0, 0.5, 0.0);
`;

const VERTEX_DEPTH = `
if (look.x > ${KIND.shade - 0.5}) {
  vec4 lifted = projectionMatrix * vec4(mvPosition.xyz - normalize(mvPosition.xyz) * ${GROUND_LIFT}, 1.0);
  gl_Position.z = lifted.z / lifted.w * gl_Position.w;
}
`;

const FRAGMENT_FORM = `
int menuKind = int(vMenuLook.x + 0.5);
vec3 menuTint = vMenuTint;
vec2 menuShine = vMenuLook.zw / 255.0;
float menuCoat = 0.0;
vec3 menuGlow = vec3(0.0);
bool menuNight = lampLight[0].x > 0.0;
float menuDriven = step(0.5, vMenuLamps.w);
float menuWear = vMenuHarm.x;
bool menuLeft = vMenuPlace.x > 0.0;
float menuSide = menuLeft ? vMenuLamps.y : vMenuLamps.z;
bool menuDark = menuHas(${BROKEN.lamp}.0 + (vMenuPlace.z > 0.0 ? 0.0 : 2.0) + (menuLeft ? 0.0 : 1.0));
if (${is(KIND.shade)}) {
  vec2 q = abs(vMenuPlace.xz) - vMenuHalf + 0.4;
  float menuUnder = 1.0 - smoothstep(-0.42, 0.1, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.4);
  #ifdef MENU_NEAR
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  diffuseColor.a = clamp(0.9 * menuUnder + 0.24 * (grain - 0.5) * step(0.01, menuUnder), 0.0, 1.0);
  #else
  if (menuUnder < 0.5) discard;
  #endif
} else if (${is(KIND.paint)}) {
  menuTint = mix(vMenuPaint, vec3(0.05, 0.048, 0.045), 0.65 * menuWear);
  menuCoat = 0.8 * (1.0 - menuWear);
} else if (${is(KIND.glass)}) {
  bool menuCracked = menuHas(${BROKEN.glass}.0);
  menuTint = menuCracked ? vec3(0.45, 0.5, 0.53) : vec3(0.014, 0.019, 0.022);
  #ifdef MENU_NEAR
  if (!gl_FrontFacing) discard;
  float menuEdge = 1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)));
  diffuseColor.a = menuCracked ? 0.6 : mix(0.35, 0.95, menuEdge * menuEdge * menuEdge);
  menuCoat = 1.0;
  #endif
} else if (${is(KIND.headlamp)}) {
  menuCoat = 1.0;
  menuGlow = vec3(1.0, 0.76, 0.39) * (menuNight ? 2.4 * menuDriven : 0.3);
  menuGlow += vec3(2.4, 2.3, 2.0) * max(0.0, vMenuLamps.w - 1.0);
  menuGlow = mix(menuGlow, vec3(2.0, 0.5, 0.01), 0.8 * menuSide);
} else if (${is(KIND.taillamp)}) {
  menuCoat = 1.0;
  menuGlow = vec3(1.0, 0.005, 0.03) * (menuNight ? 0.9 * menuDriven : 0.3);
  menuGlow += vec3(1.2, 0.004, 0.006) * vMenuLamps.x * (menuNight ? menuDriven : 1.0);
  menuGlow = mix(menuGlow, vec3(2.0, 0.5, 0.01), menuSide);
} else {
  menuTint *= 1.0 - 0.6 * menuWear;
}
if (menuDark && (${is(KIND.headlamp)} || ${is(KIND.taillamp)})) {
  menuTint = vec3(0.02);
  menuGlow = vec3(0.0);
  menuCoat = 0.0;
}
diffuseColor.rgb = menuTint;
`;

const LIGHT_SURFACE = `
material.clearcoat = menuCoat;
material.clearcoatF0 = vec3( ${COAT} );
if (${is(KIND.shade)}) {
  material.specularColorBlended = vec3(0.0);
  material.specularF90 = 0.0;
}
`;

/** The same tables for every mesh. */
const TABLES = {
  menuHubs: {
    value: MENU_SPECS.map(({ track }, i) => {
      const { front, rear, wheel } = GEARS[RED_CAR + i] as (typeof GEARS)[number];
      return new Vector4(front, rear, wheel, track / 2);
    }),
  },
  menuHalf: {
    value: ALL_SHAPES.slice(RED_CAR).map(({ width, length }) => new Vector2(width / 2, length / 2)),
  },
};

/** One material for a level of detail; from near the glass is clear (as in carMaterial.ts). */
export function createMenuMaterial(near: boolean): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({
    ...{ clearcoat: 1, clearcoatRoughness: 0.06, side: DoubleSide, alphaToCoverage: near },
    ...{ envMap: createReflectionMap(), envMapIntensity: 0.6 },
    ...(near && REPLACE),
  });
  material.defines = { ...material.defines, ...(near && { MENU_NEAR: "" }) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, TABLES);
    let { vertexShader: vertex, fragmentShader: fragment } = shader;
    vertex = after(vertex, "common", VERTEX_HEADER);
    vertex = vertex.replace("#include <beginnormal_vertex>", () => VERTEX_FORM);
    vertex = vertex.replace("#include <begin_vertex>", "vec3 transformed = menuBody;");
    vertex = after(vertex, "project_vertex", VERTEX_DEPTH);
    fragment = after(fragment, "common", VARYINGS);
    fragment = after(fragment, "color_fragment", FRAGMENT_FORM);
    fragment = after(fragment, "roughnessmap_fragment", "roughnessFactor = menuShine.x;");
    fragment = after(fragment, "metalnessmap_fragment", "metalnessFactor = menuShine.y;");
    fragment = after(fragment, "emissivemap_fragment", "totalEmissiveRadiance += menuGlow;");
    fragment = after(fragment, "lights_physical_fragment", LIGHT_SURFACE);
    shader.vertexShader = vertex;
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `menu car${near ? " near" : ""}`;
  return material;
}
