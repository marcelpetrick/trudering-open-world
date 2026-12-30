// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: bicycles stand in the streets, and who walks up to one rides it, without a key. F gets off
 * as from any vehicle, and the bicycle stays there. The own vehicle waits where it is (takeCar.ts).
 * This file loads after the first picture. The places come from src/street/bikes.ts, the rules from
 * borrowRules.ts, and the picture from src/street/bikeMesh.ts.
 */
import { Vector3, type InstancedMesh } from "three";
import type { BicycleModel } from "../car/bicycle";
import { buildBicycleRide } from "../car/bicycleRide";
import { isBlocked } from "../car/collision";
import type { Wear } from "../car/model";
import type { VehicleModel } from "../car/vehicleModel";
import type { CarBox } from "../cars/collision";
import type { Character } from "../character";
import { messageOf } from "../guard/parts";
import { inTurns, type Steps } from "../guard/steps";
import type { HouseDoor } from "../inside/doors";
import { CAR_COLOURS } from "../missions/paint";
import type { Place } from "../missions/places";
import type { Player } from "../players/player";
import { markMovers } from "../shadows";
import type { Breakables } from "../street/breakables";
import { createBikeMesh, sphereAt, standingMatrix, type DrawnBike } from "../street/bikeMesh";
import { BIKE, placeBikes, type BikePlace } from "../street/bikes";
import { takeAway } from "../takeAway";
import { BORROW, boards, goBack } from "./borrowRules";
import type { Game } from "./features";
import type { Moment } from "./frame";
import type { CarPose } from "./mode";
import type { TakeCar } from "./takeCar";
import { gapTo } from "./takeRules";

/** Who can ride one. */
export interface Rider {
  readonly player: Player;
  readonly taking: Pick<TakeCar, "borrow" | "giveBack" | "waits">;
  /** Puts the player on foot beside the bicycle that they ride. */
  readonly getOff: () => void;
  /** The player walks, and nothing else goes on: no dialog, no picnic, no pogo stick, no police. */
  readonly strolls: () => boolean;
}

/** What the bicycles need besides the game that every feature gets. */
export interface BorrowHost {
  /** Live: a player may join later (REQ-104). */
  readonly riders: Rider[];
  readonly breakables: Pick<Breakables, "standBike">;
  /** The doors of the houses; nobody leaves a bicycle in front of one. */
  readonly doors: () => readonly HouseDoor[];
  readonly places: readonly Place[];
  readonly start: { readonly x: number; readonly z: number };
}

/** The way onto the saddle takes so long (s), with a hop of this height (m). */
const GET_ON = 0.4;
const HOP = 0.25;
/** A bicycle that was knocked over goes back at the earliest after so long (s). */
const LIES = 5;
/** A model that did not load is tried again after so long (s). */
const TRY_AGAIN = 10;
/** The own vehicle stands below this speed (m/s): nobody leaves one that rolls. */
const STANDS = 0.3;
/** The colour of each bicycle, in turn; all colours of the paint shop but the black. */
const COLOURS = CAR_COLOURS.filter(({ id }) => id !== "black").map(({ hex }) => hex);
/** Neighbours in a row get colours that are far apart in this list. */
const COLOUR_STEP = 4;

interface Bike extends DrawnBike {
  hex: number;
  readonly name: string;
  readonly home: BikePlace;
  at: CarPose;
  down: boolean;
  /** Since when it stands or lies there (s of the game). */
  since: number;
  /** Takes it out of the way; undefined while somebody rides it. */
  clear: (() => void) | undefined;
}

const boxAt = ({ x, z, heading }: CarPose): CarBox => ({
  ...{ x, z, heading, height: BIKE.height },
  ...{ halfLength: BIKE.length / 2, halfWidth: BIKE.width / 2 },
});

/** The model that the player rides: that of the bicycle, without the cat, which stays at home. */
export function borrowed(ride: BicycleModel, calm: () => boolean) {
  ride.cat.visible = false;
  const from = new Vector3();
  let seconds = GET_ON;
  const model: VehicleModel = {
    ...ride,
    // Another bicycle than that of the menu, so the player can still choose their own there.
    spec: { ...ride.spec },
    place(car, groundAt, dt) {
      seconds = Math.min(GET_ON, seconds + dt);
      ride.place(car, groundAt, dt);
    },
    mount(figure: Character) {
      ride.mount?.(figure);
      const share = seconds / GET_ON;
      if (share === 1) return;
      const { position } = figure.group;
      position.lerp(from, (1 - share) ** 2);
      position.y += HOP * Math.sin(Math.PI * share);
    },
  };
  return {
    model,
    /** The next ride begins with the way from here onto the saddle. */
    begin(x: number, y: number, z: number) {
      from.set(x, y, z);
      seconds = calm() ? GET_ON : 0;
    },
  };
}

