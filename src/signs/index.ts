// SPDX-License-Identifier: GPL-3.0-or-later
// Needs a GPU (WebGL) and a browser canvas; the maths is in layout.ts, atlas.ts, geometry.ts,
// instances.ts and shader.ts. Two draw calls: the metal parts and the plates, each one InstancedMesh.
import {
  CanvasTexture,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import { packAtlas, plateFrame, plateText } from "./atlas";
import { plateGeometry } from "./geometry";
import { layoutPlate } from "./layout";
import { patchPlateShader } from "./shader";
import type { SignPosition } from "./layout";
import { createSignInstances, sameIndices, visibleSigns } from "./instances";
import type { HeightAt, PlateLabel, StreetSignRecord } from "./instances";
import { uploadSlots } from "../uploadSlots";

export type { StreetSignRecord } from "./instances";

const MEASURE_FONT_SIZE = 160;
// System fonts only, nothing is downloaded: DIN 1451-like faces first, then condensed sans faces.
const FONT_STACK =
  '"DIN 1451 Mittelschrift", "DIN 1451", "D-DIN Condensed", "D-DIN", Bahnschrift, ' +
  '"DIN Condensed", "Roboto Condensed", "Arial Narrow", "Nimbus Sans Narrow", ' +
  '"Liberation Sans Narrow", "DejaVu Sans Condensed", sans-serif';
// Close to RAL 5022 night blue, as on the Munich street-name plates; text and border are white.
const PLATE_BLUE = "#232c64";
const WHITE = "#ffffff";
export const PLATES_NAME = "Street sign plates";

function plateMaterial(texture: CanvasTexture) {
  const material = new MeshStandardMaterial({ map: texture, roughness: 0.38, metalness: 0 });
  material.onBeforeCompile = (shader) => patchPlateShader(shader);
  return material;
}

/** Draws every plate face once into a canvas atlas at 512 px per metre. */
function makeAtlas(names: readonly string[], anisotropy: number) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Street signs require a 2D canvas.");
  const setFont = (pixels: number) => {
    context.font = `600 ${pixels}px ${FONT_STACK}`;
    context.fontStretch = "condensed";
  };
  setFont(MEASURE_FONT_SIZE);
  const measure = (text: string) => context.measureText(text).width / MEASURE_FONT_SIZE;
  const layouts = names.map((name) => layoutPlate(name, measure));
  const atlas = packAtlas(layouts);
  // Resizing the canvas resets the drawing state, so the styles are set afterwards.
  canvas.width = atlas.width;
  canvas.height = Math.max(1, atlas.height);
  context.fillStyle = PLATE_BLUE;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.strokeStyle = context.fillStyle = WHITE;

  const labels = new Map<string, PlateLabel>();
  names.forEach((name, i) => {
    const layout = layouts[i];
    const slot = atlas.slots[i];
    if (!layout || !slot) return;
    const frame = plateFrame(slot);
    context.lineWidth = frame.lineWidth;
    context.beginPath();
    context.roundRect(frame.x, frame.y, frame.w, frame.h, frame.radius);
    context.stroke();
    for (const line of plateText(slot, layout)) {
      setFont(line.fontPixels);
      context.fillText(line.text, line.x, line.y, line.maxWidth);
    }
    labels.set(name, { width: layout.width, height: layout.height, uv: slot.uv });
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return { labels, texture };
}

export function createStreetSigns(
  signs: readonly StreetSignRecord[],
  heightAt: HeightAt,
  anisotropy: number,
): {
  object3d: Group;
  /** Draws the posts near any of these cameras: give those of all views (REQ-104). */
  update: (cameras: readonly SignPosition[]) => void;
  /** Posts and plates drawn since the last change of the visible set. */
  stats: () => { posts: number; plates: number };
  /** Moves every part of post `index` by `pose` from where it stands (REQ-041). */
  setPostPose: (index: number, pose: Matrix4) => void;
} {
  const object3d = new Group();
  object3d.name = "Street signs";
  if (signs.length === 0)
    return {
      object3d,
      update: () => undefined,
      stats: () => ({ posts: 0, plates: 0 }),
      setPostPose: () => undefined,
    };

  const names = [...new Set(signs.flatMap(({ plates }) => plates.map(({ name }) => name)))];
  const { labels, texture } = makeAtlas(names, anisotropy);
  const batches = createSignInstances(signs, heightAt, (name) => {
    const label = labels.get(name);
    if (!label) throw new Error(`Street signs: no plate for ${name}.`);
    return label;
  });

  const metal = new InstancedMesh(
    new CylinderGeometry(1, 1, 1, 12),
    new MeshStandardMaterial({ color: "#a9afb4", roughness: 0.45, metalness: 0.35 }),
    batches.reduce((count, { metal: parts }) => count + parts.length, 0),
  );
  metal.name = "Street sign posts";
  const plateCount = batches.reduce((count, { plates }) => count + plates.length, 0);
  const geometry = plateGeometry();
  const sizes = new InstancedBufferAttribute(new Float32Array(plateCount * 2), 2);
  const uvs = new InstancedBufferAttribute(new Float32Array(plateCount * 4), 4);
  for (const attribute of [sizes, uvs]) attribute.setUsage(DynamicDrawUsage);
  geometry.setAttribute("plateSize", sizes);
  geometry.setAttribute("plateUv", uvs);
  const plates = new InstancedMesh(geometry, plateMaterial(texture), plateCount);
  plates.name = PLATES_NAME;
  for (const mesh of [metal, plates]) {
    mesh.count = 0;
    // The visible instances are repacked when the set changes, so cached bounds would be stale.
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    object3d.add(mesh);
  }

  let shown: number[] | undefined;
  // REQ-041: the pose of each bent or fallen post; its parts are drawn moved by it.
  const poses = new Map<number, Matrix4>();
  const moved = new Matrix4();
  return {
    object3d,
    update(cameras) {
      const visible = visibleSigns(batches, cameras);
      // Buffers are uploaded only when a post enters or leaves the draw distance.
      if (shown && sameIndices(visible, shown)) return;
      shown = visible;
      let part = 0;
      let plate = 0;
      for (const index of visible) {
        const sign = batches[index];
        if (!sign) continue;
        const pose = poses.get(index);
        const place = (matrix: Matrix4) => (pose ? moved.multiplyMatrices(pose, matrix) : matrix);
        for (const matrix of sign.metal) metal.setMatrixAt(part++, place(matrix));
        for (const { matrix, size, uv } of sign.plates) {
          plates.setMatrixAt(plate, place(matrix));
          sizes.set(size, plate * 2);
          uvs.set(uv, plate++ * 4);
        }
      }
      metal.count = part;
      plates.count = plate;
      // Most posts are far away: only the slots in use go to the graphics card (REQ-073).
      uploadSlots(metal.instanceMatrix, 0, part);
      for (const attribute of [plates.instanceMatrix, sizes, uvs]) uploadSlots(attribute, 0, plate);
    },
    stats: () => ({ posts: shown?.length ?? 0, plates: plates.count }),
    setPostPose(index, pose) {
      poses.set(index, pose.clone());
      // The next update packs the instances again, with this pose.
      shown = undefined;
    },
  };
}
