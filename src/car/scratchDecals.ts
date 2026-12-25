// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The scratches on the car, one mesh each (REQ-036). Each is cut from the body of the car, and 24 of
 * them take most of a picture. So a picture cuts only what is new and else one at most (REQ-073):
 * the scratch that grows in a slide, or the next one on a panel that a hit or a repair has moved.
 */
import { Euler, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry } from "three";
import type { BufferAttribute, MeshBasicMaterial } from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import type { PanelName, Scratch } from "./damage";
import type { PanelRig } from "./surfaceDamage";

/** A shorter scratch does not show (m). */
const SHORTEST = 0.012;
/** In a slide a scratch is cut again after it has grown by this much (m). */
const GROWTH = 0.04;

interface Shown {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  scratch: Scratch;
  /** The length that it was cut with; a repair only fades it. */
  length: number;
  /** The shape of the panel that it was last compared with. */
  shape: number;
}

/** A panel; createCarModel sets the surface of each one. */
type Panel = Pick<PanelRig, "skin" | "scratch" | "surface">;

function cutFrom({ skin }: Panel, surface: Mesh, { panel, at }: Scratch, length: number) {
  const bumper = panel === "frontBumper" || panel === "rearBumper";
  const sign = panel.endsWith("Right") || panel === "rearBumper" ? -1 : 1;
  const point = bumper ? new Vector3(at, 0.44, sign * 2) : new Vector3(sign * 0.84, 0.59, at);
  const localRotation = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    bumper ? (sign > 0 ? 0 : Math.PI) : (sign * Math.PI) / 2,
  );
  skin.updateWorldMatrix(true, true);
  const worldRotation = skin.getWorldQuaternion(new Quaternion()).multiply(localRotation);
  const decal = new DecalGeometry(
    surface,
    skin.localToWorld(point),
    new Euler().setFromQuaternion(worldRotation),
    new Vector3(length, 0.19, 0.88),
  );
  return decal.applyMatrix4(new Matrix4().copy(skin.matrixWorld).invert());
}

/** Shows the scratches on these panels, all with one material. */
export function createScratchDecals(
  panels: Readonly<Record<PanelName, Panel>>,
  material: MeshBasicMaterial,
) {
  let list: readonly Scratch[] = [];
  let shown: Shown[] = [];
  /** A hit or a repair moved the panel below these; a picture cuts the one that waits longest. */
  const waiting = new Set<Shown>();
  /** The scratches that this picture has cut. */
  let cuts = 0;

  const surfaceOf = ({ scratch }: Shown) => panels[scratch.panel].surface as Mesh;
  /** Counts the changes of the shape: each dent and each step of a repair uploads the panel again. */
  const shapeOf = (item: Shown) =>
    (surfaceOf(item).geometry.getAttribute("position") as BufferAttribute).version;

  function cut(item: Shown) {
    const { mesh, scratch } = item;
    const surface = surfaceOf(item);
    item.length = Math.max(item.length, scratch.length);
    item.shape = shapeOf(item);
    waiting.delete(item);
    cuts += 1;
    mesh.geometry.dispose();
    mesh.geometry = cutFrom(panels[scratch.panel], surface, scratch, item.length);
    mesh.layers.mask = surface.layers.mask;
  }

  function add(scratch: Scratch): Shown {
    const mesh = new Mesh<BufferGeometry, MeshBasicMaterial>(undefined, material);
    mesh.name = "scratch decal";
    mesh.renderOrder = 3;
    panels[scratch.panel].scratch.add(mesh);
    const item = { mesh, scratch, length: 0, shape: 0 };
    cut(item);
    return item;
  }

  /** A share below 1 needs a material of its own; it uses the shader that is there already. */
  function fade({ mesh }: Shown, share: number) {
    const own = mesh.material !== material;
    if (share < 1) {
      if (!own) mesh.material = material.clone();
      mesh.material.opacity = share;
    } else if (own) {
      mesh.material.dispose();
      mesh.material = material;
    }
  }

  function remove(item: Shown) {
    waiting.delete(item);
    fade(item, 1);
    item.mesh.geometry.dispose();
    item.mesh.removeFromParent();
  }

  /** Finds the mesh of each scratch in the new list, which has the same order. True in a repair. */
  function follow(scratches: readonly Scratch[]): boolean {
    let repaired = false;
    const before = shown;
    const kept = new Set<Shown>();
    let from = 0;
    shown = [];
    for (const scratch of scratches) {
      if (scratch.length < SHORTEST) continue;
      const at = before.findIndex(
        (one, i) =>
          i >= from && one.scratch.panel === scratch.panel && one.scratch.at === scratch.at,
      );
      const item = before[at];
      if (item) {
        from = at + 1;
        kept.add(item);
        repaired ||= scratch.length < item.scratch.length;
        item.scratch = scratch;
        if (scratch.length >= item.length + GROWTH) cut(item);
        fade(item, Math.min(1, scratch.length / item.length));
      }
      shown.push(item ?? add(scratch));
    }
    for (const item of before) if (!kept.has(item)) remove(item);
    return repaired;
  }

  return {
    /** Shows this list; call it in every picture, also with the same one. */
    show(scratches: readonly Scratch[]) {
      cuts = 0;
      const changed = scratches !== list;
      list = scratches;
      const repaired = changed && follow(scratches);
      for (const item of shown) {
        const shape = shapeOf(item);
        if (shape === item.shape) continue;
        item.shape = shape;
        waiting.add(item);
      }
      if (cuts > 0) return;
      // The end of a slide shows as soon as the scratch grows no more.
      const sliding = changed && !repaired;
      const longer = ({ scratch, length }: Shown) => !sliding && scratch.length > length;
      const [next = shown.find(longer)] = waiting;
      if (next) cut(next);
    },
  };
}

export type ScratchDecals = ReturnType<typeof createScratchDecals>;
