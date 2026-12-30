// SPDX-License-Identifier: GPL-3.0-or-later
// A flat round map with 1000 m to its edge as a whole game for the part at that edge. What it asks of
// the game is recorded, and a picture runs its steps in the order of the frame.
import { Group, PerspectiveCamera } from "three";
import { vi } from "vitest";
import { edgeOfMap } from "../../../src/border/feature";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { newCarSession } from "../../../src/car/session";
import { redHatchback, type VehicleSpec } from "../../../src/car/spec";
import type { Particle } from "../../../src/fx/particles";
import type { BodySources } from "../../../src/game/bodies";
import type { PlayerMoment, Work } from "../../../src/game/frame";
import type { Play } from "../../../src/game/play";
import { playerPlace } from "../../../src/game/playerPlace";
import { spawnWalker } from "../../../src/game/walker";
import { soloPlayer, type Player } from "../../../src/players/player";
import type { View } from "../../../src/views/view";
import type { NoteText } from "../../../src/ui/notes";
import { asVehicle, fakeVehicle, flatGame, GROUND, heightAt } from "../game/flatGame";
import { fakeView, gameOfOne, lawOf } from "../game/players";
import { flatPerson } from "../players/people";

export const DRIVING: Play["mode"] = { ground: "car", flying: false };
/** On the line in the north. A car there looks out of the map. */
export const LINE_Z = 995;

export interface Setup {
  readonly spec?: VehicleSpec;
  readonly start?: Partial<Play>;
  readonly bodies?: Partial<BodySources>;
  readonly scenes?: boolean;
  /** Without the roads and without the people. */
  readonly bare?: boolean;
}

export async function edgeGame({ spec, start, bodies, scenes = false, bare }: Setup = {}) {
  const vehicle = { ...fakeVehicle(spec ?? redHatchback), ride: vi.fn() };
  const flat = flatGame(bodies && { bodies }, { vehicle: asVehicle(vehicle), ...start });
  const { play, parts, camera, walkerWorld } = flat;
  const now = { held: false, called: false, calm: false, inHouse: false, pound: false };
  const slots = new Map<string, Work<"player">>();
  const values: { edge?: { posts?: number; throws?: number; flying?: boolean } } = {};
  const puffs: Particle[] = [];
  const takeAway = vi.fn();
  const calls = {
    ...{ dust: vi.fn(), bump: vi.fn(), burst: vi.fn(), crash: vi.fn(), alarm: vi.fn() },
    ...{ note: vi.fn<(id: string, text: NoteText) => void>(), takeAway },
    join: vi.fn<(group: Group) => () => void>(() => takeAway),
  };
  const player = () =>
    playerPlace({
      ...{ ground: play.mode.ground, walker: play.walker, car: play.car, pogo: play.pogo },
      ...{ seated: play.picnic.phase === "sitting", inside: false, plane: play.flight?.plane },
      ...{ chute: play.chute ?? play.toss?.figure, groundAt: heightAt },
    });
  const late: (() => unknown)[] = [];
  const game = gameOfOne({
    ...{ scenes, play, place: player, camera, guard: parts, groundAt: heightAt },
    ...{ held: () => now.held, called: () => now.called, calm: () => now.calm },
    bodiesNow: flat.bodiesNow,
    police: lawOf({
      get tookVehicle() {
        return now.pound;
      },
    }),
    placeWalker(spot: { x: number; z: number }, heading: number, y = heightAt()) {
      play.walker = { ...spawnWalker(spot.x, spot.z, heading, walkerWorld), y };
      play.previousWalker = play.walker;
    },
    frame: {
      give(list: string, name: string, work: Work<"player">) {
        slots.set(`${list} ${name}`, work);
        return () => void slots.delete(`${list} ${name}`);
      },
    },
    view: {
      add: (more: object) =>
        Object.defineProperties(values, Object.getOwnPropertyDescriptors(more)),
    },
    late: { add: (_name: string, work: () => unknown) => void late.push(work) },
    join: calls.join,
    effects: { puff: (one: Particle) => puffs.push(one), dust: calls.dust, bump: calls.bump },
    audio: { burst: calls.burst, crash: calls.crash },
    notes: { show: calls.note },
    ear: () => ({ x: player().x, y: GROUND + player().height, z: player().z }),
    people: () => (bare ? undefined : { alarm: calls.alarm }),
    collider: { insideFootprint: () => now.inHouse },
    grid: () => createCarCollisionGrid([]),
    world: {
      area: { circles: [[0, 0, 1000]] },
      roads: bare
        ? undefined
        : { surfaceAt: (x: number) => (Math.abs(x) < 4 ? "carriageway" : "other") },
    },
  });
  const one = soloPlayer(game);
  edgeOfMap(game);
  for (const work of late) await work();

  /**
   * One picture with so many steps: the vehicle, the figure, and then the slot of the edge. As in
   * main.ts the figure takes its steps only while the player walks.
   */
  function picture(steps = 1, whom: Player = one) {
    const { play } = whom;
    const { vehicle: flying, figure } = play.toss ?? {};
    for (let i = 0; i < steps; i++) flying?.step();
    if (flying) play.vehicle.root.position.set(play.car.x, GROUND, play.car.z);
    const { ground, flying: up } = play.mode;
    const view = up ? "fly" : ground;
    if (view === "walk") for (let i = 0; i < steps; i++) figure?.step();
    const work = slots.get("step border");
    work?.guard?.run(() => {
      work.run({ steps, view, seconds: steps / 60 } as PlayerMoment, whom);
    }, undefined);
  }
  const run = (steps: number) => {
    for (let i = 0; i < steps; i++) for (const each of game.players) picture(1, each);
  };
  /** REQ-104: one more player joins, with a camera of their own. */
  function join() {
    const { person } = flatPerson(1);
    const camera = new PerspectiveCamera();
    const vehicle = { ...fakeVehicle(redHatchback), ride: vi.fn() };
    Object.assign(person.play, { vehicle: asVehicle(vehicle), chase: undefined });
    (game.views as View[]).push(fakeView(person, { camera }));
    (game.players as Player[]).push(person);
    return { person, play: person.play, camera, vehicle };
  }
  const putCar = (x: number, z: number, heading = 0, speed = 0) => {
    const fresh = newCarSession({ x, z, heading });
    play.session = { ...fresh, car: { ...fresh.car, speed }, damage: play.session.damage };
  };
  const putWalker = (x: number, z: number) => {
    one.placeWalker({ x, z }, 0);
  };
  const edge = () => values.edge;
  return {
    ...{ game, one, play, parts, vehicle, camera, now, slots, puffs, calls, late, edge },
    ...{ picture, run, join, putCar, putWalker },
  };
}
