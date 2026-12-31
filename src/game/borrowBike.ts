// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-101: bicycles stand in the streets, and who walks up to one rides it, without a key. F gets off
 * as from any vehicle, and the bicycle stays there. The own vehicle waits where it is (takeCar.ts).
 * This file loads after the first picture. The places come from src/street/bikes.ts, the rules from
 * borrowRules.ts, and the picture from src/street/bikeMesh.ts. There are more than a thousand bicycles,
 * so each question looks only at those near a place, and only those near a player are solid.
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
import { inTurns, nextTurn, TURN, type Steps } from "../guard/steps";
import type { HouseDoor } from "../inside/doors";
import { CAR_COLOURS } from "../missions/paint";
import type { Place } from "../missions/places";
import type { Player } from "../players/player";
import { markMovers } from "../shadows";
import type { Breakables } from "../street/breakables";
import { createBikeMesh, sphereAt, standingMatrix, type DrawnBike } from "../street/bikeMesh";
import { BIKE, placeBikes, type BikePlace } from "../street/bikes";
import { createCells, type Spot } from "../street/cells";
import { takeAway } from "../takeAway";
import { bikeGrounds, onLand } from "../modes/bikeGrounds";
import { BORROW, boards, goBack } from "./borrowRules";
import type { Game } from "./features";
import type { Moment } from "./frame";
import type { CarPose } from "./mode";
import type { TakeCar } from "./takeCar";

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
  readonly start: Spot;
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
/** The colour of each bicycle, in turn: those of the paint shop, and some more that bicycles have. */
const COLOURS = [
  ...CAR_COLOURS.map(({ hex }) => hex),
  ...[0xd9568c, 0x8fc9b0, 0xe6d5a4, 0x5d3b27, 0x15325f, 0x9cbf3b, 0x7c1f2c],
];
/** Neighbours in a row get colours that are far apart in this list. */
const COLOUR_STEP = 4;

/**
 * Only bicycles so near (m) to a player are solid. The players are asked again after so many metres.
 * A speed check opens up to 250 m away (police/checks) and needs to know what stands there.
 */
const SOLID = { reach: 285, again: 20 } as const;
/** So long (ms) the page works on the bicycles before it lets others go first. */
const WORK = 4;
/** So many bicycles are made in one step. */
const SLICE = 25;
/** A square of the list of all bicycles (m). */
const CELL = 16;

