// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-026: one number says how many people the picture has room for, and free places cost
// nothing per frame. The bytes are counted where three.js hands them to WebGL.
import { InstancedBufferAttribute, InstancedMesh, PerspectiveCamera } from "three";
import { WebGLAttributes } from "three/src/renderers/webgl/WebGLAttributes.js";
import { describe, expect, it, vi } from "vitest";
import { MAX_WRECKS } from "../../../src/cars/wrecks";
import { createNpcLayer } from "../../../src/npc";
import { createBubbles } from "../../../src/npc/bubbles";
import { pedestrianPose } from "../../../src/npc/pedestrians";
import { MOST_GUESTS, MOST_PEOPLE, PERSON_PLACES } from "../../../src/npc/places";
import { fakeCanvas } from "../street/fakeCanvas";
import { picture } from "./alone";
import { town } from "./fixtures";

const FLOAT = Float32Array.BYTES_PER_ELEMENT;

/** The buffers of an instanced mesh with one entry for each place. */
const buffersOf = ({ instanceMatrix, geometry }: InstancedMesh) => [
  instanceMatrix,
  ...Object.values(geometry.attributes).filter(
    (attribute) => attribute instanceof InstancedBufferAttribute,
  ),
];

/** Target, first byte, numbers, first number and how many; without it all of them. */
type SubData = [number, number, Float32Array, number?, number?];

/** A graphics card that counts the bytes of a picture; the first one also makes the buffers. */
function card(mesh: InstancedMesh) {
  let bytes = 0;
  const gl = {
    ...{ ARRAY_BUFFER: 1, FLOAT: 2, createBuffer: () => ({}), bindBuffer: () => undefined },
    bufferData: (_: number, array: Float32Array) => (bytes += array.byteLength),
    bufferSubData: (...[, , array, , count = array.length]: SubData) => (bytes += count * FLOAT),
  };
  const attributes = new WebGLAttributes(gl as unknown as WebGL2RenderingContext);
  return () => {
    bytes = 0;
    for (const buffer of buffersOf(mesh)) attributes.update(buffer, gl.ARRAY_BUFFER);
    return bytes;
  };
}

/** A camera high above the origin that sees the whole town, or one that looks away from it. */
function camera(sees: boolean) {
  const view = new PerspectiveCamera(60, 1, 0.1, 2000);
  view.position.set(0, 600, 0.01);
  view.lookAt(0, sees ? 0 : 5000, 0);
  view.updateMatrixWorld();
  return view;
}

function crowd() {
  const layer = createNpcLayer(town(), { heightAt: () => 1, seed: 4, canvas: fakeCanvas() });
  const mesh = (name: string) => layer.object3d.getObjectByName(name) as InstancedMesh;
  const look = (sees: boolean) => {
    picture(layer, 1 / 60, { x: 0, z: 0 }, camera(sees));
  };
  return { layer, look, people: mesh("NPC people"), bubbles: mesh("Speech bubbles") };
}

describe("the places for people in the picture", () => {
  it("are one number: the largest crowd, a driver for each wreck and the guests", () => {
    expect([MOST_PEOPLE, MOST_GUESTS]).toEqual([750, 90]);
    expect(PERSON_PLACES).toBe(750 + MAX_WRECKS + 90);
    const { people, bubbles } = crowd();
    for (const mesh of [people, bubbles]) {
      expect(buffersOf(mesh).map(({ count }) => count)).toEqual(
        buffersOf(mesh).map(() => PERSON_PLACES),
      );
    }
  });

  it("send only the people who are drawn, and nothing in an empty view (REQ-073)", () => {
    const { layer, look, people } = crowd();
    const picture = card(people);
    look(true);
    // The first picture makes the buffers in full size, once.
    expect(picture()).toBe(PERSON_PLACES * (32 + 4) * FLOAT);
    look(true);
    const { drawnPedestrians } = layer.stats;
    expect(drawnPedestrians).toBe(100);
    // A matrix, the walk and four colours; nobody has a blotch, so that buffer stays as it is.
    expect(picture()).toBe(drawnPedestrians * (16 + 4 + 4 * 3) * FLOAT);
    look(false);
    expect(picture()).toBe(0);
  });

  it("send only the bubbles that are shown, however many places are free (REQ-073)", () => {
    const bytes = [3, 3000].map((places) => {
      const bubbles = createBubbles(fakeCanvas(), places);
      const picture = card(bubbles.mesh);
      bubbles.show(0);
      picture();
      bubbles.write(0, 1, 2, 3, 4);
      bubbles.write(1, 5, 6, 7, 8);
      bubbles.show(2);
      const two = picture();
      bubbles.show(0);
      return [two, picture()];
    });
    expect(bytes).toEqual([
      [2 * (16 + 1) * FLOAT, 0],
      [2 * (16 + 1) * FLOAT, 0],
    ]);
  });

  it("draw as many as there are places when more people come, not nobody", () => {
    const { layer, look, people, bubbles } = crowd();
    look(true);
    const [person] = layer.simulation.pedestrians;
    if (!person) throw new Error("no people");
    const shouting = { ...person, shouting: 1, line: 0 };
    vi.spyOn(layer.simulation, "pedestrians", "get").mockReturnValue(
      Array.from({ length: PERSON_PLACES + 5 }, () => shouting),
    );
    // 60 m above that person, where bubbles are shown too.
    const { x, z } = pedestrianPose(town().walk, person);
    const near = camera(true);
    near.position.set(x, 60, z);
    near.updateMatrixWorld();
    picture(layer, 0, { x: 0, z: 0 }, near);
    expect([people.count, bubbles.count]).toEqual([PERSON_PLACES, PERSON_PLACES]);
  });
});

