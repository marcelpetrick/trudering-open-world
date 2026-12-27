// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: the balloons in the air, and the one that hangs below the airplane, as one mesh
 * with one draw call. It throws no shadow.
 * The game loads it with the balloons (REQ-096); until then only the tests use it.
 */
import {
  Color,
  ConeGeometry,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { STEP } from "../game/walker";
import { BALL_RADIUS, type Ball } from "./flight";

/** 20 of the airplane in the air (one each half second, 10 s at most), and the one below it. */
export const MAX_BALLS = 21;
/** A balloon is longer than wide by this. */
const LONG = 1.15;
/** The hanging balloon is so far below the middle of the airplane (m), inside its ball. */
const HANGS = 0.7;

/** The place of the airplane and the colour of the balloon below it. */
export interface Hanging {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly colour: number;
}

/** 320 triangles and a knot of 16 at its upper end. */
function balloon() {
  const body = new IcosahedronGeometry(BALL_RADIUS, 3).scale(1, LONG, 1);
  const knot = new ConeGeometry(0.05, 0.07, 8).toNonIndexed();
  knot.rotateX(Math.PI).translate(0, BALL_RADIUS * LONG + 0.02, 0);
  return mergeGeometries([body, knot]);
}

const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);

export function createBalloons() {
  const mesh = new InstancedMesh(balloon(), new MeshLambertMaterial(), MAX_BALLS);
  mesh.name = "balloons";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const colour = new Color();
  // With colours the mesh has another shader, so they are there before it is compiled.
  for (let slot = 0; slot < MAX_BALLS; slot++) mesh.setColorAt(slot, colour);
  mesh.count = 0;

  const matrix = new Matrix4();
  const place = new Vector3();
  const back = new Vector3();
  const turn = new Quaternion();

  function put(hex: number) {
    mesh.setMatrixAt(mesh.count, matrix.compose(place, turn, ONE));
    mesh.setColorAt(mesh.count, colour.setHex(hex));
    mesh.count += 1;
  }

  return {
    /** In no scene yet: whoever adds it compiles its shader first (REQ-073). */
    mesh,
    /** Call it for each picture. `rest` is the time since the last fixed step (s). */
    update(balls: readonly Ball[], hanging?: Hanging, rest = STEP) {
      mesh.count = 0;
      if (hanging) {
        place.set(hanging.x, hanging.y - HANGS, hanging.z);
        turn.identity();
        put(hanging.colour);
      }
      for (const { x, y, z, vx, vy, vz, age, colour: hex } of balls) {
        if (mesh.count === MAX_BALLS) break;
        // Between its last two places, so that it does not jerk on a fast screen.
        const late = Math.min(age, STEP - rest);
        place.set(x - vx * late, y - vy * late, z - vz * late);
        // It flies with the knot behind.
        turn.setFromUnitVectors(UP, back.set(-vx, -vy, -vz).normalize());
        put(hex);
      }
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
