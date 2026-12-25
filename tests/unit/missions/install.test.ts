// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the missions in the scene and on the page, through a whole errand.
import { type BufferGeometry, Group, type Mesh, type MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import { installMissions } from "../../../src/missions/install";
import type { MissionPlayer } from "../../../src/missions/mission";
import type { Place } from "../../../src/missions/places";
import { fakeCanvas, fakeContext } from "../street/fakeCanvas";
import { TestElement, button, textOf } from "../ui/testDom";
import { longStreetLanes, memory, place } from "./fixtures";

const BAKERY = place("bakery", 300, 0);
const WORKSHOP = place("car_repair", 50, 0);
const walking = (x: number, change: Partial<MissionPlayer> = {}): MissionPlayer => ({
  mode: "walk",
  pogo: false,
  x,
  z: 0,
  speed: 0,
  ...change,
});

function setup(places: Place[] = [BAKERY, WORKSHOP]) {
  const scene = new Group();
  const header = new TestElement("header");
  const storage = memory();
  const game = installMissions({
    places,
    lanes: longStreetLanes(),
    home: { x: 0, z: 0 },
    heightAt: () => 13,
    inHouse: (_x, z) => z > 8,
    houses: [],
    people: () => [],
    storage: () => storage,
    scene,
    header: header as unknown as HTMLElement,
    canvas: fakeCanvas({ ...fakeContext(), measureText: () => ({ width: 100 }) }),
    anisotropy: 1,
    touch: () => false,
  });
  return { game, scene, header, storage };
}

describe("installMissions (REQ-050)", () => {
  it("adds nothing to a world without places", () => {
    const { game, scene, header } = setup([]);
    expect(game).toBeUndefined();
    expect([scene.children, header.children]).toEqual([[], []]);
  });

  it("puts the signs and the hidden marker into the scene before the first frame", () => {
    const { game, scene } = setup();
    expect(scene.children.map(({ name, visible }) => [name, visible])).toEqual([
      ["Shop signs", true],
      ["Errand target", false],
    ]);
    expect(game?.state).toMatchObject({ phase: "idle", signs: 2, marker: undefined, scores: [] });
  });

  it("leads through an errand: HUD, map, marker, result box and high score", () => {
    const { game, scene, header, storage } = setup();
    if (!game) throw new Error("no missions");
    const marker = scene.children[1] as Mesh;
    game.step(walking(0));
    expect(game.frame().phase).toBe("offered");
    expect(textOf(header.children[0] as TestElement)).toContain("Press E to accept");
    // The errand waits at the start place, also on the map; the marker shows only on the way.
    expect(game.map).toEqual({ goal: { x: 0, z: 0 }, route: undefined });
    expect(marker.visible).toBe(false);

    game.press();
    game.step(walking(0));
    game.frame();
    expect(marker.visible).toBe(true);
    expect(marker.position.toArray()).toEqual([300, 13, 0]);
    expect(game.state.marker).toEqual({ x: 300, z: 0 });
    expect(game.map?.goal).toMatchObject({ x: 300, z: 0 });
    expect(game.closeResult()).toBe(false);

    for (let x = 1; x <= 300; x++) game.step(walking(x));
    for (let x = 299; x >= 6; x--) game.step(walking(x));
    game.frame();
    const box = header.children[2] as TestElement;
    expect(box.hidden).toBe(false);
    expect(textOf(box)).toContain("1000 · 0:09 · Bread, bakery 300");
    expect(marker.visible).toBe(false);
    expect(game.state).toMatchObject({ phase: "finished", scores: [{ points: 1000 }] });
    expect(storage.values.size).toBe(1);

    expect(game.closeResult()).toBe(true);
    game.frame();
    expect(box.hidden).toBe(true);
  });

  it("closes the result with the button in the box", () => {
    const { game, header } = setup();
    if (!game) throw new Error("no missions");
    game.step(walking(0));
    game.press();
    game.step(walking(300));
    game.step(walking(0));
    game.frame();
    button(header, "Close").listeners.get("click")?.();
    expect(game.state.phase).toBe("idle");
  });

  it("REQ-080 leaves nothing behind when it is taken away, and can come again", () => {
    const { game, scene, header } = setup();
    game?.step(walking(0));
    game?.frame();
    expect([scene.children.length, header.children.length]).toEqual([2, 3]);
    const freed: string[] = [];
    for (const { name, geometry, material } of scene.children as unknown as Pick<
      Mesh<BufferGeometry, MeshBasicMaterial>,
      "name" | "geometry" | "material"
    >[]) {
      geometry.addEventListener("dispose", () => freed.push(`${name} geometry`));
      material.addEventListener("dispose", () => freed.push(`${name} material`));
      material.map?.addEventListener("dispose", () => freed.push(`${name} map`));
    }
    game?.remove();
    expect(freed.sort()).toEqual([
      ...["Errand target geometry", "Errand target material"],
      ...["Shop signs geometry", "Shop signs map", "Shop signs material"],
    ]);
    expect([scene.children, header.children]).toEqual([[], []]);
    game?.remove();
    expect([scene.children, header.children]).toEqual([[], []]);
  });

  it("has no goal on the map when no errand waits", () => {
    const { game } = setup([WORKSHOP]);
    expect(game?.map).toBeUndefined();
    game?.step(walking(50, { mode: "car" }));
    expect(game?.state.workshop).toBe(WORKSHOP);
  });
});
