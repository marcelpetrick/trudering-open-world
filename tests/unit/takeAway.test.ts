// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: a part that starts again frees what its old group had on the graphics card.
import {
  BoxGeometry,
  type BufferGeometry,
  Group,
  InstancedMesh,
  type Material,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PerspectiveCamera,
  Points,
  ShaderMaterial,
  Texture,
} from "three";
import { WebGLAttributes } from "three/src/renderers/webgl/WebGLAttributes.js";
import type { WebGLBindingStates } from "three/src/renderers/webgl/WebGLBindingStates.js";
import { WebGLGeometries } from "three/src/renderers/webgl/WebGLGeometries.js";
import type { WebGLInfo } from "three/src/renderers/webgl/WebGLInfo.js";
import { WebGLObjects } from "three/src/renderers/webgl/WebGLObjects.js";
import { describe, expect, it } from "vitest";
import { createReflectionMap } from "../../src/car/reflections";
import { CROWS } from "../../src/crows/open";
import { createCrowMeshes } from "../../src/crows/mesh";
import { createNpcLayer } from "../../src/npc";
import type { Box } from "../../src/cars/collision";
import type { TrafficCar } from "../../src/npc/traffic";
import { takeAway } from "../../src/takeAway";
import { ONE, picture } from "./npc/alone";
import { hitAt, town } from "./npc/fixtures";
import { fakeCanvas } from "./street/fakeCanvas";

interface Freed {
  addEventListener(type: "dispose", listener: () => void): void;
}
/** Adds the name to the list when the thing is freed. */
const watch = (list: string[], name: string, thing: Freed) =>
  thing.addEventListener("dispose", () => list.push(name));

describe("REQ-080 takeAway", () => {
  it("frees the shapes, the materials and the pictures of a group, and nothing outside it", () => {
    const freed: string[] = [];
    const parent = new Group();
    const group = new Group();
    const map = new Texture();
    const atlas = new Texture();
    const mesh = new Mesh(new BoxGeometry(), [
      new MeshBasicMaterial({ map }),
      new MeshBasicMaterial(),
    ]);
    const depth = new MeshBasicMaterial();
    mesh.customDepthMaterial = depth;
    const points = new Points(
      new BoxGeometry(),
      new ShaderMaterial({ uniforms: { map: { value: atlas }, rows: { value: 3 } } }),
    );
    const many = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2);
    group.add(mesh, new Group().add(points), many);
    const other = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    parent.add(group, other);
    const things: [string, Freed][] = [
      ["mesh", mesh.geometry],
      ["first", mesh.material[0] as Material],
      ["second", mesh.material[1] as Material],
      ["depth", depth],
      ["map", map],
      ["points", points.geometry],
      ["shader", points.material],
      ["atlas", atlas],
      ["many", many.geometry],
      ["many material", many.material],
      ["instances", many],
    ];
    for (const [name, thing] of things) watch(freed, name, thing);
    watch(freed, "other", other.geometry);
    watch(freed, "other", other.material);
    takeAway(group);
    expect(parent.children).toEqual([other]);
    expect(freed.sort()).toEqual(things.map(([name]) => name).sort());
  });

  it("frees all of the crows, and the next ones share nothing with them", () => {
    const [old, next] = [createCrowMeshes(CROWS).group, createCrowMeshes(CROWS).group];
    const [freed, kept] = [watchAll(old), watchAll(next)];
    takeAway(old);
    expect([...freed]).toEqual(expect.arrayContaining(geometriesOf(old)));
    expect(geometriesOf(old).length).toBeGreaterThan(1);
    expect([...kept]).toEqual([]);
  });
});

/** What three.js can free of a group, each with a name; a picture has the name of its property. */
function thingsOf(group: Object3D): [string, Freed][] {
  const things: [string, Freed][] = [];
  group.traverse((one) => {
    if (one instanceof InstancedMesh) things.push([`${one.name} instances`, one]);
    if (!(one instanceof Mesh || one instanceof Points)) return;
    const { name, geometry, material, customDepthMaterial } = one as Mesh<BufferGeometry, Material>;
    things.push([`${name} geometry`, geometry]);
    if (customDepthMaterial) things.push([`${name} depth`, customDepthMaterial]);
    things.push([`${name} material`, material]);
    const uniforms = material instanceof ShaderMaterial ? material.uniforms : {};
    const values = Object.entries(uniforms).map(([key, { value }]) => [key, value as unknown]);
    for (const [key, value] of [...Object.entries(material), ...values] as [string, unknown][])
      if (value instanceof Texture) things.push([`${name} ${key}`, value]);
  });
  return things;
}

