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
import { inTurns, type Steps } from "../guard/steps";
import type { HouseDoor } from "../inside/doors";
import { CAR_COLOURS } from "../missions/paint";
import type { Place } from "../missions/places";
import { soloPlayer } from "../players/player";
import { markMovers } from "../shadows";
import type { Breakables } from "../street/breakables";
import { createBikeMesh, sphereAt, standingMatrix, type DrawnBike } from "../street/bikeMesh";
import { BIKE, placeBikes, type BikePlace } from "../street/bikes";
import { takeAway } from "../takeAway";
import { soloView } from "../views/view";
import { BORROW, boards, goBack } from "./borrowRules";
import type { Game } from "./features";
import type { Moment } from "./frame";
import type { CarPose } from "./mode";
import type { TakeCar } from "./takeCar";
import { gapTo } from "./takeRules";

/** What the bicycles need besides the game that every feature gets. */
export interface BorrowHost {
  readonly taking: Pick<TakeCar, "borrow" | "giveBack" | "waits">;
  readonly breakables: Pick<Breakables, "standBike">;
  /** The doors of the houses; nobody leaves a bicycle in front of one. */
  readonly doors: () => readonly HouseDoor[];
  readonly places: readonly Place[];
  readonly start: { readonly x: number; readonly z: number };
  /** Puts the player on foot beside the bicycle that they ride. */
  readonly getOff: () => void;
  /** The player walks, and nothing else goes on: no dialog, no picnic, no pogo stick, no police. */
  readonly strolls: () => boolean;
}

/** The way onto the saddle takes so long (s), with a hop of this height (m). */
const GET_ON = 0.4;
const HOP = 0.25;
/** A bicycle that was knocked over goes back at the earliest after so long (s). */
const LIES = 5;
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
  ready: boolean;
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
  const player = soloPlayer(game);
  const { play } = player;
  const steps = findPlaces(game, host);
  if (!steps) return;
  const homes = await inTurns(steps);
  const ride = await inTurns(
    buildBicycleRide((sound) => {
      game.audio.ride(sound);
    }),
  );
  const part = guard.part("bicycles to borrow", {
    off() {
      if (riding) host.getOff();
      close();
    },
  });
  const saddle = borrowed(ride, () => game.calm());
  // An error of its model ends the bicycles, not the game.
  const model = part.wrap(saddle.model, {});
  markMovers(model.root);
  const groundAt = (x: number, z: number) => game.groundAt(x, z);

  /** The walker of the step before. */
  let last = { x: play.walker.x, z: play.walker.z };
  let clock = 0;
  let riding: Bike | undefined;
  /** Takes all of it out of the game, once it is there. */
  let close: () => void = () => undefined;
  /** Those away from their places, the oldest first. */
  let moved: readonly Bike[] = [];

  const bikes = homes.map((home, index): Bike => {
    const matrix = standingMatrix(home, groundAt);
    return {
      ...{ home, matrix, ...sphereAt(matrix), at: home, name: `bicycle:${index}` },
      hex: COLOURS[(index * COLOUR_STEP) % COLOURS.length] as number,
      ...{ ready: false, down: false, since: 0, clear: undefined },
    };
  });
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

  function getOn(bike: Bike) {
    const { x, y, z } = play.walker;
    bike.clear?.();
    Object.assign(bike, { gone: true, ready: false, clear: undefined });
    moved = moved.filter((one) => one !== bike);
    draw(bike);
    riding = bike;
    model.repair();
    model.paint(bike.hex);
    model.wear.decals.show("none");
    saddle.begin(x, y, z);
    host.taking.borrow(model, bike.at, (pose) => {
      riding = undefined;
      // The paint shop may have given it another colour.
      const [paint] = model.wear.looks as [Wear["looks"][number]];
      bike.hex = paint.material.color.getHex();
      stand(bike, pose ?? bike.home);
      if (pose) moved = [...moved, bike];
    });
    game.audio.ride("bump");
  }

  function step({ steps: count }: Moment) {
    if (count === 0) return;
    clock += count / 60;
    const { walker } = play;
    const jumped = Math.hypot(walker.x - last.x, walker.z - last.z) > BORROW.jump;
    last = { x: walker.x, z: walker.z };
    if (!riding) {
      const free =
        !jumped &&
        player.place().state !== "inside" &&
        host.strolls() &&
        !host.taking.waits &&
        play.session.wreck === undefined &&
        Math.abs(play.car.speed) < STANDS &&
        !play.car.flight &&
        // Nobody rides off while the edge of the map throws them or their vehicle back (REQ-102).
        !play.toss?.figure &&
        !play.toss?.vehicle;
      const standing = bikes.filter(({ down }) => !down);
      const gaps = standing.map(({ at }) => gapTo(walker, boxAt(at)));
      const next = boards(standing, gaps, free);
      if (next) getOn(next);
    }
    const back = goBack(
      moved.filter(({ down, since }) => !down || clock - since > LIES),
      player.place(),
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
    run: () => {
      mesh.look(soloView(game).camera.getWorldPosition(new Vector3()), (x, z) => game.canSee(x, z));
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
        riding: riding && bikes.indexOf(riding),
        moved: moved.map((bike) => bikes.indexOf(bike)),
        drawn: { near: drawn("bicycle paint"), far: drawn("bicycles far away") },
      };
    },
  });
}
