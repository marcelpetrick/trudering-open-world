// SPDX-License-Identifier: GPL-3.0-or-later
// A flat, empty world with a player and their vehicle, for the scenes of the game: what they are asked
// to do is recorded, and nothing is drawn or heard.
import { Object3D, PerspectiveCamera } from "three";
import { vi } from "vitest";
import { newCarSession } from "../../../src/car/session";
import { redHatchback, type VehicleSpec } from "../../../src/car/spec";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { createBodies, type BodySources } from "../../../src/game/bodies";
import type { Collider } from "../../../src/game/collision";
import { createPlay, type Play } from "../../../src/game/play";
import { playerPlace } from "../../../src/game/playerPlace";
import { spawnWalker, type WalkerWorld } from "../../../src/game/walker";
import { createFooting } from "../../../src/game/walkerPlace";
import type { Breakables } from "../../../src/street/breakables";
import { createParts } from "../../../src/guard/parts";
import { FREE_ROAM } from "../../../src/modes/rules";
import { IDLE_PICNIC } from "../../../src/picnic/state";
import { NOTHING } from "./nothing";

export const GROUND = 2;
export const heightAt = () => GROUND;

/** A vehicle that is only its spec and records what happens to it. */
export function fakeVehicle(spec: VehicleSpec = redHatchback) {
  const shown = { decal: "none", paint: 0 };
  const root = new Object3D();
  return {
    ...{ spec, root, shown },
    ...{ dent: vi.fn(), burn: vi.fn(), repair: vi.fn(), showDamage: vi.fn(), place: vi.fn() },
    paint: vi.fn((hex: number) => (shown.paint = hex)),
    wear: { decals: { show: vi.fn((id: string) => (shown.decal = id)) } },
  };
}
export const asVehicle = (vehicle: ReturnType<typeof fakeVehicle>) =>
  vehicle as unknown as VehicleModel;

/** Walls and bodies come from `more`; without them everything is free. */
export function flatGame(
  more: {
    readonly blocked?: (x: number, z: number) => boolean;
    readonly bodies?: Partial<BodySources>;
    readonly fencesNear?: Breakables["fencesNear"];
  } = {},
  start: Partial<Play> = {},
) {
  const blocked = more.blocked ?? (() => false);
  const walkerWorld: WalkerWorld = { heightAt, resolve: (_x, _z, x, z) => ({ x, z }) };
  const walker = spawnWalker(20, 0, 0, walkerWorld);
  const play = createPlay({
    session: newCarSession({ x: 0, z: 0, heading: 0 }),
    vehicle: asVehicle(fakeVehicle()),
    ...{ walker, previousWalker: walker, orbit: { yaw: 0, pitch: 0.35, distance: 6 } },
    ...{ pogo: undefined, previousPogo: undefined, chute: undefined, flight: undefined },
    ...{ picnic: IDLE_PICNIC, chase: undefined, mode: { ground: "walk", flying: false } },
    ...start,
  });
  const collider: Collider = {
    insideFootprint: blocked,
    clearance: (_x, _z, range) => range,
    resolve: (_px, _pz, x, z) => ({ x, z }),
    removeTrunk: () => undefined,
  };
  const player = () =>
    playerPlace({
      ...{ ground: play.mode.ground, walker: play.walker, car: play.car, pogo: play.pogo },
      ...{ seated: play.picnic.phase === "sitting", inside: false, chute: play.chute },
      ...{ plane: play.flight?.plane, groundAt: heightAt },
    });
  const bodiesNow = createBodies({
    ...NOTHING,
    vehicle: () => ({ car: play.car, spec: play.vehicle.spec }),
    walker: () => play.walker,
    picnic: () => play.picnic,
    ...more.bodies,
  });
  const contains = () => true;
  const fencesNear = more.fencesNear ?? (() => []);
  const footing = createFooting({ collider, contains, fencesNear, railings: () => [] });
  const parts = createParts(() => undefined);
  return {
    ...{ play, player, bodiesNow, walkerWorld, footing },
    who: { id: 0 },
    parts,
    guard: parts,
    rules: FREE_ROAM,
    world: { heightAt, collider, area: { contains } },
    camera: new PerspectiveCamera(),
    figure: new Object3D(),
    audio: {
      ...{ siren: vi.fn(), setMode: vi.fn(), crash: vi.fn(), shout: vi.fn(), impact: vi.fn() },
      ...{ wheelThump: vi.fn(), vehicle: vi.fn() },
    },
    effects: {
      ...{ dust: vi.fn(), bump: vi.fn(), explode: vi.fn(), clear: vi.fn() },
    },
    placeWalker: vi.fn((spot: { x: number; z: number }, heading: number) => {
      play.walker = play.previousWalker = spawnWalker(spot.x, spot.z, heading, walkerWorld);
    }),
    setMode: vi.fn((mode: Play["mode"]) => {
      play.mode = mode;
    }),
  };
}
export type FlatGame = ReturnType<typeof flatGame>;
