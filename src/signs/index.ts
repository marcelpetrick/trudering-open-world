// SPDX-License-Identifier: GPL-3.0-or-later
// Needs a GPU (WebGL) and a browser canvas; the maths is in layout.ts, atlas.ts, geometry.ts and
// instances.ts. Two draw calls: the metal parts and the plates, each one InstancedMesh.
import {
  CanvasTexture,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import { packAtlas, plateFrame, plateText } from "./atlas";
import { plateGeometry } from "./geometry";
import { layoutPlate } from "./layout";
import type { SignPosition } from "./layout";
import { createSignInstances, sameIndices, visibleSigns } from "./instances";
import type { HeightAt, PlateLabel, StreetSignRecord } from "./instances";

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

// The plate slab: each vertex is its corner (plateAnchor) times the plate size plus its offset,
// so the 25 mm corners keep their shape on every plate. The back face shows the text mirrored
// back, so it reads correctly from behind. The edge (platePart 2) is bare aluminium.
const PLATE_VERTEX_HEAD = `attribute vec2 plateAnchor;
attribute float platePart;
attribute vec2 plateSize;
attribute vec4 plateUv;
varying float vPlateEdge;
`;
const PLATE_UV = `vec2 platePoint = plateAnchor * plateSize + position.xy;
vec2 plateFace = platePoint / plateSize + 0.5;
if (platePart > 0.5 && platePart < 1.5) plateFace.x = 1.0 - plateFace.x;
vMapUv = plateUv.xy + plateFace * plateUv.zw;
vPlateEdge = step(1.5, platePart);`;
const PLATE_EDGE = `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.57, 0.6), vPlateEdge);`;
const PLATE_FINISH = `roughnessFactor = mix(roughnessFactor, 0.3, vPlateEdge);
metalnessFactor = mix(metalnessFactor, 0.6, vPlateEdge);`;
// Retroreflective sheeting: the face stays bright also in the shade.
const PLATE_GLOW = `totalEmissiveRadiance += diffuseColor.rgb * 0.22 * (1.0 - vPlateEdge);`;

/** Inserts code after (or in place of) a three.js shader chunk; throws when the chunk is gone. */
function inject(source: string, chunk: string, code: string, replace = false): string {
  const include = `#include <${chunk}>`;
  if (!source.includes(include)) throw new Error(`Street signs: shader chunk ${chunk} is missing.`);
  return source.replace(include, replace ? code : `${include}\n${code}`);
}

function plateMaterial(texture: CanvasTexture) {
  const material = new MeshStandardMaterial({ map: texture, roughness: 0.38, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    let vertex = PLATE_VERTEX_HEAD + shader.vertexShader;
    vertex = inject(vertex, "uv_vertex", PLATE_UV, true);
    shader.vertexShader = inject(vertex, "begin_vertex", "transformed.xy = platePoint;");
    let fragment = "varying float vPlateEdge;\n" + shader.fragmentShader;
    fragment = inject(fragment, "map_fragment", PLATE_EDGE);
    fragment = inject(fragment, "metalnessmap_fragment", PLATE_FINISH);
    shader.fragmentShader = inject(fragment, "emissivemap_fragment", PLATE_GLOW);
  };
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
  update: (cameraPos: SignPosition) => void;
  /** Posts and plates drawn since the last change of the visible set. */
  stats: () => { posts: number; plates: number };
} {
  const object3d = new Group();
  object3d.name = "Street signs";
  if (signs.length === 0)
    return { object3d, update: () => {}, stats: () => ({ posts: 0, plates: 0 }) };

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
  return {
    object3d,
    update(cameraPos) {
      const visible = visibleSigns(batches, cameraPos);
      // Buffers are uploaded only when a post enters or leaves the draw distance.
      if (shown && sameIndices(visible, shown)) return;
      shown = visible;
      let part = 0;
      let plate = 0;
      for (const index of visible) {
        const sign = batches[index];
        if (!sign) continue;
        for (const matrix of sign.metal) metal.setMatrixAt(part++, matrix);
        for (const { matrix, size, uv } of sign.plates) {
          plates.setMatrixAt(plate, matrix);
          sizes.set(size, plate * 2);
          uvs.set(uv, plate++ * 4);
        }
      }
      metal.count = part;
      plates.count = plate;
      metal.instanceMatrix.needsUpdate = true;
      plates.instanceMatrix.needsUpdate = true;
      sizes.needsUpdate = true;
      uvs.needsUpdate = true;
    },
    stats: () => ({ posts: shown?.length ?? 0, plates: plates.count }),
  };
}
