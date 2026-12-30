// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-075: everything that shines in one picture of the night. `light` collects the lamps of the
 * streets, the traffic, the police and the player, draws the map of their light and hands both to the
 * shaders; `rest` takes the light away again, so that nothing else is drawn with it (a room has
 * places of its own).
 */
import {
  InstancedMesh,
  Matrix4,
  Vector3,
  type Box3,
  type BufferGeometry,
  type Camera,
  type MeshStandardMaterial,
  type Object3D,
  type WebGLRenderer,
} from "three";
import type { DamageState } from "../car/damage";
import type { CarDamage } from "../cars/crashDamage";
import { lampLight } from "../look/lampLight";
import type { PolicePose } from "../police/drive";
import { LENS_HEIGHT } from "../street/furniture";
import { createGlow } from "./glow";
import { createLampMap, fieldFor } from "./lampMap";
import type { Tint } from "./patches";
import { BLUE_LIGHT, frontBroken, playerLamps, STREET_LAMPS, type LampsId } from "./vehicles";

interface Place {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The vehicle of a player as the lamps need it. */
export interface PlayerVehicle {
  readonly root: Object3D;
  readonly id: LampsId;
  readonly damage: DamageState;
  readonly driven: boolean;
  readonly braking: boolean;
}

export interface LampSources {
  /** The street lamps that shine, by the place of their glass. */
  readonly street: { eachLamp(visit: (x: number, y: number, z: number) => void): void } | undefined;
  readonly heightAt: (x: number, z: number) => number;
  /** The cars on the lanes, also those that the camera does not see. */
  readonly traffic: () =>
    | {
        carBoxes(): readonly {
          readonly x: number;
          readonly z: number;
          readonly heading: number;
          readonly halfLength: number;
        }[];
        /** In the same order. */
        readonly cars: readonly { readonly id: number; readonly flash?: number }[];
        readonly aftermath: {
          readonly drivers: readonly { readonly id: number }[];
          damageOf(id: number): CarDamage | undefined;
        };
      }
    | undefined;
  readonly police: () => readonly PolicePose[];
  /** The meshes that draw the cars (src/cars/carFleet.ts) and the blue lights, as they are now. */
  readonly drawn: () => readonly Object3D[];
  /** The player whose view this camera shows: their light is worked out in the shaders. */
  readonly player: (camera: Camera) => PlayerVehicle | undefined;
  /** REQ-104: the other players. They light the street as a car of the traffic does. */
  readonly others: (camera: Camera) => readonly PlayerVehicle[];
  /** The vehicles that the player has left in the street (REQ-098). */
  readonly left: () => readonly Object3D[];
}

/** Colours of the light. */
const STREET: Tint = [1, 0.78, 0.5];
const HEAD: Tint = [1, 0.92, 0.78];
const TAIL: Tint = [1, 0.035, 0.02];
const BLUE: Tint = [0.05, 0.16, 1];
const times = ([r, g, b]: Tint, by: number): Tint => [r * by, g * by, b * by];

/** The strength of the light on the ground, on the scale of three.js. */
const LIGHT = { street: 4.6, traffic: 22, player: 26, tail: 1.6, blue: 7 } as const;
/** ... and in the air, on the scale of the screen. */
const AIR = { halo: 0.62, cone: 0.34, head: 0.7, beam: 0.34, tail: 0.6 } as const;
/** What each street lamp has, worked out once: there are thousands of them. */
const POOL_LIGHT = times(STREET, LIGHT.street);
const HALO_LIGHT = times(STREET, AIR.halo);
const CONE_LIGHT = times(STREET, AIR.cone);
const FLASH_LIGHT = times(BLUE, LIGHT.blue);
/** The driver flashes, or brakes. */
const FLASH = 2.4;
const BRAKE = 2.2;
/** Radius (m) of the pool below a street lamp, and of the red shine behind a car. */
const POOL = 15;
const SHINE = 2.6;
/** ... and of the light of a blue lamp, whose middle lies so far (m) to the side of that lamp. */
const FLASH_POOL = 11;
const FLASH_ASIDE = 2.5;
/** The cone below a street lamp: how far down and how wide (m). */
const HANG = 5.9;
const WIDE = 3.1;
/** The cones ahead of a car: length and width (m), and how far they fall. */
const CONE = { length: 8, width: 1.1, fall: 0.35 } as const;
/** Halos and cones are drawn within these distances (m). */
const SEEN = { halo: 260, cone: 110, car: 200 } as const;
const POLICE_HALF = 2.05;

export function createLamps(
  renderer: Pick<WebGLRenderer, "extensions">,
  sources: () => LampSources | undefined,
) {
  const map = createLampMap(renderer);
  const glow = createGlow();
  glow.mesh.visible = false;
  const own = playerLamps();
  const way = new Vector3();
  const [middle, slotPlace] = [new Vector3(), new Matrix4()];
  const { numbers, maps } = lampLight;

  function streetLamps({ street }: LampSources, eye: Place) {
    street?.eachLamp((x, y, z) => {
      map.pool(x, y - LENS_HEIGHT, z, POOL, POOL_LIGHT);
      // Without a root: thousands of lamps come by here for each picture.
      const far = (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2;
      if (far > SEEN.halo ** 2) return;
      const lens = { x, y, z };
      glow.halo(lens, 1.5, HALO_LIGHT, { x: 0, y: -1, z: 0 }, true);
      if (far < SEEN.cone ** 2) glow.cone(lens, { x: 0, y: -HANG, z: 0 }, 0.22, WIDE, CONE_LIGHT);
    });
  }

  /** The light ahead of the cars on the lanes. */
  function beams({ traffic, police, heightAt }: LampSources) {
    const now = traffic();
    const ahead = (x: number, y: number, z: number, heading: number, half: number, by: number) => {
      const from = { x: x + half * Math.sin(heading), y, z: z + half * Math.cos(heading) };
      map.beam(from, heading, times(HEAD, LIGHT.traffic * by));
    };
    if (now) {
      const outside = new Set(now.aftermath.drivers.map(({ id }) => id));
      now.carBoxes().forEach(({ x, z, heading, halfLength }, i) => {
        const { id, flash } = now.cars[i] as (typeof now.cars)[number];
        if (outside.has(id)) return;
        const broken = now.aftermath.damageOf(id)?.lamps.slice(0, 2).filter(Boolean).length ?? 0;
        const by = (1 - broken / 2) * (flash ? FLASH : 1);
        if (by > 0) ahead(x, heightAt(x, z), z, heading, halfLength, by);
      });
    }
    for (const { x, y, z, heading, dead } of police())
      if (!dead) ahead(x, y, z, heading, POLICE_HALF, 1);
  }

  /** A lamp in front with its cone, or one behind; `facing` is where it shines. */
  function headlamp(at: Place, facing: Place, by: number, cone: boolean) {
    glow.halo(at, 0.75, times(HEAD, AIR.head * by), facing);
    if (!cone) return;
    const { length, width, fall } = CONE;
    const axis = { x: facing.x * length, y: facing.y * length - fall, z: facing.z * length };
    glow.cone(at, axis, 0.07, width, times(HEAD, AIR.beam * by));
  }
  const tailLamp = (at: Place, facing: Place, by: number) => {
    glow.halo(at, 0.6, times(TAIL, AIR.tail * by), facing);
  };

  /**
   * The lamps of the cars in view: their numbers are in the buffers that draw the cars. A dented car
   * has a mesh of its own, which stands at the place of the car (REQ-082).
   */
  function carsInView(meshes: readonly Object3D[], eye: Place) {
    for (const mesh of meshes) {
      if (!(mesh instanceof InstancedMesh) || !mesh.visible) continue;
      const { instanceLamps, instanceVariant } = (mesh as InstancedMesh).geometry.attributes;
      if (!instanceLamps || !instanceVariant) continue;
      mesh.updateWorldMatrix(true, false);
      const { elements } = slotPlace;
      for (let slot = 0; slot < mesh.count; slot++) {
        const driver = instanceLamps.getW(slot);
        if (driver < 0.5) continue;
        mesh.getMatrixAt(slot, slotPlace);
        slotPlace.premultiply(mesh.matrixWorld);
        const [x, y, z] = [elements[12], elements[13], elements[14]];
        const far = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
        if (far > SEEN.car) continue;
        const ahead = { x: elements[8], y: 0, z: elements[10] };
        const behind = { x: -ahead.x, y: 0, z: -ahead.z };
        const variant = instanceVariant.getX(slot);
        const { front, rear } = STREET_LAMPS[variant] as (typeof STREET_LAMPS)[number];
        const braking = instanceLamps.getX(slot) > 0.5 ? BRAKE : 1;
        const spot = (aside: number, high: number, along: number) => ({
          x: x + aside * ahead.z + along * ahead.x,
          y: y + high,
          z: z - aside * ahead.x + along * ahead.z,
        });
        for (const side of [1, -1]) {
          const lamp = spot(side * front[0], front[1], front[2]);
          headlamp(lamp, ahead, driver > 1.5 ? FLASH : 1, far < SEEN.cone);
          tailLamp(spot(side * rear[0], rear[1], rear[2]), behind, braking);
        }
        const shine = spot(0, 0, rear[2] - 1.03);
        map.pool(shine.x, y, shine.z, SHINE, times(TAIL, LIGHT.tail * braking));
      }
    }
  }

  /**
   * The blue lights of the police flash in turn. The one that is lit throws its light to its own side
   * of the street.
   */
  function blueLights(meshes: readonly Object3D[]) {
    for (const mesh of meshes) {
      if (!(mesh instanceof InstancedMesh) || mesh.name !== BLUE_LIGHT) continue;
      const { geometry, material, count, parent } = mesh as InstancedMesh<
        BufferGeometry,
        MeshStandardMaterial
      >;
      if (material.emissiveIntensity === 0 || !parent?.visible) continue;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      (geometry.boundingBox as Box3).getCenter(way);
      mesh.updateWorldMatrix(true, false);
      for (let slot = 0; slot < count; slot++) {
        mesh.getMatrixAt(slot, slotPlace);
        middle.set(way.x + Math.sign(way.x) * FLASH_ASIDE, 0, way.z).applyMatrix4(slotPlace);
        middle.applyMatrix4(mesh.matrixWorld);
        map.pool(middle.x, middle.y, middle.z, FLASH_POOL, FLASH_LIGHT);
      }
    }
  }

  /** The lamps of a player's vehicle with their halos, and its red shine; undefined while it is dark. */
  function vehicle({ root, id, damage, driven, braking }: PlayerVehicle) {
    const lamps = own.show(root, id, { driven, braking, broken: frontBroken(damage) });
    if (!lamps) return undefined;
    const { ahead, fronts, rears, blue } = lamps;
    blueLights(blue);
    const behind = { x: -ahead.x, y: -ahead.y, z: -ahead.z };
    for (const lamp of fronts) headlamp(lamp, ahead, 1, true);
    const by = braking ? BRAKE : 1;
    for (const lamp of rears) tailLamp(lamp, behind, by);
    const [left, right = left] = rears as [Vector3, Vector3?];
    const [x, z] = [(left.x + right.x) / 2 + behind.x, (left.z + right.z) / 2 + behind.z];
    map.pool(x, root.position.y, z, SHINE, times(TAIL, LIGHT.tail * by));
    return lamps;
  }

  function players(sources: LampSources, camera: Camera) {
    const now = sources.player(camera);
    numbers[7] = 0;
    for (const root of sources.left()) own.darken(root);
    const lamps = now && vehicle(now);
    if (lamps) {
      const { at, ahead, power, wide, fronts } = lamps;
      if (fronts.length > 0) numbers.set([at.x, at.y, at.z, LIGHT.player * power], 4);
      numbers.set([ahead.x, ahead.y, ahead.z, wide], 8);
    }
    for (const other of sources.others(camera)) {
      const shown = vehicle(other);
      if (!shown?.fronts.length) continue;
      const { at, ahead, power } = shown;
      const from = { x: at.x, y: other.root.position.y, z: at.z };
      map.beam(from, Math.atan2(ahead.x, ahead.z), times(HEAD, LIGHT.traffic * power));
    }
  }

  function rest() {
    numbers[0] = 0;
    maps[0] = null;
    own.rest();
  }

  return {
    /** Cones and halos: part of the scene. */
    glow: glow.mesh,
    /** Call it right before the picture of the streets, and `rest` right after it. */
    light(gl: WebGLRenderer, camera: Camera) {
      const now = sources();
      if (!now) return;
      const eye = camera.position;
      const field = fieldFor(eye, camera.getWorldDirection(way), now.heightAt(eye.x, eye.z));
      map.begin(field);
      glow.begin();
      streetLamps(now, eye);
      beams(now);
      const drawn = now.drawn();
      carsInView(drawn, eye);
      blueLights(drawn);
      players(now, camera);
      glow.end();
      map.draw(gl);
      numbers.set([map.scale, field.x, field.z, 1 / field.edge], 0);
      maps[0] = map.texture;
    },
    rest,
    /** REQ-080: after an error the night goes on without its lamps. */
    off: () => {
      rest();
      glow.mesh.visible = false;
    },
    /** Draws an empty map once, so that its shader is built before the night shows. */
    prepare(gl: WebGLRenderer) {
      map.begin(map.field);
      map.draw(gl);
    },
  };
}
export type NightLamps = ReturnType<typeof createLamps>;
