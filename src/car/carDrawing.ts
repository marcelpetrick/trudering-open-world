// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: how the red car (model.ts) is drawn: 11 calls in place of 55. All parts of one material are
 * one mesh (joined.ts), also those of the four wheels, which have a bone each. Dents, scratches, soot,
 * paint and lamps work on the parts as before. Only a panel that hangs loose draws itself, with all
 * that is on it.
 */
import {
  BackSide,
  Bone,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  Plane,
  Skeleton,
  Sphere,
  Vector3,
  type Group,
  type MeshStandardMaterial,
} from "three";
import { GLASS_NAMES, PANEL_NAMES, panelState, type PanelName, type WearState } from "./damage";
import { joinParts } from "./joined";
import type { CarWheel } from "./model";
import type { DamageRig } from "./surfaceDamage";

/** Around the whole car: 2.3 m to its corners, and a dent moves them by 0.6 m at most. */
const bounds = () => new Sphere(new Vector3(0, 0.75, 0), 3);
const shape = () => ({ attributes: ["position", "normal"], bounds: bounds() });
/** In the middle of the cabin, behind every pane. */
const CABIN = new Vector3(0, 1.1, -0.5);

/**
 * Every pane once for each side of the cabin that the eye can see: first those that turn away from it,
 * then those in front of them. Bit i of the number of an order says that pane i faces the eye.
 */
function paneOrders(count: number): number[][] {
  const panes = Array.from({ length: count }, (_, i) => i);
  return Array.from({ length: 2 ** count }, (_, facing) => [
    ...panes.filter((i) => !(facing & (1 << i))),
    ...panes.filter((i) => facing & (1 << i)),
  ]);
}

function joinPanes(panes: readonly Mesh[]) {
  const outsides = panes.map(({ geometry }) => {
    const [corner, way] = [new Vector3(), new Vector3()];
    corner.fromBufferAttribute(geometry.getAttribute("position"), 0);
    way.fromBufferAttribute(geometry.getAttribute("normal"), 0);
    const plane = new Plane().setFromNormalAndCoplanarPoint(way, corner);
    return plane.distanceToPoint(CABIN) > 0 ? plane.negate() : plane;
  });
  const orders = paneOrders(panes.length);
  const glass = joinParts(panes, { ...shape(), orders });
  const { mesh } = glass;
  const each = (mesh.geometry.index as { count: number }).count / orders.length;
  const [eye, inverse] = [new Vector3(), new Matrix4()];
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    inverse.copy(mesh.matrixWorld).invert();
    eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
    let facing = 0;
    outsides.forEach((plane, i) => {
      if (plane.distanceToPoint(eye) > 0) facing |= 1 << i;
    });
    mesh.geometry.setDrawRange(each * facing, each);
  };
  return glass;
}

/** The same part of all four wheels: a bone takes each to its wheel. */
function joinWheels(wheels: readonly CarWheel[], name: string, skeleton: Skeleton) {
  const parts = wheels.map(({ rolling }) => rolling.getObjectByName(name) as Mesh);
  const row = joinParts(parts, { ...shape(), skeleton });
  row.mesh.castShadow = (parts[0] as Mesh).castShadow;
  return row;
}

/** Not that of three.js, but the same shader; the cars share it. */
const ONE_SIDED_SHADOW = new MeshDepthMaterial();

export interface DrawnCar {
  readonly root: Group;
  /** What stands still on the springs; all but the steering wheel. */
  readonly shell: Group;
  readonly wheels: readonly CarWheel[];
  readonly rig: Pick<DamageRig, "panels" | "glass" | "steering">;
}

