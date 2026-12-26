// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-068: the black marks that the tyres of a pushed car leave. One mesh for all marks (one draw
 * call); a new mark takes the place of the oldest, and the shader fades them by their age.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Mesh,
  ShaderMaterial,
  type Object3D,
} from "three";
import { uploadSlots } from "../uploadSlots";
import { bottomHeight, fromBodyFrame, type Body } from "../cars/flight";

/** At most so many pieces of a mark, each about STRIDE m long. */
export const MOST_MARKS = 480;
const STRIDE = 0.35;
/** Width (m) of a mark, and its height above the ground. */
const WIDTH = 0.17;
const LIFT = 0.025;
/** The tyres mark the road from this speed (m/s). */
const SLIDES = 1.5;
/** A wheel higher than this (m) is in the air. */
const TOUCHES = 0.12;
/** A mark stays this long (s) and fades in its last FADE s. */
export const MARK_SECONDS = 60;
const FADE = 20;
/** The axles are this far (m) from the ends of the car, the tyres from its sides (look.ts). */
const AXLE = 0.78;
const TYRE = 0.12;

const VERTEX = `
attribute float born;
uniform float time;
varying float vAlpha;
void main() {
  vAlpha = 0.5 * clamp((${MARK_SECONDS.toFixed(1)} - time + born) / ${FADE.toFixed(1)}, 0.0, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FRAGMENT = `
varying float vAlpha;
void main() {
  gl_FragColor = vec4(0.03, 0.03, 0.032, vAlpha);
}
`;

type XZ = readonly [number, number];

export function createSkidMarks(parent: Object3D, groundAt: (x: number, z: number) => number) {
  const geometry = new BufferGeometry();
  const positions = new BufferAttribute(new Float32Array(MOST_MARKS * 12), 3);
  const born = new BufferAttribute(new Float32Array(MOST_MARKS * 4), 1);
  positions.setUsage(DynamicDrawUsage);
  born.setUsage(DynamicDrawUsage);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("born", born);
  geometry.setIndex(
    Array.from({ length: MOST_MARKS }, (_, i) => [0, 1, 2, 1, 3, 2].map((k) => 4 * i + k)).flat(),
  );
  geometry.setDrawRange(0, 0);
  const time = { value: 0 };
  const material = new ShaderMaterial({
    ...{ uniforms: { time }, vertexShader: VERTEX, fragmentShader: FRAGMENT },
    ...{ transparent: true, depthWrite: false },
    ...{ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = "NPC skid marks";
  mesh.visible = false;
  // The marks are in world space all over the map.
  mesh.frustumCulled = false;
  parent.add(mesh);
  let made = 0;
  let last = -Infinity;
  /** Where each wheel of a car was at its last mark. */
  const wheels = new Map<number, (XZ | undefined)[]>();

  function lay([x0, z0]: XZ, [x1, z1]: XZ) {
    const length = Math.hypot(x1 - x0, z1 - z0);
    const [sideX, sideZ] = [
      ((z1 - z0) / length) * (WIDTH / 2),
      (-(x1 - x0) / length) * (WIDTH / 2),
    ];
    const slot = made % MOST_MARKS;
    [
      [x0 + sideX, z0 + sideZ] as const,
      [x0 - sideX, z0 - sideZ] as const,
      [x1 + sideX, z1 + sideZ] as const,
      [x1 - sideX, z1 - sideZ] as const,
    ].forEach(([x, z], k) => {
      positions.setXYZ(4 * slot + k, x, groundAt(x, z) + LIFT, z);
      born.setX(4 * slot + k, time.value);
    });
    uploadSlots(positions, 4 * slot, 4);
    uploadSlots(born, 4 * slot, 4);
    made += 1;
    last = time.value;
    geometry.setDrawRange(0, 6 * Math.min(made, MOST_MARKS));
  }

  return {
    mesh,
    get count() {
      return Math.min(made, MOST_MARKS);
    },
    /** One step of the marks under these cars; `slides` tells which of them are pushed. */
    step(seconds: number, cars: readonly { readonly id: number; readonly body: Body }[]) {
      time.value += seconds;
      for (const id of wheels.keys()) if (!cars.some((car) => car.id === id)) wheels.delete(id);
      for (const { id, body } of cars) {
        const marks =
          !body.resting &&
          body.face === "wheels" &&
          Math.hypot(body.vx, body.vz) > SLIDES &&
          bottomHeight(body, groundAt) < TOUCHES;
        if (!marks) {
          wheels.delete(id);
          continue;
        }
        const seen = wheels.get(id) ?? [];
        wheels.set(id, seen);
        [1, -1, 1, -1].forEach((side, i) => {
          const along = (i < 2 ? 1 : -1) * (body.halfLength - AXLE);
          const [x, , z] = fromBodyFrame(body, side * (body.halfWidth - TYRE), 0, along);
          const before = seen[i];
          if (before && Math.hypot(x - before[0], z - before[1]) < STRIDE) return;
          if (before) lay(before, [x, z]);
          seen[i] = [x, z];
        });
      }
      mesh.visible = time.value - last < MARK_SECONDS;
    },
  };
}
