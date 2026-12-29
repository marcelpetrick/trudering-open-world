// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-065: one house is made when its door opens, and all of it goes when the player leaves.
import {
  DirectionalLight,
  Group,
  HemisphereLight,
  type Material,
  Mesh,
  type MeshBasicMaterial,
  Scene,
  Texture,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { createCharacter } from "../../../src/character";
import { createHouse, EXPOSURE } from "../../../src/inside/house";
import type { HouseFacts } from "../../../src/inside/facts";
import { START } from "../../../src/inside/walk";
import { DAY, light } from "../../../src/look/light";
import { lampMapStrength } from "../../../src/night/lampMap";
import { speechCanvas } from "./fixtures";
import { KINDS, someHouse } from "./plans";

// Many houses are made here; a loaded machine needs more than the usual 5 s.
vi.setConfig({ testTimeout: 60_000 });

const player = createCharacter();
const open = (facts: HouseFacts, onStep: () => void = () => undefined) =>
  createHouse({ facts, player, onStep, createCanvas: speechCanvas });
const HOME = { low: -4, high: 5, depth: 10, storeys: 2 };
const orbit = { yaw: 0, pitch: 0.25, distance: 5 };
const go = { forward: 1, strafe: 0, run: false };

/** All that a scene keeps on the graphics card, without the figure of the player. */
function onCard(scene: Scene) {
  const things = new Set<{ addEventListener(type: "dispose", listener: () => void): void }>();
  scene.traverse((one) => {
    if (!(one instanceof Mesh)) return;
    for (let up: typeof one.parent = one; up; up = up.parent) if (up === player.group) return;
    const { geometry, material } = one as Mesh;
    things.add(geometry);
    const { map } = material as Material & { map?: unknown };
    if (map instanceof Texture) things.add(map);
  });
  return things;
}

describe("a house (REQ-065)", () => {
  it("leaves nothing behind after 50 visits", () => {
    const world = new Scene();
    world.add(player.group);
    const alive = new Set<object>();
    let made = 0;
    const own = vi.fn();
    // Every listener on the page, a key or a button goes through this method.
    const listen = vi.spyOn(EventTarget.prototype, "addEventListener");
    player.rig.mesh.geometry.addEventListener("dispose", own);
    for (let visit = 0; visit < 50; visit++) {
      const house = open(someHouse(KINDS[visit % KINDS.length] ?? "home", visit));
      expect(player.group.parent).toBe(house.scene);
      house.update(orbit, 0.5, 0.1);
      const things = onCard(house.scene);
      for (const thing of things) {
        alive.add(thing);
        made++;
        thing.addEventListener("dispose", () => alive.delete(thing));
      }
      const freed = house.dispose();
      expect(freed.geometries).toBeGreaterThan(5);
      expect(freed.textures).toBeGreaterThan(5);
      expect(alive.size).toBe(0);
      expect(house.scene.children).toEqual([]);
      expect(player.group.parent).toBe(world);
    }
    expect(made).toBeGreaterThan(500);
    expect(own).not.toHaveBeenCalled();
    expect(listen).not.toHaveBeenCalled();
    listen.mockRestore();
  }, 240_000);

  it("is the same in each visit and differs from the next house", () => {
    const things = (seed: number) => {
      const house = open(someHouse("home", seed, HOME));
      const list = house.placed.map(({ thing, x, z }) => [thing.name, x, z]);
      house.dispose();
      return list;
    };
    expect(things(1)).toEqual(things(1));
    expect(things(1)).not.toEqual(things(2));
  });

  it("puts the player behind the door, walks with steps that sound, and knows the way out", () => {
    const onStep = vi.fn();
    const house = open(someHouse("church", 3), onStep);
    expect(house.walker()).toMatchObject({ x: START.x, z: START.z, heading: START.heading });
    expect(house.atDoor()).toBe(false);
    for (let i = 0; i < 90; i++) house.step(go, 0);
    expect(house.walker().z).toBeGreaterThan(START.z + 1);
    expect(onStep).toHaveBeenCalled();
    house.place(0, 0.8, Math.PI, 0);
    expect(house.atDoor()).toBe(true);
    house.dispose();
  });

  it("tells what the browser tests read", () => {
    const house = open(someHouse("home", 4, HOME));
    house.update(orbit, 1, 0.1);
    const state = house.state();
    expect(state).toMatchObject({ kind: "home", level: 0, room: 0, player: { x: 0, y: 0 } });
    expect(state.rooms.map(({ kind }) => kind)).toContain("landing");
    expect(state.stairs).toBeDefined();
    expect(state.camera).toHaveLength(3);
    const upstairs = house.plan.rooms.findIndex(({ level }) => level === 1);
    const { x0, x1, z0, z1 } = house.plan.rooms[upstairs] as (typeof house.plan.rooms)[number];
    house.place((x0 + x1) / 2, (z0 + z1) / 2, 0, 1);
    expect(house.level()).toBe(1);
    expect(house.state().room).toBe(upstairs);
    expect(house.roomAt(99, 99)).toBeUndefined();
    house.place(99, 99, 0, 1);
    expect(house.state().room).toBeUndefined();
    house.dispose();
  });

  it("shows the person who is at home and what they say", () => {
    const house = open(someHouse("shop", 1));
    const counter = house.plan.rooms[0] as (typeof house.plan.rooms)[number];
    let said: string | undefined;
    for (let x = counter.x0 + 0.5; x < counter.x1 && !said; x++)
      for (let z = counter.z0 + 0.5; z < counter.z1 && !said; z++) {
        house.place(x, z, 0, 0);
        for (let i = 0; i < 25; i++) house.update(orbit, 1, 0.05);
        said = house.says();
      }
    expect(said).toBeDefined();
    expect(house.state().says).toBe(said);
    house.dispose();
  });

  it("hides the figure and looks from its eyes where the camera has no room", () => {
    const house = open(someHouse("home", 4, HOME));
    house.place(0, 0.35, 0, 0);
    for (let i = 0; i < 5; i++) house.update({ ...orbit, pitch: 0 }, 1, 0.1);
    expect(player.group.visible).toBe(false);
    house.dispose();
    expect(player.group.visible).toBe(true);
  });

  it("draws with its own brightness and leaves that of the world as it was", () => {
    const house = open(someHouse("shed", 1));
    const seen: number[] = [];
    const renderer = {
      toneMappingExposure: 1.1,
      info: { reset: vi.fn() },
      render: () => seen.push(renderer.toneMappingExposure),
    };
    house.draw(renderer as never, 2);
    house.draw(renderer as never, 2);
    expect(seen).toEqual([EXPOSURE, EXPOSURE]);
    expect(renderer.toneMappingExposure).toBe(1.1);
    expect(house.camera.aspect).toBe(2);
    house.dispose();
  });

  it("REQ-079 has the sun of the world, also when it changes meanwhile", () => {
    const house = open({ ...someHouse("home", 3, HOME), heading: 0 });
    const lamps = house.scene.children.filter((one) => one instanceof DirectionalLight);
    const sun = lamps.find(({ castShadow }) => castShadow) as DirectionalLight;
    const sky = house.scene.children.find((one) => one instanceof HemisphereLight);
    const way = () => sun.position.clone().sub(sun.target.position).multiplyScalar(4);
    const flat = (x: number, z: number) => Math.hypot(x, z);
    expect(way().y).toBeCloseTo(DAY.toSun.y, 6);
    expect(flat(way().x, way().z)).toBeCloseTo(flat(DAY.toSun.x, DAY.toSun.z), 6);
    expect([sun.intensity, sky?.intensity]).toEqual([2.4, 2.95]);
    const renderer = { toneMappingExposure: 1, info: { reset: vi.fn() }, render: vi.fn() };
    const picture = () => {
      house.draw(renderer as never, 2);
    };
    light.set({ toSun: { x: 0, y: 40, z: 80 }, sun: 0.5, sky: 0.25 });
    picture();
    expect(way().y).toBeCloseTo(40, 6);
    expect(flat(way().x, way().z)).toBeCloseTo(80, 6);
    expect([sun.intensity, sky?.intensity]).toEqual([1.2, 0.7375]);
    light.set(DAY);
    house.dispose();
  });

  it("REQ-075 is lit at night, with a dark view and without spots of the sun", () => {
    const seen: number[] = [];
    const renderer = {
      ...{ toneMappingExposure: 1, info: { reset: vi.fn() } },
      render: () => seen.push(lampMapStrength()),
    };
    const look = () => {
      const house = open(someHouse("home", 3, HOME));
      house.draw(renderer as never, 2);
      const { children } = house.scene;
      const sun = children.find((one) => one instanceof DirectionalLight && one.castShadow);
      const sky = children.find((one) => one instanceof HemisphereLight);
      // The view and the lawn below the windows.
      const colours = children
        .filter(({ name }) => name === "inside view")
        .map((one) => (one as unknown as { material: MeshBasicMaterial }).material.color.toArray());
      house.dispose();
      return { sun: (sun as DirectionalLight).intensity, sky: sky?.intensity, colours };
    };
    const day = look();
    expect(day).toEqual({
      ...{ sun: 2.4, sky: 2.95 },
      colours: [
        [1, 1, 1],
        [1, 1, 1],
      ],
    });
    light.set({ sun: 0.3, sky: 0.32, unlit: 0.25, lamps: 1 });
    const night = look();
    expect([night.sun, night.sky]).toEqual([0, 2.95]);
    expect(night.colours).toHaveLength(2);
    for (const [red = 1, green = 1, blue = 1] of night.colours) {
      expect(Math.max(red, green, blue)).toBeLessThan(0.15);
      expect(blue).toBeGreaterThan(red);
    }
    // The lamps of the street do not shine in here.
    expect(seen).toEqual([0, 0]);
    light.set(DAY);
    expect(look()).toEqual(day);
  });

  it("REQ-080 leaves the brightness of the world as it was when a picture fails", () => {
    const house = open(someHouse("shed", 1));
    const renderer = {
      toneMappingExposure: 1.1,
      info: { reset: vi.fn() },
      render: () => {
        throw new Error("draw failed");
      },
    };
    expect(() => house.draw(renderer as never, 2)).toThrow("draw failed");
    expect(renderer.toneMappingExposure).toBe(1.1);
    house.dispose();
  });

  it("works for a figure that stood nowhere before", () => {
    new Group().add(player.group);
    player.group.removeFromParent();
    const house = open(someHouse("shed", 2));
    house.dispose();
    expect(player.group.parent).toBeNull();
  });
});
