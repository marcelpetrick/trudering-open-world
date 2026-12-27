// SPDX-License-Identifier: GPL-3.0-or-later
import { Group, type Scene } from "three";
import type { Collider, Point } from "../game/collision";
import type { Mode } from "../game/mode";
import { BOUND_HEIGHT, RED, WHITE, boundLift, createCatModel } from "./model";
import { CAT_STEP, spawnCat, stepCat, type CatState, type CatTarget } from "./steering";

export interface CatPlayer extends CatTarget {
  y: number;
  /** True while the player bounces on the pogo stick: the cats bound after it (REQ-047). */
  bounding?: boolean;
}

type CatPositions = [red: Point | undefined, white: Point | undefined];

export function createCats(
  scene: Scene,
  collision: Collider,
  heightAt?: (x: number, z: number) => number,
  maxCatchUpSeconds = 0.5,
) {
  const group = new Group();
  const red = createCatModel(RED);
  const white = createCatModel(WHITE);
  group.add(red.mesh, white.mesh);
  group.visible = false;
  scene.add(group);

  let redState: CatState | undefined;
  let whiteState: CatState | undefined;
  let rest = 0;
  // Distance each cat has run (m): it times the leaps of a bounding cat (REQ-047).
  const travel: [number, number] = [0, 0];
  // Speed of each cat in its last tick (m/s): slow cats leap lower.
  const pace: [number, number] = [0, 0];

  function draw(
    model: typeof red,
    cat: CatState | undefined,
    playerY: number,
    distance: number,
    speed: number,
    bounding: boolean,
  ) {
    model.mesh.visible = cat !== undefined;
    if (cat === undefined) return;
    const lift = boundLift(distance, speed, bounding && !cat.sitting);
    model.mesh.position.set(cat.x, (heightAt?.(cat.x, cat.z) ?? playerY) + lift, cat.z);
    model.mesh.rotation.y = cat.heading;
    model.pose(cat.phase, cat.sitting, lift / BOUND_HEIGHT);
  }

  /** Distance from a to b, 0 while either is missing. */
  const run = (a: CatState | undefined, b: CatState | undefined) =>
    a && b ? Math.hypot(b.x - a.x, b.z - a.z) : 0;

  function update(
    dt: number,
    player: CatPlayer,
    mode: Mode,
    seats?: readonly [CatTarget, CatTarget],
  ) {
    group.visible = mode === "walk";
    if (!group.visible) {
      redState = undefined;
      whiteState = undefined;
      rest = 0;
      return;
    }

    redState ??= spawnCat(player, -1, collision, whiteState);
    whiteState ??= spawnCat(player, 1, collision, redState);
    const elapsed = Math.min(rest + dt, maxCatchUpSeconds);
    // Frame intervals such as 1/144 can add up a fraction below an exact tick.
    const steps = Math.floor((elapsed + 1e-10) / CAT_STEP);
    rest = Math.max(0, elapsed - steps * CAT_STEP);
    for (let i = 0; i < steps; i++) {
      const [redBefore, whiteBefore] = [redState, whiteState];
      if (redState) redState = stepCat(redState, player, -1, collision, whiteState, seats?.[0]);
      if (whiteState) whiteState = stepCat(whiteState, player, 1, collision, redState, seats?.[1]);
      pace[0] = run(redBefore, redState) / CAT_STEP;
      pace[1] = run(whiteBefore, whiteState) / CAT_STEP;
      travel[0] += pace[0] * CAT_STEP;
      travel[1] += pace[1] * CAT_STEP;
    }
    const bounding = player.bounding === true;
    draw(red, redState, player.y, travel[0], pace[0], bounding);
    draw(white, whiteState, player.y, travel[1], pace[1], bounding);
  }

  function state(): CatPositions {
    return [
      redState && { x: redState.x, z: redState.z },
      whiteState && { x: whiteState.x, z: whiteState.z },
    ];
  }

  function picnicState() {
    const snapshot = (model: typeof red, cat: CatState | undefined) => {
      const { x, y, z } = model.mesh.position;
      return cat && { x, y, z, sitting: cat.sitting };
    };
    return [snapshot(red, redState), snapshot(white, whiteState)] as const;
  }

  return { update, group, state, picnicState };
}