export function createCarDrawing({ root, shell, wheels, rig }: DrawnCar) {
  const meshesOf = (group: Group) => {
    const meshes: Mesh[] = [];
    group.traverseVisible((part) => {
      if (part instanceof Mesh) meshes.push(part as Mesh);
    });
    return meshes;
  };
  const all = meshesOf(shell);
  const named = (name: string) =>
    (all.find((mesh) => mesh.name === name) as Mesh).material as MeshStandardMaterial;
  const of = (name: string) => all.filter(({ material }) => material === named(name));

  // The painted body without its panels is the first part.
  const paint = joinParts(of("paint"), { ...shape(), attributes: ["position", "normal", "uv"] });
  const glass = joinPanes(GLASS_NAMES.map((name) => rig.glass[name].pane));
  const cabin = joinParts(
    all.filter(
      (mesh) => mesh !== rig.steering && (mesh.material as MeshStandardMaterial).vertexColors,
    ),
    { ...shape(), attributes: ["position", "normal", "color"] },
  );
  const still = {
    ...{ paint, glass, cabin },
    chrome: joinParts(of("chrome"), shape()),
    trim: joinParts(of("trim"), shape()),
    headlights: joinParts(of("headlight"), shape()),
  };
  const bones = wheels.map(() => new Bone());
  // One for tyres and rims, so that the graphics card gets the places of the wheels once.
  const skeleton = new Skeleton(
    bones,
    bones.map(() => new Matrix4()),
  );
  const rolling = {
    tires: joinWheels(wheels, "tire", skeleton),
    rims: joinWheels(wheels, "rim", skeleton),
  };
  const joined = { ...still, ...rolling };
  for (const [name, { mesh }] of Object.entries(joined)) {
    mesh.name = `joined ${name}`;
    (name in rolling ? root : shell).add(mesh);
  }
  // Only the body throws a shadow, not its panels.
  const body = (all.find(({ name }) => name === "paint") as Mesh).geometry;
  const { count } = body.getAttribute("position");
  paint.mesh.castShadow = true;
  paint.mesh.onBeforeShadow = () => paint.mesh.geometry.setDrawRange(0, count);
  paint.mesh.onAfterShadow = () => paint.mesh.geometry.setDrawRange(0, Infinity);

  // The wheels have bones, so their shadows have a shader of their own. The ramps, the tank and others need
  // the plain one. The steering wheel brings it at the start, and its shadow is inside that of the body:
  // without it the first ramp in sight would stop the picture while the shader is made. It has a material
  // of its own for that: three.js has one for all others, and does not look for another shader when only
  // the side changes. So the body would take that of the steering wheel, and its own would come late.
  rig.steering.castShadow = true;
  rig.steering.customDepthMaterial = ONE_SIDED_SHADOW;
  (rig.steering.material as MeshStandardMaterial).shadowSide = BackSide;

  const partsOf = new Map(PANEL_NAMES.map((name) => [name, meshesOf(rig.panels[name].hinge)]));
  let apart: ReadonlySet<Mesh> | undefined;

  const update = () => {
    if (!apart) return;
    for (const { show } of Object.values(joined)) show(apart);
    for (const { scratch } of Object.values(rig.panels))
      for (const one of scratch.children) one.layers.mask = paint.mesh.layers.mask;
  };
  const turn = () => {
    wheels.forEach(({ steering, rolling }, i) => {
      steering.updateMatrix();
      rolling.updateMatrix();
      (bones[i] as Bone).matrixWorld.multiplyMatrices(steering.matrix, rolling.matrix);
    });
  };
  // Whoever measures the car finds its wheels in their places from the start.
  turn();
  return {
    /**
     * Joins what is joined with this wear. Until the first call each part draws itself: the car of the
     * traffic is made of the parts (streetModels.ts).
     */
    show({ panels }: Pick<WearState, "panels">) {
      const moves = (name: PanelName) => ["loose", "torn-off"].includes(panelState(panels[name]));
      apart = new Set(PANEL_NAMES.filter(moves).flatMap((name) => partsOf.get(name) as Mesh[]));
      update();
      turn();
    },
    /** Shows what has changed since: dents, paint, a pane or the driver. */
    update,
    /** Turns the wheels; call it after they have moved. */
    turn,
  };
}
export type CarDrawing = ReturnType<typeof createCarDrawing>;
