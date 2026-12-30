// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-068: the player's vehicle against traffic cars on the shipped map, stepped as main.ts does. */
import { PerspectiveCamera } from "three";
import { newCarSession, stepCarSession, type CarSession } from "../../../src/car/session";
import type { VehicleSpec } from "../../../src/car/spec";
import { createNpcLayer, type NpcLayerOptions } from "../../../src/npc";
import { carPose, halfLength } from "../../../src/npc/traffic";
import { wreckGrid } from "../../../src/npc/wreckGrid";
import { createBreakables } from "../../../src/street/breakables";
import { collectPosts, createPostField } from "../../../src/street/posts";
import type { loadRealWorld } from "../police/realWorld";
import { ONE, picture } from "./alone";

export const STEP = 1 / 60;
export type RealWorld = ReturnType<typeof loadRealWorld>;

/** A camera high above a place, which sees the streets around it. */
export function overhead(x: number, z: number) {
  const camera = new PerspectiveCamera(80, 1, 0.1, 2000);
  camera.position.set(x, 180, z + 0.01);
  camera.lookAt(x, 0, z);
  camera.updateMatrixWorld();
  return camera;
}

/** Traffic without people around a place, with breakables of its own. */
export function trafficAt(
  world: RealWorld,
  { x, z }: { x: number; z: number },
  options: Partial<NpcLayerOptions> = {},
) {
  const { grid, street, trees } = world;
  const field = createBreakables({ grid, street, trees, groundAt: () => 0 });
  const posts = collectPosts(street, []);
  const standing = createPostField(posts);
  const layer = createNpcLayer(world.graph, {
    heightAt: () => 0,
    insideFootprint: world.collider.insideFootprint,
    wall: wreckGrid(
      () => field.grid,
      (obstacle, contact, car, earlier, size) =>
        field.strike(obstacle, contact, { ...car, ...size }, earlier),
    ),
    knock: ({ point, normal, speed, travel }) => {
      const struck = standing.strike(point, normal, speed, travel);
      const post = struck?.outcome === "broken" && posts[struck.index];
      if (post) field.dropPost(post.x, post.z);
      return struck?.outcome ?? "none";
    },
    carRing: { min: 10, max: 140, despawn: 250, target: 14 },
    pedestrianRing: { min: 20, max: 30, despawn: 60, target: 0 },
    ...options,
  });
  return { field, layer, camera: overhead(x, z) };
}

/** Where the vehicle meets a traffic car: from its rear, front or side, `aside` m off the middle. */
export interface Meeting {
  readonly from: "rear" | "front" | "side";
  readonly aside: number;
}

/** The pose of a vehicle `gap` m before it touches traffic car `index`. */
export function meetingPose(
  graph: RealWorld["graph"],
  car: Parameters<typeof carPose>[1],
  spec: VehicleSpec,
  { from, aside }: Meeting,
  gap = 0.3,
) {
  const pose = carPose(graph, car);
  const turn = { rear: 0, front: Math.PI, side: Math.PI / 2 }[from];
  const heading = pose.heading + turn;
  const reach = (from === "side" ? 0.9 : halfLength(car)) + spec.length / 2 + gap;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return { x: pose.x - sin * reach + cos * aside, z: pose.z - cos * reach - sin * aside, heading };
}

/** Drives with `throttle` for `seconds`; calls `each` after every step. */
export function drive(
  { field, layer, camera }: ReturnType<typeof trafficAt>,
  start: { x: number; z: number; heading: number },
  kmh: number,
  spec: VehicleSpec,
  seconds: number,
  each: (session: CarSession, step: number) => void,
  throttle = 1,
  ground: Pick<Parameters<typeof stepCarSession>[3], "surfaceAt" | "road"> = {},
) {
  let session = newCarSession(start);
  session = { ...session, car: { ...session.car, speed: kmh / 3.6 } };
  for (let step = 0; step < seconds / STEP; step++) {
    const input = { throttle, steer: 0, brake: false, handbrake: false };
    session = stepCarSession(session, input, field.grid, {
      spawn: start,
      damage: false,
      spec,
      ...ground,
      breaks: (obstacle, contact, car, earlier, { mass, width }) =>
        field.strike(obstacle, contact, { ...car, mass, width }, earlier),
    }).session;
    session = { ...session, car: layer.collideCar(session.car, spec, ONE) };
    field.step(STEP, { ...session.car, length: spec.length, width: spec.width });
    picture(
      layer,
      STEP,
      { ...start, car: session.car, vehicle: spec, lying: field.lying() },
      camera,
    );
    each(session, step);
  }
  return session;
}
