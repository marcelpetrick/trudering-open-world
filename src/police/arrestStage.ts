// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the arrest scene (REQ-061) shows beside the player's figure: the officers, the stars round a
 * dizzy head and the speech bubbles. arrest.ts says who stands where. Everything is built once and
 * hidden, so that the first scene compiles no shader. The officers share one geometry and one
 * material; stars and bubbles are one instanced mesh each.
 */
import {
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
} from "three";
import { buildBody } from "../character/body";
import { applyPose } from "../character/ik";
import { createRig, figureMaterial } from "../character/rig";
import { OFFICER } from "../character/uniform";
import { createBubbles, type BubbleCanvas } from "../npc/bubbles";
import { MOST_OFFICERS, type Player3D } from "./arrest";
import { ARREST_LINES } from "./arrestLines";

/** Their heights, as shares of the player's figure. */
const HEIGHTS = [1, 1.04, 0.97, 1.02] as const;
export const STARS = 5;
/** The stars circle this far (m) round the head, once in TURN seconds. */
const RING = 0.3;
const TURN = 1.1;
/** Height of the ring over the pelvis, and of the pelvis of a figure that stands. */
const HEAD_OVER_PELVIS = 0.93;
const STANDING = 0.92;
/** The bubble of an officer hangs this much higher (m), over the bubble of the figure. */
export const BUBBLE_LIFT = 0.36;

/** A flat star with five points, 18 cm wide. */
function starGeometry(): BufferGeometry {
  const corner = (i: number) => {
    const [angle, r] = [(i * Math.PI) / 5, i % 2 === 0 ? 0.09 : 0.038];
    return [r * Math.sin(angle), r * Math.cos(angle), 0];
  };
  const corners = Array.from({ length: 10 }, (_, i) => [0, 0, 0, ...corner(i + 1), ...corner(i)]);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(corners.flat(), 3));
  return geometry;
}

export function createArrestStage(canvas: BubbleCanvas) {
  const group = new Group();
  group.name = "arrest scene";
  group.visible = false;
  const [geometry, material] = [buildBody(OFFICER), figureMaterial()];
  const officers = HEIGHTS.map((height) => {
    const rig = createRig(geometry, material);
    rig.mesh.name = "officer";
    rig.mesh.scale.setScalar(height);
    group.add(rig.mesh);
    return rig;
  });
  const stars = new InstancedMesh(
    starGeometry(),
    new MeshBasicMaterial({ color: 0xffd21f, side: DoubleSide }),
    STARS,
  );
  stars.name = "stars";
  stars.visible = false;
  stars.frustumCulled = false;
  stars.instanceMatrix.setUsage(DynamicDrawUsage);
  const bubbles = createBubbles(canvas, MOST_OFFICERS + 1, ARREST_LINES);
  group.add(stars, bubbles.mesh);
  const matrix = new Matrix4();
  const turn = new Euler();

  function showStars({ x, y, z, heading, pose }: Player3D, seconds: number) {
    const { pelvis } = pose;
    // The head leaves the middle of the figure with the pelvis.
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const headX = x + pelvis.x * cos + pelvis.z * sin;
    const headZ = z - pelvis.x * sin + pelvis.z * cos;
    for (let i = 0; i < STARS; i++) {
      const angle = 2 * Math.PI * (i / STARS + seconds / TURN);
      matrix.makeRotationFromEuler(turn.set(0, angle, 2 * angle)).setPosition(
        headX + RING * Math.sin(angle),
        // Every second star flies a little higher.
        y + pelvis.y + HEAD_OVER_PELVIS + 0.03 * Math.sin(3 * angle),
        headZ + RING * Math.cos(angle),
      );
      stars.setMatrixAt(i, matrix);
    }
    stars.instanceMatrix.needsUpdate = true;
  }

  return {
    group,
    /** The figures of the officers; those that nobody sees are not visible. */
    officers: officers.map(({ mesh }) => mesh),
    /** Shows the scene as it is now, or officers without a figure (REQ-095); without both nothing. */
    update(cast: readonly Player3D[], figure: Player3D | undefined, seconds: number): void {
      group.visible = figure !== undefined || cast.length > 0;
      if (!group.visible) return;
      officers.forEach((rig, index) => {
        const officer = cast[index];
        rig.mesh.visible = officer?.shown === true;
        if (!officer?.shown) return;
        applyPose(rig, officer.pose);
        rig.mesh.position.set(officer.x, officer.y, officer.z);
        rig.mesh.rotation.y = officer.heading;
      });
      stars.visible = figure !== undefined && figure.dizzy && figure.shown;
      if (figure && stars.visible) showStars(figure, seconds);
      let count = 0;
      for (const somebody of [...cast, ...(figure ? [figure] : [])]) {
        const { x, y, z, pose, line, shown } = somebody;
        if (line === undefined || !shown) continue;
        const lower = Math.min(0, pose.pelvis.y - STANDING);
        const lift = somebody === figure ? 0 : BUBBLE_LIFT;
        bubbles.write(count, x, y + lower + lift, z, ARREST_LINES.indexOf(line));
        count += 1;
      }
      bubbles.show(count);
    },
  };
}

export type ArrestStage = ReturnType<typeof createArrestStage>;
