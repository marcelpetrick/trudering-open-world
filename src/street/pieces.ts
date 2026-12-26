// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-059: the small pieces that fly off a broken obstacle: planks, leaves, bark, stones, glass
 * and metal. This is their empty mesh, one draw call for all of them and none without one. It is
 * there from the start, so the first break needs no new shader. The code that throws them
 * (flyingPieces.ts) loads after the first picture (REQ-073); what breaks before that waits for it.
 */
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  DoubleSide,
  DynamicDrawUsage,
  InstancedMesh,
  MeshStandardMaterial,
} from "three";
import type { GroundHeight } from "../fx/debris";
import type { PlantRecord } from "../trees/instances";
import type { Wounded } from "./breakables";
import type { BreakKind } from "./breakRules";
import type { Flying } from "./flyingPieces";
import type { StreetLifeData } from "./furniture";
import type { PointXZ } from "./posts";

export const MAX_PIECES = 240;
/** A piece lies on the ground until then. */
export const PIECE_SECONDS = 30;

/** Where pieces come from: between two points on the ground, up to a height. */
export interface PieceSource {
  readonly from: PointXZ;
  readonly to: PointXZ;
  readonly height: number;
  /** Direction and speed (m/s) of the hit. */
  readonly travel: PointXZ;
  readonly speed: number;
}

/** What the pieces need to know of the world. */
export interface PieceWorld {
  readonly groundAt: GroundHeight;
  /** The trees and hedges, for the green and the form of their leaves. */
  readonly trees: readonly PlantRecord[];
  readonly street: Pick<StreetLifeData, "hedges" | "fences">;
  /** Hears why the code did not load. */
  readonly warn: (error: unknown) => void;
}

export function createPieces(world: PieceWorld) {
  // Every piece draws all forms (a box, a leaf, two twigs) and shrinks those that it is not.
  const material = new MeshStandardMaterial({
    roughness: 0.9,
    vertexColors: true,
    side: DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float part, form;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ntransformed *= step(abs(part - form), 0.5);",
      );
  };
  // Three.js looks at the names of the attributes when it makes the shader, so they are all there.
  const geometry = new BufferGeometry();
  for (const name of ["position", "normal", "color", "part", "form"])
    geometry.setAttribute(name, new Float32BufferAttribute([], 3));
  const mesh = new InstancedMesh(geometry, material, MAX_PIECES);
  mesh.name = "Broken pieces";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.setColorAt(0, new Color());
  mesh.count = 0;
  mesh.visible = false;

  let flying: Flying | undefined;
  /** What broke before the code was there, and how long ago (s). */
  let waiting: { readonly thrown: (flying: Flying) => void; age: number }[] = [];
  async function load(): Promise<void> {
    try {
      const { createFlying } = await import("./flyingPieces");
      flying ??= createFlying(mesh, world);
    } catch (error) {
      world.warn(error);
    }
  }
  function fly(thrown: (flying: Flying) => void) {
    if (flying) thrown(flying);
    else {
      waiting.push({ thrown, age: 0 });
      void load();
    }
  }

  return {
    mesh,
    get count() {
      return mesh.count;
    },
    /** Loads the code that throws the pieces. When that fails, the next break tries again. */
    load,
    /** Throws the pieces of one kind; `of` is the row of the tree or of the piece of hedge. */
    burst(kind: BreakKind, source: PieceSource, of?: number) {
      fly((pieces) => {
        pieces.burst(kind, source, of);
      });
    },
    /** REQ-076: throws bark, splinters and leaves off a tree that stands. */
    tear(wounded: Wounded) {
      fly((pieces) => {
        pieces.tear(wounded);
      });
    },
    /**
     * One fixed step; pieces that lie still cost nothing. What waited for the code is thrown here,
     * under the guard of the effects, and is forgotten when its pieces would be gone by now.
     */
    step(dt: number) {
      for (const one of waiting) one.age += dt;
      waiting = waiting.filter(({ age }) => age < PIECE_SECONDS);
      if (!flying) return;
      for (const { thrown } of waiting.splice(0)) thrown(flying);
      flying.step(dt);
    },
  };
}

export type Pieces = ReturnType<typeof createPieces>;
