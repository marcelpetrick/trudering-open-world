// SPDX-License-Identifier: GPL-3.0-or-later
// Where the parts of each street-name post go (REQ-016): a galvanised pole with a cap, and per
// street a pair of plates, one on each side of the pole with its text outward, held by two
// clamps with a strap to each plate. So the pole never stands in front of the text.
import { Matrix4, Object3D, Vector3 } from "three";
import type { UvRect } from "./atlas";
import { PLATE_THICKNESS } from "./geometry";
import { isSignVisible, type SignPosition } from "./layout";

/** Top edge of the upper plate above the ground. */
const PLATE_TOP = 2.75;
const PLATE_GAP = 0.06;
/** A 60 mm pole from 15 cm below the ground (no gap on a slope) to 2.8 m. */
const POLE_RADIUS = 0.03;
const POLE_FOOT = -0.15;
const POLE_TOP = 2.8;
const CAP_RADIUS = 0.035;
const CAP_HEIGHT = 0.03;
const CLAMP_RADIUS = 0.037;
const CLAMP_HEIGHT = 0.03;
/** Distance of each clamp from the upper and lower plate edge. */
const CLAMP_INSET = 0.035;
const STRAP_RADIUS = 0.007;
/** Each plate centre lies this far from the pole axis: pole, an 8 mm clamp gap, half a plate. */
const PLATE_DEPTH = POLE_RADIUS + 0.008 + PLATE_THICKNESS / 2;
const STRAP_LENGTH = PLATE_DEPTH - PLATE_THICKNESS / 2;
const UP = new Vector3(0, 1, 0);

export interface StreetSignRecord {
  readonly x: number;
  readonly z: number;
  /** Radians measured from local +X toward +Z. */
  readonly plates: readonly { name: string; heading: number }[];
}

export type HeightAt = (x: number, z: number) => number;

/** Plate size in metres and its place in the atlas. */
export interface PlateLabel {
  width: number;
  height: number;
  uv: UvRect;
}

export interface PlateInstance {
  /** Position and turn only; the shader sizes the plate. */
  matrix: Matrix4;
  size: readonly [number, number];
  uv: UvRect;
}

export interface SignInstance {
  position: SignPosition;
  /** Unit cylinders (radius 1, height 1) placed as pole, cap, clamps and straps. */
  metal: Matrix4[];
  /** Two plates per street, one on each side of the pole. */
  plates: PlateInstance[];
}

/** Plate centres above the ground: the first plate on top, each next one below it. */
export function stackPlates<T extends { height: number }>(
  plates: readonly T[],
): (T & { centre: number })[] {
  let top = PLATE_TOP;
  return plates.map((plate) => {
    const centre = top - plate.height / 2;
    top -= plate.height + PLATE_GAP;
    return { ...plate, centre };
  });
}

/** Places a unit cylinder: centre, radius and length along the axis direction. */
function cylinder(part: Object3D, centre: Vector3, radius: number, length: number, axis: Vector3) {
  part.position.copy(centre);
  part.quaternion.setFromUnitVectors(UP, axis);
  part.scale.set(radius, length, radius);
  part.updateMatrix();
  return part.matrix.clone();
}

export function createSignInstances(
  signs: readonly StreetSignRecord[],
  heightAt: HeightAt,
  labelFor: (name: string) => PlateLabel,
): SignInstance[] {
  const part = new Object3D();
  return signs.map(({ x, z, plates }) => {
    const y = heightAt(x, z);
    const at = (dy: number, out = new Vector3(), reach = 0) =>
      new Vector3(x + out.x * reach, y + dy, z + out.z * reach);
    const metal = [
      cylinder(part, at((POLE_FOOT + POLE_TOP) / 2), POLE_RADIUS, POLE_TOP - POLE_FOOT, UP),
      cylinder(part, at(POLE_TOP + CAP_HEIGHT / 2), CAP_RADIUS, CAP_HEIGHT, UP),
    ];
    const stacked = stackPlates(
      plates.map(({ name, heading }) => {
        const label = labelFor(name);
        return { heading, label, height: label.height };
      }),
    );
    const placed = stacked.flatMap(({ heading, label, centre }) => {
      // Both plates run along their street; the front of each faces away from the pole.
      const sides = [0, Math.PI].map((turn) => ({
        yaw: turn - heading,
        out: new Vector3(-Math.sin(heading + turn), 0, Math.cos(heading + turn)),
      }));
      const edge = label.height / 2 - CLAMP_INSET;
      for (const level of [centre + edge, centre - edge]) {
        metal.push(cylinder(part, at(level), CLAMP_RADIUS, CLAMP_HEIGHT, UP));
        for (const { out } of sides) {
          const strap = at(level, out, STRAP_LENGTH / 2);
          metal.push(cylinder(part, strap, STRAP_RADIUS, STRAP_LENGTH, out));
        }
      }
      return sides.map(({ yaw, out }) => {
        part.position.copy(at(centre, out, PLATE_DEPTH));
        part.rotation.set(0, yaw, 0);
        part.scale.set(1, 1, 1);
        part.updateMatrix();
        return {
          matrix: part.matrix.clone(),
          size: [label.width, label.height] as const,
          uv: label.uv,
        };
      });
    });
    return { position: { x, y, z }, metal, plates: placed };
  });
}

/** Indices of the signs within the draw distance of a camera: one choice for all of them (REQ-104). */
export function visibleSigns(
  signs: readonly { position: SignPosition }[],
  cameras: readonly SignPosition[],
): number[] {
  const near: number[] = [];
  signs.forEach(({ position }, i) => {
    if (cameras.some((camera) => isSignVisible(position, camera))) near.push(i);
  });
  return near;
}

export function sameIndices(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}
