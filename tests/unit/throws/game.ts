// SPDX-License-Identifier: GPL-3.0-or-later
// The yard as a whole game for the balloons: what they ask of it is recorded, and the two slots of the
// frame run by hand.
import { PerspectiveCamera, Scene } from "three";
import { vi } from "vitest";
import type { VehicleSpec } from "../../../src/car/spec";
import type { Particle } from "../../../src/fx/particles";
import type { BodySources } from "../../../src/game/bodies";
import type { Game } from "../../../src/game/features";
import type { Moment, Work } from "../../../src/game/frame";
import { seatOf, type Flight, type Play } from "../../../src/game/play";
import { STEP } from "../../../src/game/walker";
import type { ThrowSound } from "../../../src/audio/throwSound";
import { newPlaneCamera } from "../../../src/plane/camera";
import { newPlane } from "../../../src/plane/flight";
import { createPlayerList, type Player } from "../../../src/players/player";
import type { GaugeReading } from "../../../src/ui/gauges";
import { asVehicle, fakeVehicle, flatGame } from "../game/flatGame";
import { fakePlayer, fakeView, gameOfOne } from "../game/players";
import { yardOf, type Yard } from "./fixtures";

/** An airplane that stands in the air, with its nose towards +z. */
export function flightAt(x: number, y: number, z: number): Flight {
  const plane = newPlane(x, y, z, 0);
  return { plane, pose: { ...plane.last }, view: newPlaneCamera(0) };
}

export const FLYING: Play["mode"] = { ground: "walk", flying: true };
export const DRIVING: Play["mode"] = { ground: "car", flying: false };

export interface Setup {
  readonly yard?: Yard;
  readonly start?: Partial<Play>;
  readonly bodies?: Partial<BodySources>;
  readonly people?: { x: number; z: number }[];
  readonly scenes?: boolean;
  /** Without the people and the traffic. */
  readonly empty?: boolean;
}

export function throwGame({ yard, start, bodies, people = [], scenes, empty }: Setup = {}) {
  const place = yardOf(yard);
  const flat = flatGame(bodies && { bodies }, start);
  const { play, parts } = flat;
  const slots = new Map<string, Work>();
  const values: { throws?: NonNullable<Window["__game"]>["throws"] } = {};
  const puffs: Particle[] = [];
  const splash = vi.fn((x: number, z: number, reach: number) => {
    return people.filter((one) => Math.hypot(one.x - x, one.z - z) <= reach).length;
  });
  const calls = {
    splash,
    burst: vi.fn<(kind: ThrowSound, level: number) => void>(),
    compile: vi.fn(() => Promise.resolve()),
    note: vi.fn(),
    missing: vi.fn(),
    give: vi.fn<Player["actions"]["give"]>(),
    gauge: vi.fn<(id: string, read: () => GaugeReading | undefined) => void>(),
  };
  const now = { held: false, ear: { x: 0, y: 0, z: 0 } };
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const game = gameOfOne({
    scenes: scenes ?? false,
    play,
    place: flat.player,
    seat: () => seatOf(flat.player().state, play.vehicle.spec.id),
    held: () => now.held,
    calm: () => false,
    frame: {
      give(list: string, name: string, work: Work) {
        const slot = `${list} ${name}`;
        if (slots.has(slot)) throw new Error(`${slot} has work already`);
        slots.set(slot, work);
        return () => void slots.delete(slot);
      },
    },
    view: {
      add: (more: object) =>
        Object.defineProperties(values, Object.getOwnPropertyDescriptors(more)),
    },
    guard: Object.assign(Object.create(parts) as typeof parts, { missing: calls.missing }),
    notes: { show: calls.note },
    gauges: { add: calls.gauge },
    actions: { give: calls.give },
    ...{ scene, camera },
    compile: calls.compile,
    effects: { puff: (particle: Particle) => void puffs.push(particle) },
    audio: { burst: calls.burst },
    ear: () => now.ear,
    groundAt: place.groundAt,
    solids: place.air,
    bodiesNow: flat.bodiesNow,
    grid: () => place.breakables.grid,
    people: () => (empty ? undefined : { splash, everybody: () => people }),
    street: place.street,
    posts: place.posts,
    breaks: place.breakables.breaks,
    world: { solids: { houses: place.source.houses, plants: place.source.plants } },
  });

  const [first] = game.players as [Player];
  const [firstView] = game.views as [Game["views"][number]];
  const list = createPlayerList();
  list.join(first);
  const views = [firstView];
  Object.assign(game, { players: list.all, onPlayer: list.onPlayer, views });
  /** One more player, with a vehicle, keys, a bar and a camera of their own. */
  function join(more: Partial<Play>) {
    const { play, player: at } = flatGame({}, more);
    const give = vi.fn<Player["actions"]["give"]>();
    const gauge = vi.fn<Player["gauges"]["add"]>();
    const note = vi.fn();
    const camera = new PerspectiveCamera();
    const player = fakePlayer(list.all.length, {
      ...{ play, place: at, seat: () => seatOf(at().state, play.vehicle.spec.id) },
      ...{ held: () => false, actions: { give }, gauges: { add: gauge }, notes: { show: note } },
    });
    list.join(player);
    views.push(fakeView(player, { camera }));
    return {
      ...{ player, play, camera, note, give },
      fire: () => give.mock.calls.find(([id]) => id === "fire")?.[1].press?.(),
      reading: () => gauge.mock.calls[0]?.[1](),
    };
  }

  const moment = (steps: number): Moment => ({
    ...{ seconds: steps * STEP, steps, rest: 0, ticks: 0, first: false },
  });
  /** One picture with so many steps, as the frame plays it. */
  function picture(steps = 1) {
    for (const list of ["step", "picture"]) {
      const work = slots.get(`${list} throws`);
      const run = () => work?.run(moment(steps));
      if (work?.guard) work.guard.run(run, undefined);
      else run();
    }
  }
  const run = (steps: number) => {
    for (let step = 0; step < steps; step++) picture();
  };
  return {
    ...{ first, join },
    game,
    play,
    place,
    calls,
    puffs,
    slots,
    scene,
    camera,
    now,
    parts,
    picture,
    run,
    values,
  };
}
export type ThrowGame = ReturnType<typeof throwGame>;

/** The vehicle of the player with a spec and what else a test gives it. */
export const vehicleOf = (spec: VehicleSpec, more: object = {}) =>
  asVehicle({ ...fakeVehicle(spec), ...more });
