// SPDX-License-Identifier: GPL-3.0-or-later
// Needs a GPU (WebGL) and a browser canvas; the maths is in layout.ts and instances.ts.
import {
  CanvasTexture,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { isSignVisible, layoutPlate } from "./layout";
import type { SignPosition } from "./layout";
import { atlasGrid, atlasSlot, createSignInstances, plateText, POLE_RADIUS } from "./instances";
import type { AtlasLabel, HeightAt, StreetSignRecord } from "./instances";

export type { StreetSignRecord } from "./instances";

const MEASURE_FONT_SIZE = 160;
// System fonts only: DIN 1451-like faces first, then narrow and plain sans fallbacks.
const FONT_STACK =
  '"DIN 1451", "D-DIN", "Bahnschrift", "DIN Alternate", "Arial Narrow", "Liberation Sans Narrow", Arial, sans-serif';
// Close to RAL 5017 traffic blue; the text and border are white.
const PLATE_BLUE = "#005b8c";

const font = (pixels: number) => `bold ${pixels}px ${FONT_STACK}`;

function makeAtlas(labelCount: number) {
  const canvas = document.createElement("canvas");
  const grid = atlasGrid(labelCount);
  canvas.width = grid.width;
  canvas.height = grid.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Street signs require a 2D canvas.");

  const labels = new Map<string, AtlasLabel>();
  context.fillStyle = PLATE_BLUE;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.strokeStyle = context.fillStyle = "#ffffff";
  context.lineWidth = 2;

  const labelFor = (name: string): AtlasLabel => {
    const stored = labels.get(name);
    if (stored) return stored;
    context.font = font(MEASURE_FONT_SIZE);
    const layout = layoutPlate(name, (text) => context.measureText(text).width / MEASURE_FONT_SIZE);
    const slot = atlasSlot(labels.size, grid, layout);
    context.strokeRect(slot.x + 2, slot.y + 2, slot.w - 4, slot.h - 4);
    for (const line of plateText(slot, layout)) {
      context.font = font(line.fontPixels);
      context.fillText(line.text, line.x, line.y, line.maxWidth);
    }
    const label: AtlasLabel = { ...layout, uv: slot.uv };
    labels.set(name, label);
    return label;
  };
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { labelFor, texture };
}

export function createStreetSigns(
  signs: readonly StreetSignRecord[],
  heightAt: HeightAt,
): { object3d: Group; update: (cameraPos: SignPosition) => void } {
  const object3d = new Group();
  object3d.name = "Street signs";
  if (signs.length === 0) return { object3d, update: () => {} };

  const names = new Set(signs.flatMap(({ plates }) => plates.map(({ name }) => name)));
  const { labelFor, texture } = makeAtlas(names.size);
  const batches = createSignInstances(signs, heightAt, labelFor);

  const poleMesh = new InstancedMesh(
    new CylinderGeometry(POLE_RADIUS, POLE_RADIUS, 1, 8),
    new MeshStandardMaterial({ color: "#888e93" }),
    batches.length,
  );
  const faceCount = batches.reduce((count, batch) => count + batch.faces.length, 0);
  const faceGeometry = new PlaneGeometry();
  const uvRects = new Float32Array(faceCount * 4);
  const uv = new InstancedBufferAttribute(uvRects, 4).setUsage(DynamicDrawUsage);
  faceGeometry.setAttribute("plateUv", uv);
  const faceMaterial = new MeshBasicMaterial({ map: texture, toneMapped: false });
  faceMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "attribute vec4 plateUv;\n" +
      shader.vertexShader.replace(
        "#include <uv_vertex>",
        "#include <uv_vertex>\nvMapUv = plateUv.xy + vMapUv * plateUv.zw;",
      );
  };
  const faceMesh = new InstancedMesh(faceGeometry, faceMaterial, faceCount);
  for (const mesh of [poleMesh, faceMesh]) {
    mesh.count = 0;
    // The visible instances are repacked each frame, so cached bounds would be stale.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    object3d.add(mesh);
  }

  return {
    object3d,
    update(cameraPos) {
      let poleIndex = 0;
      let faceIndex = 0;
      for (const { position, pole, faces } of batches) {
        if (!isSignVisible(position, cameraPos)) continue;
        poleMesh.setMatrixAt(poleIndex++, pole);
        for (const face of faces) {
          faceMesh.setMatrixAt(faceIndex, face.matrix);
          uvRects.set(face.uv, faceIndex++ * 4);
        }
      }
      poleMesh.count = poleIndex;
      faceMesh.count = faceIndex;
      poleMesh.instanceMatrix.needsUpdate = true;
      faceMesh.instanceMatrix.needsUpdate = true;
      uv.needsUpdate = true;
    },
  };
}