interface Bike extends DrawnBike {
  hex: number;
  readonly name: string;
  readonly home: BikePlace;
  at: CarPose;
  /** Its body at `at`. */
  box: CarBox;
  down: boolean;
  /** Since when it stands or lies there (s of the game). */
  since: number;
  /** Takes it out of the way; undefined while it is not solid. */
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

/** Does the steps in short turns: the player walks about already. */
const inShortTurns = <T>(steps: Steps<T>) =>
  inTurns(steps, nextTurn, () => (performance.now() * TURN) / WORK);

/** Finds the places and makes the bicycles, so that no picture waits for them. */
function* findBikes(
  { world: { area, trees }, street, ramps, grid, groundAt }: Game,
  { surfaceAt }: Pick<NonNullable<Game["world"]["roads"]>, "surfaceAt">,
  { walk }: Pick<NonNullable<Game["lanes"]>, "walk">,
  { start, places, doors }: BorrowHost,
): Steps<Bike[]> {
  const contains = onLand(area.contains);
  const homes = yield* placeBikes({
    ...{ start, places, street, grounds: bikeGrounds(ramps), doors: doors(), walk },
    ...{ contains, surfaceAt, plants: trees },
    isFree: (x, z, heading, length, width) =>
      !isBlocked(
        grid(),
        { x, z, heading, speed: 0, steerAngle: 0 },
        { length, width, crushes: false },
      ),
  });
  const bikes: Bike[] = [];
  for (const [index, home] of homes.entries()) {
    const matrix = standingMatrix(home, groundAt);
    bikes.push({
      ...{
        home,
        matrix,
        ...sphereAt(matrix),
        at: home,
        box: boxAt(home),
        name: `bicycle:${index}`,
      },
      hex: COLOURS[(index * COLOUR_STEP) % COLOURS.length] as number,
      ...{ down: false, since: 0, clear: undefined },
    });
    if (index % SLICE === 0) yield;
  }
  return bikes;
}

/** The result resolves when the bicycles are there; its `shaded` when their last shader is built, too. */
export async function openBikes(
  game: Game,
  host: BorrowHost,
): Promise<{ readonly shaded: Promise<void> } | undefined> {
  const { guard, frame } = game;
  const { roads } = game.world;
  if (!roads || !game.lanes) return undefined;
  const groundAt = (x: number, z: number) => game.groundAt(x, z);
  const bikes = await inShortTurns(findBikes(game, roads, game.lanes, host));
  const build = () =>
    inShortTurns(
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
  /** All that nobody rides, by their places. */
  const list = createCells<Bike>(CELL);
  for (const bike of bikes) list.add(bike, bike.at);
  /** What a rider needs: a model that nobody else sits on. */
  function createSaddle(built: BicycleModel) {
    const { model: whole, ...way } = borrowed(built, () => game.calm());
    // An error of its model ends the bicycles, not the game.
    const model = part.wrap(whole, {});
    markMovers(model.root);
    return {
      ...{ ...way, model, riding: undefined as Bike | undefined },
      /** The walker of the step before; undefined at first and while they ride. */
      last: undefined as Spot | undefined,
      /** Those that take them only after they have been away. */
      waits: new Set<Bike>(),
    };
  }
  type Saddle = ReturnType<typeof createSaddle>;
  const [one] = host.riders as [Rider];
  const first = createSaddle(ride);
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
      saddles.set(rider, createSaddle(built));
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
  const mesh = createBikeMesh(model.root, ride.cat, bikes, (spot, reach) => list.near(spot, reach));
  markMovers(mesh.group);

  function draw(bike: Bike) {
    bike.center.copy(sphereAt(bike.matrix).center);
    mesh.changed(bike);
  }
  /** A bicycle in the street is solid for everybody, and falls when something hits it. */
  function makeSolid(bike: Bike) {
    const own = bike.matrix.clone();
    bike.clear = host.breakables.standBike(
      bike.box,
      bike.name,
      (pose) => {
        if (!bike.down) moved = [...moved.filter((one) => one !== bike), bike];
        Object.assign(bike, { down: true, since: clock });
        bike.matrix.multiplyMatrices(pose, own);
        draw(bike);
      },
      bike.at !== bike.home,
    );
    solid.add(bike);
  }
  function takeOut(bike: Bike) {
    bike.clear?.();
    bike.clear = undefined;
    solid.delete(bike);
  }
  const solid = new Set<Bike>();
  /** Where the players were when somebody last looked which bicycles are near them. */
  let looked: readonly Spot[] = [];
  /**
   * The solid ones are those round the players, those that were left somewhere, and those that lie. So
   * the police, the traffic and everybody else who asks what is in the way never get them all.
   */
  function surround() {
    const places = game.players.map((player) => player.place());
    const isNear = ({ x, z }: Spot, index: number) => {
      const from = looked[index];
      return from && Math.hypot(x - from.x, z - from.z) < SOLID.again;
    };
    if (places.every(isNear)) return;
    looked = places.map(({ x, z }) => ({ x, z }));
    const near = new Set(looked.flatMap((place) => list.near(place, SOLID.reach)));
    for (const bike of solid)
      if (!near.has(bike) && !bike.down && bike.at === bike.home) takeOut(bike);
    for (const bike of near) if (!solid.has(bike)) makeSolid(bike);
  }
  /** It stands here from now on. */
  function stand(bike: Bike, at: CarPose) {
    list.remove(bike, bike.at);
    Object.assign(bike, { at, box: boxAt(at), gone: false, down: false, since: clock });
    list.add(bike, at);
    standingMatrix(at, groundAt, bike.matrix);
    makeSolid(bike);
    draw(bike);
  }

  function getOn(bike: Bike, { player, taking }: Rider, saddle: Saddle) {
    const { x, y, z } = player.play.walker;
    const { model } = saddle;
    takeOut(bike);
    list.remove(bike, bike.at);
    bike.gone = true;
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
    saddle.last = saddle.riding ? undefined : { x: walker.x, z: walker.z };
    if (saddle.riding) return;
    const came = last && Math.hypot(walker.x - last.x, walker.z - last.z) <= BORROW.jump;
    const free =
      came === true &&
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
    // The place of a bicycle is its middle: the body begins up to half its length before that.
    const near = list.near(walker, BORROW.away + BIKE.length).filter(({ down }) => !down);
    const next = boards(walker, near, saddle.waits, free);
    if (next) getOn(next, rider, saddle);
  }

  function step({ steps: count }: Moment) {
    if (count === 0) return;
    clock += count / 60;
    surround();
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
      takeOut(bike);
      moved = moved.filter((one) => one !== bike);
      stand(bike, bike.home);
    }
  }

  await game.compile(model.root);
  surround();
  const leave = game.join(mesh.group);
  const stop = frame.give("step", "bikes", { guard: part, run: step });
  const look = frame.give("picture", "bikes", {
    guard: part,
    run: (_, { camera }) => {
      mesh.look(camera, camera.getWorldPosition(new Vector3()), (x, z) => game.canSee(x, z));
    },
  });
  close = () => {
    stop();
    look();
    leave();
    for (const bike of solid) takeOut(bike);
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
        drawn: { near: drawn("bicycles near"), far: drawn("bicycles far away") },
      };
    },
  });
  // An object, as a promise in a promise would be waited for here.
  return { shaded: mesh.shaded };
}