/** The places, looked up in turns, so that no picture waits for them. */
function findPlaces(game: Game, host: BorrowHost): Steps<readonly BikePlace[]> | undefined {
  const { world, lanes } = game;
  if (!world.roads || !lanes) return undefined;
  const { start, places } = host;
  const { surfaceAt } = world.roads;
  const { contains } = world.area;
  return placeBikes({
    ...{ start, places, street: game.street, doors: host.doors(), walk: lanes.walk },
    ...{ contains, surfaceAt, plants: world.trees },
    isFree: (x, z, heading, length, width) =>
      !isBlocked(
        game.grid(),
        { x, z, heading, speed: 0, steerAngle: 0 },
        { length, width, crushes: false },
      ),
  });
}

export async function openBikes(game: Game, host: BorrowHost): Promise<void> {
  const { guard, frame } = game;
  const steps = findPlaces(game, host);
  if (!steps) return;
  const homes = await inTurns(steps);
  const build = () =>
    inTurns(
      buildBicycleRide((sound) => {
        game.audio.ride(sound);
      }),
    );
  const ride = await build();
  const part = guard.part("bicycles to borrow", {
    off() {
      for (const [{ getOff }, saddle] of saddles) if (saddle?.riding) getOff();
      close();
    },
  });
  const groundAt = (x: number, z: number) => game.groundAt(x, z);
  const bikes = homes.map((home, index): Bike => {
    const matrix = standingMatrix(home, groundAt);
    return {
      ...{ home, matrix, ...sphereAt(matrix), at: home, name: `bicycle:${index}` },
      hex: COLOURS[(index * COLOUR_STEP) % COLOURS.length] as number,
      ...{ down: false, since: 0, clear: undefined },
    };
  });
  /** What a rider needs: a model that nobody else sits on. */
  function createSaddle({ player: { play } }: Rider, built: BicycleModel) {
    const { model: whole, ...way } = borrowed(built, () => game.calm());
    // An error of its model ends the bicycles, not the game.
    const model = part.wrap(whole, {});
    markMovers(model.root);
    return {
      ...{ ...way, model, riding: undefined as Bike | undefined },
      /** The walker of the step before. */
      last: { x: play.walker.x, z: play.walker.z },
      cards: bikes.map((bike) => ({ bike, ready: false })),
    };
  }
  type Saddle = ReturnType<typeof createSaddle>;
  const [one] = host.riders as [Rider];
  const first = createSaddle(one, ride);
  /** Undefined while the model of a rider is not ready. */
  const saddles = new Map<Rider, Saddle | undefined>([[one, first]]);
  const { model } = first;
  let clock = 0;
  /** From when on (s of the game) a rider without a model gets one, after a try that failed. */
  const nextTry = new Map<Rider, number>();
  /** REQ-104: somebody has joined. An error keeps only them waiting, and nobody else gets off. */
  async function welcome(rider: Rider) {
    saddles.set(rider, undefined);
    try {
      const built = await build();
      await game.compile(built.root);
      saddles.set(rider, createSaddle(rider, built));
    } catch (error) {
      saddles.delete(rider);
      nextTry.set(rider, clock + TRY_AGAIN);
      game.guard.missing(`A bicycle to borrow does not load: ${messageOf(error)}`);
    }
  }

  /** Takes all of it out of the game, once it is there. */
  let close: () => void = () => undefined;
  /** Those away from their places, the oldest first. */
  let moved: readonly Bike[] = [];

  // How it stands in the street: a pedal low, and the bar a little to the side.
  ride.pose({ crank: 2.4, lean: 0.07, bar: 0.25 });
  const mesh = createBikeMesh(model.root, ride.cat, bikes);
  markMovers(mesh.group);

  function draw(bike: Bike) {
    bike.center.copy(sphereAt(bike.matrix).center);
    mesh.changed(bike);
  }
  /** It stands here from now on, solid for everybody. */
  function stand(bike: Bike, at: CarPose) {
    const box = boxAt(at);
    Object.assign(bike, { at, gone: false, down: false, since: clock });
    standingMatrix(at, groundAt, bike.matrix);
    const own = bike.matrix.clone();
    bike.clear = host.breakables.standBike(
      box,
      bike.name,
      (pose) => {
        if (!bike.down) moved = [...moved.filter((one) => one !== bike), bike];
        Object.assign(bike, { down: true, since: clock });
        bike.matrix.multiplyMatrices(pose, own);
        draw(bike);
      },
      at !== bike.home,
    );
    draw(bike);
  }

  function getOn(bike: Bike, { player, taking }: Rider, saddle: Saddle) {
    const { x, y, z } = player.play.walker;
    const { model } = saddle;
    bike.clear?.();
    Object.assign(bike, { gone: true, clear: undefined });
    moved = moved.filter((one) => one !== bike);
    draw(bike);
    saddle.riding = bike;
    model.repair();
    model.paint(bike.hex);
    model.wear.decals.show("none");
    saddle.begin(x, y, z);
    taking.borrow(model, bike.at, (pose) => {
      saddle.riding = undefined;
      // The paint shop may have given it another colour.
      const [paint] = model.wear.looks as [Wear["looks"][number]];
      bike.hex = paint.material.color.getHex();
      stand(bike, pose ?? bike.home);
      if (pose) moved = [...moved, bike];
    });
    game.audio.ride("bump");
  }

  function lookFor(rider: Rider, saddle: Saddle) {
    const { player, taking, strolls } = rider;
    const { play } = player;
    const { walker } = play;
    const { last } = saddle;
    const jumped = Math.hypot(walker.x - last.x, walker.z - last.z) > BORROW.jump;
    saddle.last = { x: walker.x, z: walker.z };
    if (saddle.riding) return;
    const free =
      !jumped &&
      player.place().state !== "inside" &&
      strolls() &&
      !taking.waits &&
      // Where a new car comes after an explosion, the player waits for it.
      (play.session.wreck === undefined || !game.rules.newCarAfterWreck) &&
      Math.abs(play.car.speed) < STANDS &&
      !play.car.flight &&
      // Nobody rides off while the edge of the map throws them or their vehicle back (REQ-102).
      !play.toss?.figure &&
      !play.toss?.vehicle;
    // Another rider may be away from a bicycle, so each has a list of those that are ready.
    const standing = saddle.cards.filter(({ bike: { down, gone } }) => !down && !gone);
    const gaps = standing.map(({ bike: { at } }) => gapTo(walker, boxAt(at)));
    const next = boards(standing, gaps, free);
    if (!next) return;
    next.ready = false;
    getOn(next.bike, rider, saddle);
  }

  function step({ steps: count }: Moment) {
    if (count === 0) return;
    clock += count / 60;
    for (const rider of host.riders) {
      if (!saddles.has(rider) && clock >= (nextTry.get(rider) ?? 0)) void welcome(rider);
      const saddle = saddles.get(rider);
      if (saddle) lookFor(rider, saddle);
    }
    const back = goBack(
      moved.filter(({ down, since }) => !down || clock - since > LIES),
      game.players.map((player) => player.place()),
      (x, z) => game.canSee(x, z),
    );
    for (const bike of back) {
      const { x, z, heading } = bike.home;
      const place = { x, z, heading, speed: 0, steerAngle: 0 };
      if (isBlocked(game.grid(), place, { ...BIKE, crushes: false })) continue;
      bike.clear?.();
      moved = moved.filter((one) => one !== bike);
      stand(bike, bike.home);
    }
  }

  await game.compile(model.root);
  for (const bike of bikes) stand(bike, bike.home);
  const leave = game.join(mesh.group);
  const stop = frame.give("step", "bikes", { guard: part, run: step });
  const look = frame.give("picture", "bikes", {
    guard: part,
    run: (_, { camera }) => {
      mesh.look(camera.getWorldPosition(new Vector3()), (x, z) => game.canSee(x, z));
    },
  });
  close = () => {
    stop();
    look();
    leave();
    for (const { clear } of bikes) clear?.();
    takeAway(mesh.group);
  };
  game.view.add({
    get bikes() {
      const drawn = (name: string) => (mesh.group.getObjectByName(name) as InstancedMesh).count;
      return {
        places: bikes.map(({ at, home, hex, down }) => {
          return {
            x: at.x,
            z: at.z,
            heading: at.heading,
            kind: home.at,
            hex,
            down,
            home: at === home,
          };
        }),
        riding: first.riding && bikes.indexOf(first.riding),
        moved: moved.map((bike) => bikes.indexOf(bike)),
        drawn: { near: drawn("bicycle paint"), far: drawn("bicycles far away") },
      };
    },
  });
}
