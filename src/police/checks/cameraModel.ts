// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * How a speed check looks (REQ-094): the speed camera on its tripod and the officer beside it. The
 * parked police car is one more car of the police model (withParked), so it costs no meshes of its own
 * and keeps its dents when it drives off. The game does not use this file yet: that comes when the
 * speed checks are wired into the police chase (REQ-094).
 *
 * Draw calls: one for the camera and one for the officer, the same again in the map of the shadows,
 * and one for the lamp while it is lit.
 */
import {
  BoxGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type SkinnedMesh,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { UNSEEN } from "../../cars/carFleet";
import { buildBody } from "../../character/body";
import { rgb } from "../../character/cloth";
import { applyPose } from "../../character/ik";
import { createFigurePose } from "../../character/pose";
import { createRig, figureMaterial } from "../../character/rig";
import { OFFICER } from "../../character/uniform";
import type { PolicePose } from "../drive";
import { POLICE } from "../rules";
import type { CheckFrame } from "./checks";

/** The place of the parked car in the list of the police cars: the last one to be called. */
export const PARKED_SLOT = POLICE.most - 1;

/** The police cars to draw: those of the chase, and the parked one until its place drives. */
export function withParked(
  places: readonly (PolicePose | undefined)[],
  parked: PolicePose | undefined,
): readonly (PolicePose | undefined)[] {
  if (!parked) return places;
  return Array.from(
    { length: POLICE.most },
    (_, slot) => places[slot] ?? (slot === PARKED_SLOT ? parked : undefined),
  );
}

/** sRGB colours: dark legs, a light grey case, a black lens. */
const DARK = 0x30343a;
const CASE = 0xc9ccd0;
const LENS = 0x101214;
const GLASS = 0x3d4a5c;

/** Metres: the case, and how high its middle is. */
const HEAD = { width: 0.34, height: 0.26, length: 0.3, y: 1.15 } as const;
const FRONT = HEAD.length / 2;
/** The legs lead from under the case to feet this far from the middle. */
const HIP = 1;
const SPREAD = 0.35;
const LEG = 0.015;
/** The window of the lamp in the front of the case. */
const LAMP = { width: 0.16, height: 0.07, x: 0.07, y: HEAD.y + 0.06 } as const;
/** Shown as it is: the tone mapping of the picture would turn a bright red into orange. */
const LAMP_COLOUR = 0xff2010;
/** It tips over a little more than a right angle (rad): then the case and the feet lie on the ground. */
const DOWN = 1.7;

function painted(geometry: BufferGeometry, hex: number): BufferGeometry {
  const { count } = geometry.getAttribute("position");
  const colours = Array.from({ length: count }, () => rgb(hex)).flat();
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  return geometry;
}

/** A leg from under the case to its foot; `angle` runs from +z to +x. */
function leg(angle: number): BufferGeometry {
  // The end of a slanted leg is slanted too: its lower edge is on the ground.
  const edge = (LEG * SPREAD) / Math.hypot(SPREAD, HIP);
  const foot = new Vector3(SPREAD * Math.sin(angle), edge, SPREAD * Math.cos(angle));
  const top = new Vector3(0, HIP, 0);
  const along = top.clone().sub(foot);
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.clone().normalize());
  const middle = foot.add(top).divideScalar(2);
  return new CylinderGeometry(LEG, LEG, along.length(), 6)
    .applyQuaternion(turn)
    .translate(middle.x, middle.y, middle.z);
}

