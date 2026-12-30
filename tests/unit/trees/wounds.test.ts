// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-076: which wounds are drawn, where, and that they move with their tree. All in one mesh.
import {
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Texture,
  Vector3,
  type BufferAttribute,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { createTreeMeshes } from "../../../src/trees";
import type { TreeRecord } from "../../../src/trees/instances";
import { createWoundMesh, MOST_WOUNDS, type Wounds } from "../../../src/trees/woundMesh";
import { drawFibres } from "../../../src/trees/woundTexture";

const GROUND = 3;
/** A row of trees of 12 m, 10 m apart, on flat ground. */
const row = (count: number): TreeRecord[] =>
  Array.from({ length: count }, (_, i) => ({ x: 10 * i, z: 0, height: 12, kind: 1 }));
const hurt = (
  tree: number,
  damage = 0.4,
  sides: readonly (readonly [number, number])[] = [[0, -1]],
) =>
  ({
    tree,
    damage,
    wounds: sides.map((side) => ({ side, height: 0.5, damage: damage / sides.length })),
  }) satisfies Wounds;

function setup(count = 3) {
  const image = { width: 1024, height: 1024 };
  const textures = { broadleaf: new Texture(image), conifer: new Texture(image) };
  const forest = createTreeMeshes(row(count), () => GROUND, textures);
  const [mesh] = forest.woundMeshes as unknown as [Mesh];
  const look = (x: number) => {
    forest.updateLod(new Vector3(x, GROUND + 6, -4));
  };
  /** Every corner that is drawn. */
  const corners = () => {
    const { index, drawRange } = mesh.geometry;
    const position = mesh.geometry.getAttribute("position");
    const used = new Set(Array.from({ length: drawRange.count }, (_, i) => index?.getX(i) ?? NaN));
    return [...used].map((i) => new Vector3().fromBufferAttribute(position, i));
  };
  /** The rows of the trees whose wounds are drawn, for trees that stand. */
  const shown = () =>
    [...new Set(corners().map(({ x }) => Math.round(x / 10)))].sort((a, b) => a - b);
  return { ...forest, mesh, look, corners, shown };
}

describe("REQ-076 the drawn wounds", () => {
  it("are nothing in a forest that nobody has hurt", () => {
    const { mesh, look } = setup();
    look(0);
    expect(mesh.visible).toBe(false);
    expect(mesh.geometry.drawRange.count).toBe(0);
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(true);
  });

  it("are nothing without a tree", async () => {
    const empty = createTreeMeshes([], () => 0);
    expect(empty.woundMeshes).toEqual([]);
    await expect(empty.setWounds(hurt(0))).resolves.toBeUndefined();
    await expect(empty.loadWounds()).resolves.toBeUndefined();
  });

  it("lie on the side that was hit, at the height of the hit, in the next picture", async () => {
    const { mesh, look, corners, setWounds } = setup();
    look(0);
    await setWounds(hurt(1));
    expect(mesh.visible).toBe(false);
    look(0);
    expect(mesh.visible).toBe(true);
    const all = corners();
    const middle = all.reduce((sum, at) => sum.addScaledVector(at, 1 / all.length), new Vector3());
    expect(middle.x).toBeCloseTo(10, 0);
    expect(middle.y - GROUND).toBeGreaterThan(0.4);
    expect(middle.y - GROUND).toBeLessThan(0.65);
    for (const { z } of all) expect(z).toBeLessThan(0);
    // The normals point away from the trunk.
    const normal = mesh.geometry.getAttribute("normal");
    expect(new Vector3().fromBufferAttribute(normal, 0).z).toBeLessThan(-0.9);
  });

  it("REQ-104 are drawn when one of the views is near", async () => {
    const { updateLod, shown, setWounds } = setup();
    await setWounds(hurt(1));
    const [far, near] = [5000, 0].map((x) => {
      const camera = new PerspectiveCamera(60, 1, 0.1, 3000);
      camera.position.set(x, GROUND + 6, -4);
      return camera;
    }) as [PerspectiveCamera, PerspectiveCamera];
    updateLod(far.position, far);
    expect(shown()).toEqual([]);
    updateLod(far.position, far, [near]);
    expect(shown()).toEqual([1]);
  });

  it("load with the first hit, and hits that come meanwhile are not lost", async () => {
    const { look, shown, setWounds, setPose } = setup();
    const loading = [setWounds(hurt(0)), setWounds(hurt(2))];
    // Nothing breaks when a tree moves or a picture is drawn before that.
    setPose(0, new Matrix4());
    look(0);
    expect(shown()).toEqual([]);
    await Promise.all(loading);
    look(0);
    expect(shown()).toEqual([0, 2]);
  });

  it("show at once after the drawing was loaded ahead", async () => {
    const { mesh, look, shown, loadWounds, setWounds } = setup();
    await loadWounds();
    look(0);
    // Loading alone draws nothing.
    expect(mesh.visible).toBe(false);
    void setWounds(hurt(1));
    look(0);
    expect(shown()).toEqual([1]);
    // A second load keeps them.
    await loadWounds();
    look(0);
    expect(shown()).toEqual([1]);
  });

  it("show with a load ahead when the hit before could not load them", async () => {
    const { look, shown, loadWounds, setWounds } = setup();
    vi.doMock("../../../src/trees/wounds", () => {
      throw new Error("offline");
    });
    await expect(loadWounds()).rejects.toThrow();
    await expect(setWounds(hurt(2))).rejects.toThrow();
    vi.doUnmock("../../../src/trees/wounds");
    await loadWounds();
    look(0);
    expect(shown()).toEqual([2]);
  });

  it("show after the next hit when the first one could not load them", async () => {
    const { look, shown, setWounds } = setup();
    vi.doMock("../../../src/trees/wounds", () => {
      throw new Error("offline");
    });
    await expect(setWounds(hurt(0))).rejects.toThrow();
    vi.doUnmock("../../../src/trees/wounds");
    look(0);
    expect(shown()).toEqual([]);
    await setWounds(hurt(1));
    look(0);
    expect(shown()).toEqual([0, 1]);
  });

  it("shows each side of a tree, and more after another hit", async () => {
    const { look, corners, setWounds } = setup();
    await setWounds(hurt(0));
    look(0);
    const before = corners().length;
    await setWounds(
      hurt(0, 0.7, [
        [0, -1],
        [0, 1],
      ]),
    );
    look(0);
    expect(corners().length).toBeGreaterThan(2 * before);
    expect(corners().some(({ z }) => z > 0.2)).toBe(true);
  });

  it("move with the tree when it leans and falls, and go with it", async () => {
    const { mesh, look, corners, setWounds, setPose } = setup();
    await setWounds(hurt(0));
    look(0);
    const standing = corners();
    // It falls about its foot to +x and slides by 2 m.
    const foot = new Matrix4().makeTranslation(0, -GROUND, 0);
    const pose = new Matrix4().makeRotationZ(-Math.PI / 2).multiply(foot);
    pose.premultiply(new Matrix4().makeTranslation(2, GROUND, 0));
    setPose(0, pose);
    look(0);
    const lying = corners();
    expect(lying).toHaveLength(standing.length);
    standing.forEach((at, i) => {
      expect(lying[i]?.distanceTo(at.clone().applyMatrix4(pose))).toBeLessThan(1e-3);
    });
    // A wound that comes after the first move lies at the right side, too.
    await setWounds(hurt(0, 0.5));
    look(0);
    expect(Math.max(...corners().map(({ z }) => z))).toBeLessThan(0);
    setPose(0, new Matrix4().makeScale(0, 0, 0));
    look(0);
    expect(mesh.visible).toBe(false);
  });

  it("are written again only for the tree that moves", async () => {
    const { mesh, look, corners, setWounds, setPose } = setup(4);
    for (const tree of [0, 1, 2]) await setWounds(hurt(tree));
    look(0);
    const [position, normal, color, uv] = ["position", "normal", "color", "uv"].map(
      (name) => mesh.geometry.getAttribute(name) as BufferAttribute,
    ) as [BufferAttribute, BufferAttribute, BufferAttribute, BufferAttribute];
    const { index } = mesh.geometry;
    const versions = [color, uv, index].map((one) => one?.version);
    const before = corners();
    // The graphics card has taken what was written.
    for (const one of [position, normal]) one.clearUpdateRanges();
    const pose = new Matrix4().makeTranslation(0, 0, 3);
    setPose(1, pose);
    look(0);
    const after = corners();
    const moved = before.filter((at, i) => at.distanceTo(after[i] as Vector3) > 1e-6);
    expect(moved.length).toBeGreaterThan(20);
    for (const { x } of moved) expect(x).toBeCloseTo(10, 0);
    expect(after.filter(({ z }) => z > 2)).toHaveLength(moved.length);
    for (const one of [position, normal]) {
      const written = one.updateRanges.reduce((sum, { count }) => sum + count, 0);
      expect(written).toBe(3 * moved.length);
    }
    expect([color, uv, index].map((one) => one?.version)).toEqual(versions);
  });

  it("stay as they are when a tree moves that nobody has hurt, or whose wounds are not drawn", async () => {
    const { mesh, look, corners, setWounds, setPose } = setup(MOST_WOUNDS + 2);
    for (let tree = 0; tree <= MOST_WOUNDS; tree++) await setWounds(hurt(tree));
    look(0);
    const position = mesh.geometry.getAttribute("position") as BufferAttribute;
    const [version, before] = [position.version, corners()];
    for (const tree of [MOST_WOUNDS, MOST_WOUNDS + 1])
      setPose(tree, new Matrix4().makeTranslation(0, 0, 3));
    look(0);
    expect(position.version).toBe(version);
    expect(corners()).toEqual(before);
  });

  it("make room for others when a trunk was cleared away", async () => {
    const { look, shown, setWounds, setPose } = setup(MOST_WOUNDS + 1);
    for (let tree = 0; tree <= MOST_WOUNDS; tree++) await setWounds(hurt(tree));
    look(0);
    expect(shown()).not.toContain(MOST_WOUNDS);
    setPose(3, new Matrix4().makeScale(0, 0, 0));
    look(0);
    expect(shown()).not.toContain(3);
    expect(shown()).toContain(MOST_WOUNDS);
  });

  it("take no room for trees that were cleared away before the drawing was loaded", async () => {
    const { look, shown, setWounds, setPose } = setup(MOST_WOUNDS + 1);
    const loading = Array.from({ length: MOST_WOUNDS }, (_, tree) => {
      const wounds = setWounds(hurt(tree));
      setPose(tree, new Matrix4().makeScale(0, 0, 0));
      return wounds;
    });
    await Promise.all(loading);
    await setWounds(hurt(MOST_WOUNDS));
    look(0);
    expect(shown()).toEqual([MOST_WOUNDS]);
  });

  it("are the nearest ones, and the others stay known", async () => {
    const { look, shown, setWounds } = setup(60);
    for (let tree = 0; tree < 60; tree++) await setWounds(hurt(tree));
    look(0);
    expect(shown()).toEqual(Array.from({ length: MOST_WOUNDS }, (_, i) => i));
    look(590);
    expect(shown()).toEqual(Array.from({ length: MOST_WOUNDS }, (_, i) => 60 - MOST_WOUNDS + i));
    look(0);
    expect(shown()).toContain(0);
  });

  it("are not drawn where the tree is only a flat picture, from 250 m", async () => {
    const { mesh, look, setWounds } = setup();
    await setWounds(hurt(0));
    look(251);
    expect(mesh.visible).toBe(false);
    look(245);
    expect(mesh.visible).toBe(true);
    look(251);
    expect(mesh.visible).toBe(false);
  });

  it("lie on the trunk of each level of detail", async () => {
    const { look, corners, setWounds } = setup();
    await setWounds(hurt(0));
    const near = (x: number) => {
      look(x);
      return corners()
        .slice(0, 60)
        .map((at) => at.toArray());
    };
    const [first, middle, far] = [near(0), near(50), near(120)];
    expect(first).not.toEqual(middle);
    expect(middle).not.toEqual(far);
    expect(near(0)).toEqual(first);
  });

  it("cost nothing while neither the camera nor a tree moves", async () => {
    const { mesh, look, setWounds, setPose } = setup();
    const position = mesh.geometry.getAttribute("position") as unknown as { version: number };
    await setWounds(hurt(0));
    look(0);
    const { version } = position;
    look(0);
    // Within the same level of detail, and for a tree without a wound.
    look(5);
    setPose(1, new Matrix4());
    look(5);
    expect(position.version).toBe(version);
    setPose(0, new Matrix4().makeTranslation(1, 0, 0));
    look(5);
    expect(position.version).toBe(version + 1);
  });

  it("are one mesh with one material, whose fibres are drawn by code", () => {
    const { woundMeshes, mesh } = setup();
    expect(woundMeshes).toHaveLength(1);
    expect(mesh.material).toBeInstanceOf(MeshStandardMaterial);
    const { map } = createWoundMesh().material;
    drawFibres(map);
    const data = map.image.data as Uint8Array;
    const tones = Array.from({ length: data.length / 4 }, (_, i) => data[4 * i] ?? NaN);
    expect(Math.min(...tones)).toBeGreaterThan(60);
    expect(Math.max(...tones)).toBe(255);
    // The fibres run along the trunk: neighbours across differ more than neighbours along it.
    const differ = (step: number) =>
      tones
        .slice(0, -64)
        .reduce((sum, tone, i) => sum + Math.abs(tone - (tones[i + step] ?? 0)), 0);
    expect(differ(1)).toBeGreaterThan(2 * differ(64));
  });
});