/** The names of all that is freed of a group from now on. */
function watchAll(group: Object3D): Set<string> {
  const freed = new Set<string>();
  for (const [name, thing] of thingsOf(group))
    thing.addEventListener("dispose", () => freed.add(name));
  return freed;
}

const geometriesOf = (group: Object3D) =>
  thingsOf(group).flatMap(([name]) => (name.endsWith("geometry") ? [name] : []));

/** A graphics card that counts its buffers. The code of three.js sends and frees them. */
function card(group: Object3D): Set<object> {
  const live = new Set<object>();
  const gl = {
    createBuffer() {
      const buffer = {};
      live.add(buffer);
      return buffer;
    },
    deleteBuffer: (buffer: object) => live.delete(buffer),
    bindBuffer: () => undefined,
    bufferData: () => undefined,
  } as unknown as WebGLRenderingContext;
  const info = { memory: { geometries: 0 }, render: { frame: 1 } } as unknown as WebGLInfo;
  const states = {
    releaseStatesOfGeometry: () => undefined,
    releaseStatesOfObject: () => undefined,
  } as unknown as WebGLBindingStates;
  const attributes = new WebGLAttributes(gl);
  // The types of three.js leave out the last argument.
  const Geometries = WebGLGeometries as unknown as new (...args: unknown[]) => WebGLGeometries;
  const geometries = new Geometries(gl, attributes, info, states);
  const objects = new WebGLObjects(gl, geometries, attributes, states, info);
  group.traverse((one) => {
    if (!(one instanceof Mesh || one instanceof Points)) return;
    const { index } = objects.update(one);
    if (index) attributes.update(index, 0);
  });
  return live;
}

/** People and traffic, with one car that was hit. */
function people() {
  const layer = createNpcLayer(town(), {
    seed: 1,
    heightAt: () => 0,
    insideFootprint: () => false,
    canvas: fakeCanvas(),
  });
  picture(layer, 1 / 60, { x: 0, z: 0 }, new PerspectiveCamera());
  const car = layer.simulation.cars[0] as TrafficCar;
  const { x, z } = layer.simulation.carBoxes()[0] as Box;
  layer.simulation.throwCar(car, 0, hitAt([x, z], [0, 1], 40), true, ONE);
  return layer;
}

describe("REQ-080 the people and the traffic", () => {
  it("dispose() frees all that takeAway() would, but not the sky that all cars share", () => {
    const [old, next, other] = [people(), people(), people()];
    const [freed, kept] = [watchAll(old.object3d), watchAll(next.object3d)];
    const [buffers, nextBuffers] = [card(old.object3d), card(next.object3d)];
    const inUse = nextBuffers.size;
    const names = new Set(thingsOf(old.object3d).map(([name]) => name));
    expect(buffers.size).toBeGreaterThan(40);
    old.dispose();
    const gone = [...freed].sort();
    expect(buffers.size).toBe(0);

    // The red car and the next layer reflect the same picture of the sky.
    const sky = ["NPC cars 0 envMap", "NPC cars 1 envMap", "NPC wreck envMap"];
    const shared = thingsOf(next.object3d).filter(([name]) => sky.includes(name));
    expect(shared.map(([, thing]) => thing === createReflectionMap())).toEqual([true, true, true]);
    expect([...names].filter((name) => !freed.has(name)).sort()).toEqual(sky);
    expect(names).toContain("Speech bubbles map");
    expect(names).toContain("NPC wreck geometry");

    // Nothing of the next layer has gone.
    expect([...kept]).toEqual([]);
    expect(nextBuffers.size).toBe(inUse);

    // takeAway() would free the sky too, so the layer must not go that way.
    const taken = watchAll(other.object3d);
    takeAway(other.object3d);
    expect([...taken].filter((name) => !sky.includes(name)).sort()).toEqual(gone);
  });
});