/** The camera on its tripod, looking to +z. */
function cameraGeometry(): BufferGeometry {
  const { width, height, length, y } = HEAD;
  const box = (w: number, h: number, l: number) => new BoxGeometry(w, h, l);
  const disc = (radius: number, thick: number) =>
    new CylinderGeometry(radius, radius, thick, 16).rotateX(Math.PI / 2);
  const under = y - height / 2;
  const parts = [
    ...[0, 1, 2].map((i) => painted(leg((i * 2 * Math.PI) / 3), DARK)),
    painted(new CylinderGeometry(0.035, 0.035, under - HIP + 0.06, 8).translate(0, HIP, 0), DARK),
    painted(box(width, height, length).translate(0, y, 0), CASE),
    // A hood against the sun, and a dark front with the lens and the window of the lamp.
    painted(box(width + 0.03, 0.02, length + 0.07).translate(0, y + height / 2, 0.02), DARK),
    painted(box(width - 0.03, height - 0.04, 0.01).translate(0, y - 0.005, FRONT), DARK),
    painted(disc(0.06, 0.05).translate(-0.075, y - 0.02, FRONT + 0.015), LENS),
    painted(disc(0.045, 0.01).translate(-0.075, y - 0.02, FRONT + 0.038), GLASS),
    painted(box(LAMP.width, LAMP.height, 0.01).translate(LAMP.x, LAMP.y, FRONT + 0.005), GLASS),
  ];
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

const UP = new Vector3(0, 1, 0);

/**
 * Builds a check once; it stays hidden and costs no draw call until `update` shows one. `look` is the
 * mesh of another officer, whose shape and material this one shares.
 */
export function createCheckModel(
  look: Pick<SkinnedMesh, "geometry" | "material"> = {
    geometry: buildBody(OFFICER),
    material: figureMaterial(),
  },
) {
  const body = new Mesh(
    cameraGeometry(),
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 }),
  );
  body.name = "speed camera";
  body.castShadow = true;
  body.receiveShadow = true;
  const lamp = new Mesh(
    new PlaneGeometry(LAMP.width, LAMP.height).translate(LAMP.x, LAMP.y, FRONT + 0.015),
    new MeshBasicMaterial({ color: LAMP_COLOUR, toneMapped: false }),
  );
  lamp.name = "lamp of the speed camera";
  // All officers have one material (arrestStage.ts).
  const rig = createRig(look.geometry, [look.material].flat()[0]);
  rig.mesh.name = "officer";
  const group = new Group();
  group.name = "speed check";
  group.visible = false;
  group.add(body, lamp, rig.mesh);

  const [tilt, point, axis] = [new Quaternion(), new Vector3(), new Vector3()];
  const corners = body.geometry.getAttribute("position");
  /** How far its lowest point is below the place on which it stands, once it is turned. */
  function depth(): number {
    let least = 0;
    for (let i = 0; i < corners.count; i++)
      least = Math.min(
        least,
        point.fromBufferAttribute(corners, i).applyQuaternion(body.quaternion).y,
      );
    return least;
  }

  function placeCamera({ x, y, z, facing, fall, fallsTo }: CheckFrame["camera"]) {
    body.quaternion.setFromAxisAngle(UP, facing);
    let lift = 0;
    if (fall > 0) {
      // Round this axis it tips towards `fallsTo`.
      axis.set(Math.cos(fallsTo), 0, -Math.sin(fallsTo));
      body.quaternion.premultiply(tilt.setFromAxisAngle(axis, fall * DOWN));
      lift = -depth();
    }
    body.position.set(x, y + lift, z);
    lamp.position.copy(body.position);
    lamp.quaternion.copy(body.quaternion);
  }

  function update(frame: CheckFrame | undefined): void {
    group.visible = frame !== undefined;
    if (!frame) return;
    placeCamera(frame.camera);
    lamp.visible = frame.lamp;
    const { x, y, z, heading, pose } = frame.officer;
    applyPose(rig, pose);
    rig.mesh.position.set(x, y, z);
    rig.mesh.rotation.y = heading;
  }

  return {
    group,
    /** The figure, for the contact shade on the ground (REQ-079). */
    officer: rig.mesh,
    /** Shows the check as it is now; without one nothing is drawn. */
    update,
    /**
     * REQ-073: draws everything deep below the ground until the returned function runs, so that the
     * first check needs no loading.
     */
    rehearse(): () => void {
      if (group.visible) return () => undefined;
      const place = { x: 0, y: UNSEEN, z: 0 };
      const pose = createFigurePose();
      update({
        camera: { ...place, facing: 0, fall: 0, fallsTo: 0 },
        lamp: true,
        officer: { ...place, heading: 0, pose, shown: true, dizzy: false, line: undefined },
      });
      body.frustumCulled = lamp.frustumCulled = false;
      return () => {
        body.frustumCulled = lamp.frustumCulled = true;
        update(undefined);
      };
    },
  };
}

export type CheckModel = ReturnType<typeof createCheckModel>;
