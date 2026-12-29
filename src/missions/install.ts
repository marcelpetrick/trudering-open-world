// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Brings the missions into the game (REQ-050): the rules (director.ts), the signs and the marker in
 * the scene, and the line and the result box on the page. The game calls `step` once per fixed
 * step and `frame` once per frame.
 */
import type { BufferGeometry, Object3D } from "three";
import type { Lane } from "../npc/graph";
import { createRng } from "../rng";
import type { MapErrand } from "../ui/minimap";
import { createMissionHud } from "../ui/missionHud";
import { createMissionResult } from "../ui/missionResult";
import { takeAway } from "../takeAway";
import { createDirector, type MissionView, type Person } from "./director";
import { createTargetMarker } from "./marker";
import type { MissionPlayer } from "./mission";
import type { Place, Spot } from "./places";
import { createHighScores, type HighScore } from "./score";
import { createShopSigns, type SignCanvas } from "./shopSigns";
import { createStreets } from "./streets";

/** The traffic has seed 1 and the police have seed 2. */
const SEED = 3;

export interface MissionGameOptions {
  readonly places: readonly Place[];
  readonly lanes: readonly Lane[];
  /** The start position of the player. */
  readonly home: Spot;
  readonly heightAt: (x: number, z: number) => number;
  /** True inside the footprint of a house; the signs stay on its walls. */
  readonly inHouse: (x: number, z: number) => boolean;
  /** The houses as plain triangles in world space; the signs stay below the top of their walls. */
  readonly houses: readonly BufferGeometry[];
  /** The pedestrians now. */
  readonly people: () => readonly Person[];
  /** A getter, because reading window.localStorage itself can throw. */
  readonly storage: () => Pick<Storage, "getItem" | "setItem">;
  readonly scene: Pick<Object3D, "add">;
  /** The HUD box; the line and the result box stand in it. */
  readonly header: HTMLElement;
  /** For the texture of the signs. */
  readonly canvas: SignCanvas;
  readonly anisotropy: number;
  /** True while the touch buttons show: the texts then name them instead of the keys. */
  readonly touch: () => boolean;
}

/** The view with what the pages and the scene show, for the end-to-end tests. */
export interface MissionState extends MissionView {
  /** Where the marker stands in the world. */
  readonly marker: Spot | undefined;
  readonly signs: number;
  readonly scores: readonly HighScore[];
}

export interface MissionGame {
  /** Call it once per fixed step, with the player of that step. */
  step(player: MissionPlayer): void;
  /** Updates the page and the marker; `atDoor`: E opens a house door now (REQ-065). */
  frame(atDoor?: boolean): MissionView;
  /** The errand key or button. */
  press(): void;
  /** The running errand fails; without one nothing happens (REQ-100). */
  fail(): void;
  /** Closes the result box; false when it is not open. */
  closeResult(): boolean;
  /** REQ-080: takes the signs, the marker, the line and the result box away. */
  remove(): void;
  /** What the minimap shows. */
  readonly map: MapErrand | undefined;
  readonly state: MissionState;
}

/** Without places there are no missions, no signs and nothing on the page. */
export function installMissions(options: MissionGameOptions): MissionGame | undefined {
  const { places, home, heightAt, inHouse, houses, canvas, anisotropy } = options;
  if (places.length === 0) return undefined;
  const scores = createHighScores(options.storage);
  const director = createDirector({
    places,
    streets: createStreets(options.lanes),
    home,
    rng: createRng(SEED),
    scores,
    people: options.people,
  });
  const marker = createTargetMarker(heightAt);
  const signs = createShopSigns(places, { heightAt, inHouse, houses, canvas, anisotropy });
  options.scene.add(signs, marker.mesh);
  const hud = createMissionHud(options.header);
  const box = createMissionResult(options.header, director.closeResult);
  return {
    step: director.step,
    press: director.press,
    fail: director.fail,
    frame(atDoor = false) {
      const { view } = director;
      hud.show(view, options.touch(), atDoor);
      box.show(view.result, scores.list);
      marker.show(view.target);
      return view;
    },
    closeResult() {
      if (!director.view.result) return false;
      director.closeResult();
      return true;
    },
    remove() {
      takeAway(signs);
      takeAway(marker.mesh);
      for (const id of ["mission", "mission-news", "mission-result"])
        options.header.querySelector(`#${id}`)?.remove();
    },
    get map() {
      const { goal, route } = director.view;
      return goal && { goal, route };
    },
    get state() {
      const { visible, position } = marker.mesh;
      return {
        ...director.view,
        marker: visible ? { x: position.x, z: position.z } : undefined,
        signs: places.length,
        scores: scores.list,
      };
    },
  };
}