describe("more people than places", () => {
  /** The town with these many people at one place and three at another, and a driver who yells there. */
  function full(elsewhere: number, here: number) {
    const all = crowd();
    all.look(true);
    const { simulation } = all.layer;
    const placeOf = (person: (typeof simulation.pedestrians)[number]) =>
      pedestrianPose(town().walk, person);
    const [near] = simulation.pedestrians;
    if (!near) throw new Error("no people");
    const { x, z } = placeOf(near);
    const away = simulation.pedestrians.find((person) => {
      const at = placeOf(person);
      return Math.hypot(at.x - x, at.z - z) > 60;
    });
    if (!away) throw new Error("nobody is far away");
    const people = [
      ...Array.from({ length: elsewhere }, () => away),
      ...Array.from({ length: here }, () => near),
    ];
    const driver = {
      ...{ id: 5, x: x + 2, z, heading: 0, phase: 0, pace: 0, shouting: 1, line: 0 },
      ...{ waving: 0, raise: 0, fold: 0 },
    };
    vi.spyOn(simulation, "pedestrians", "get").mockReturnValue(people);
    vi.spyOn(simulation.aftermath, "drivers", "get").mockReturnValue([driver as never]);
    // 60 m above the driver: it sees 35 m to each side.
    const view = camera(true);
    view.position.set(x, 60, z);
    view.lookAt(x, 0, z);
    view.updateMatrixWorld();
    picture(all.layer, 0, { x: 0, z: 0 }, view);
    const matrices = all.people.instanceMatrix.array;
    const drawnAt = Array.from({ length: all.people.count }, (_, slot) => matrices[slot * 16 + 12]);
    return { ...all, driver: drawnAt.filter((at) => at === Math.fround(driver.x)).length };
  }

  it("those out of view take no place from those in view", () => {
    const { people, bubbles, driver } = full(PERSON_PLACES, 3);
    expect([people.count, driver, bubbles.count]).toEqual([4, 1, 1]);
  });

  it("a driver who yells is drawn in any case", () => {
    const { people, bubbles, driver } = full(0, PERSON_PLACES + 20);
    expect([people.count, driver, bubbles.count]).toEqual([PERSON_PLACES, 1, 1]);
  });
});

describe("the numbers of a person", () => {
  it("fit into the 16 attributes that every graphics card has", () => {
    const { people } = crowd();
    // The matrix takes four.
    expect(Object.keys(people.geometry.attributes).length + 4).toBeLessThanOrEqual(16);
  });

  it("have a fold of the elbow and a blotch, both at rest today", () => {
    const { look, people } = crowd();
    look(true);
    const walk = people.geometry.getAttribute("instanceWalk");
    const blotch = people.geometry.getAttribute("instanceBlotch");
    expect([walk.itemSize, blotch.itemSize]).toEqual([4, 4]);
    expect(people.count).toBe(100);
    // Somebody walks, so the numbers are there and only the fold is at rest.
    const slots = Array.from({ length: people.count }, (_, slot) => slot);
    expect(slots.some((slot) => walk.getY(slot) > 0)).toBe(true);
    expect(slots.every((slot) => walk.getW(slot) === 0)).toBe(true);
    expect(blotch.array.every((value) => value === 0)).toBe(true);
  });
});
