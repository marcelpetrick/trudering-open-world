// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The guests of the bus as one group (REQ-090): who waits, gets on, rides, gets off and walks away.
 * Everybody is in just one of these places at a time, and joins the crowd at the end. The rules of a
 * visit are in service.ts, the groups in waves.ts and the places in places.ts; here they meet the
 * street. It knows nothing of the picture and the page: open.ts brings it into the game.
 */
import { bus as BUS } from "../car/busSpec";
import { circleOutOfBox, type Box, type Velocity } from "../cars/collision";
import { STEP } from "../game/walker";
import type { Steps } from "../guard/steps";
import type { Pose } from "../npc/graph";
import type { Guest } from "../npc/simulation";
import { apart, lineIsOpen, type Spot } from "../police/footpath";
import {
  dodge,
  isHeld,
  isNear,
  moveTo,
  newFigure,
  raiseTo,
  stepBack,
  sweepOf,
  towards,
  turnTo,
  walkOn,
  wayLeft,
  type Figure,
} from "./guests";
import { findPlaces, pathsAround, PLACES, type PathSpot, type PlaceWorld } from "./places";
import { newService, SERVICE, stepService, type Rider, type ServiceEvent } from "./service";
import { besidePose, doorSpot, outside, split, ZONE, zoneAt, type Door, type Stop } from "./stops";
import { coverOf, findWalk, lineCost, type Price } from "./walk";
import { createWaves, WAIT } from "./waves";

/** Lengths in metres, times in seconds; first guesses for the owner to judge (A-90). */
export const CREW = {
  /** The groups are asked this often. */
  watch: 0.25,
  /** In the bus somebody is this far behind the door, and outside so far beside it. */
  inside: -0.5,
  beside: 1,
  /** The way through a door takes this long. */
  through: 0.8,
  /** Who had to leave the bus looks at it for so long; at a wreck longer. */
  look: 1,
  lookAtFire: 4,
  /** Nobody comes nearer to a burning wreck; the riders stand between these two. */
  fire: 8,
  farthest: 14,
  /** Half the width of the narrowest gap that they go through, and of what never enters a wall. */
  narrow: 0.15,
  core: 0.05,
  /** A way has so much room to everything that drives: more than anybody steps back from it. */
  room: 0.32,
  /** A metre on the carriageway, and in a narrow gap or between people, is as dear as so many. */
  road: 8,
  tight: 4,
  /** The way to a door or a place leads at most so far round, and that to a path so far away. */
  round: 8,
  far: 60,
  /** Who gets no nearer for so long looks for a new way. */
  stuck: 1,
  /** There was no way, or the crowd was too large: they ask again after this time. */
  again: 2,
  /** One of three raises an arm when the bus is this near. */
  greets: 30,
  arm: 2.2,
  /** Faster than this (m/s) the bus only passes a stop. */
  slow: 5,
  /** The tests can read so many of those who went on in the crowd. */
  known: 50,
} as const;
const isMoving = ({ speed, vx = speed, vz = 0 }: Velocity) => Math.hypot(vx, vz) > SERVICE.moving;
const steps = (seconds: number) => Math.round(seconds / STEP);

/** What the group needs of the world, which stays the same. */
export interface CrewWorld extends PlaceWorld {
  readonly stops: readonly Stop[];
  readonly seed: number;
  /** A number that nobody in the streets has. */
  readonly newId: () => number;
  /** Where the player is now. */
  readonly start: Spot;
}

/** The world in one step. */
export interface CrewView {
  /** The bus of the player; undefined while they have another vehicle. */
  readonly bus: (Pose & { readonly speed: number }) | undefined;
  /** The player is at the wheel and nothing else holds them. */
  readonly driven: boolean;
  /** Where the vehicle of the player burns. */
  readonly fire: Spot | undefined;
  readonly player: Spot;
  readonly canSee: (x: number, z: number) => boolean;
  /** What may drive over somebody: the vehicle of the player, the police and thrown cars. */
  readonly threats: readonly (Box & Velocity)[];
  /** The cars on their lanes: nobody runs from them, but nobody stands in one. */
  readonly traffic: readonly Box[];
  /** Makes a guest one of the crowd; false when there is no room (npc/simulation.ts). */
  readonly adopt: (guest: Guest, edge: number, t: number, forward: boolean) => boolean;
}

type Role =
  | { readonly kind: "wait"; readonly stop: number; readonly home: Spot }
  | { readonly kind: "board"; readonly stop: number; readonly home: Spot; door: Door | undefined }
  /** On the way through a door: `done` steps of it, from a place beside the bus to another one. */
  | {
      readonly kind: "on" | "off";
      readonly rider: Rider;
      readonly from: Beside;
      readonly to: Beside;
      done: number;
    }
  /** Looks at the place that they had to leave for so many steps. */
  | { readonly kind: "look"; readonly at: Spot; left: number }
  /** On the way to this place on a path, once it is known. */
  | { readonly kind: "leave"; path: PathSpot | undefined };
type Beside = Pick<ReturnType<typeof split>, "ahead" | "right">;

interface Person {
  readonly figure: Figure;
  role: Role;
  /** They need a way: to a door, to their place or to a path, as their role says. */
  asks: boolean;
  /** So many steps until they ask for a way, or the crowd, again. */
  rest: number;
  /** The least way left until now, and the steps since they got nearer. */
  nearest: number;
  still: number;
}
const newPerson = (figure: Figure, role: Role): Person => ({
  ...{ figure, role, asks: false, rest: 0, nearest: Infinity, still: 0 },
});
/** They stand and wait for a way. */
function ask(person: Person) {
  Object.assign(person, { asks: true, nearest: Infinity, still: 0 });
  person.figure.way = [];
}
/** True when they are on a way and get no nearer; whoever stands in a row for it is not stuck. */
function isStuck(person: Person, held: boolean): boolean {
  const left = wayLeft(person.figure);
  if (left === 0 || held || left < person.nearest - 0.1) {
    Object.assign(person, { nearest: left || Infinity, still: 0 });
    return false;
  }
  person.still += 1;
  return person.still >= steps(CREW.stuck);
}

/** What moves near the guests in one step, and the two rows in which they walk. */
interface Around {
  readonly sweeps: readonly Box[];
  readonly bodies: readonly Box[];
  readonly rows: Readonly<Record<"board" | "leave", readonly Figure[]>>;
}

/** Room for the places of people who leave the bus where no stop is. */
const ROW = { gaps: [1, 1.8, 2.6, 3.4], along: [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6] };
/** The places in rows beside the bus: first on the side of the doors. */
const rowsBeside = (bus: Pose): Spot[] =>
  [1, -1].flatMap((side) =>
    ROW.gaps.flatMap((gap) =>
      ROW.along.map((n) => besidePose(bus, n * 0.8, side * (BUS.width / 2 + gap))),
    ),
  );

/** The places around a fire. */
const ringsAround = ({ x, z }: Spot): Spot[] =>
  [CREW.fire + 0.5, 10, 11.5, CREW.farthest - 0.5].flatMap((radius) =>
    Array.from({ length: 24 }, (_, i) => {
      // Every fifth place, so that they stand on all sides.
      const angle = ((i * 5) % 24) * (Math.PI / 12);
      return { x: x + radius * Math.sin(angle), z: z + radius * Math.cos(angle) };
    }),
  );

/** Too near to a fire, and the nearest place where it is not. */
const isHot = (at: Spot, fire: Spot) => apart(at, fire) < CREW.fire - 1e-6;
const edgeOf = (fire: Spot, at: Spot): Spot => {
  const angle = towards(fire, at);
  return { x: fire.x + CREW.fire * Math.sin(angle), z: fire.z + CREW.fire * Math.cos(angle) };
};

export function createCrew(world: CrewWorld) {
  const { stops } = world;
  const sites = stops.map(({ x, z }) => ({ x, z, waiting: [] as readonly Spot[] }));
  /** The stops from which a way leads to the paths. */
  const outs: boolean[] = [];
  const waves = createWaves({ ...world, stops: sites });
  let ready = false;
  function* findStops() {
    yield* findPlaces(world, stops, world.start, (stop, { waiting, out }) => {
      (sites[stop] as (typeof sites)[number]).waiting = waiting;
      outs[stop] = out !== undefined;
    });
    ready = true;
  }
  const places = findStops();
  /** The search for the way of one guest, and whether it is its turn. */
  let search: Steps<void> | undefined;
  let turn = false;

  let service = newService();
  /** Who sits where; nobody moves to another seat. */
  let seats: (Rider | undefined)[] = Array<undefined>(SERVICE.seats).fill(undefined);
  const people = new Map<number, Person>();
  /** The bus in the step before. */
  let before: Pose | undefined;
  /** What burns in the street now, and everything that drives or lies there. */
  let burning: Spot | undefined;
  let things: readonly Box[] = [];
  /** The stop beside the bus while it is slow, and whether somebody there gets on or off. */
  let here: number | undefined;
  let wanted = false;
  let count = 0;

  const inRole = <K extends Role["kind"]>(...kinds: K[]) =>
    [...people.values()].filter((one) => (kinds as string[]).includes(one.role.kind)) as (Person & {
      role: Extract<Role, { kind: K }>;
    })[];

  /** The guests at a stop, in the order in which they get on; watchStops has put each into the street. */
  const waitingAt = (stop: number) => waves.at(stop).map(({ id }) => people.get(id) as Person);

  /** Puts the groups of the waves into the street, and takes those away that went. */
  function watchStops({ player, canSee }: CrewView) {
    const others = people.size - inRole("wait", "board").length;
    waves.step({ player, now: count * STEP, others, canSee });
    const waiting = new Set<number>();
    sites.forEach(({ waiting: places }, stop) => {
      for (const { id, place, look } of waves.at(stop)) {
        waiting.add(id);
        if (people.has(id)) continue;
        const home = places[place] as Spot;
        const figure = newFigure(id, look, { ...home, heading: facing(stop) });
        people.set(id, newPerson(figure, { kind: "wait", stop, home }));
      }
    });
    for (const { figure } of inRole("wait", "board"))
      if (!waiting.has(figure.id)) people.delete(figure.id);
    // Nobody goes in view (REQ-026).
    for (const { figure, rest } of inRole("leave", "look")) {
      // They found no way, or no room in the crowd at its end.
      const stands = rest > 0;
      if (apart(figure, player) > WAIT.far || (stands && !canSee(figure.x, figure.z)))
        people.delete(figure.id);
    }
  }
  /** They look at the road. */
  const facing = (stop: number) => (stops[stop] as Stop).road + Math.PI / 2;

  /** Everybody leaves the bus where it stood, without a door: it is gone or burns. */
  function setOut(bus: Pose, { bodies, fire }: { bodies: readonly Box[]; fire: Spot | undefined }) {
    const through = inRole("on", "off");
    const out = [...service.aboard];
    for (const { figure, role } of through) {
      if (role.kind === "off") out.push(role.rider);
      people.delete(figure.id);
    }
    for (const person of inRole("board")) goHome(person, person.role);
    service = newService();
    seats = seats.map(() => undefined);
    const at = fire ?? { x: bus.x, z: bus.z };
    const free = placesAround(at, fire ? ringsAround(fire) : rowsBeside(bus), bodies);
    for (const { id, look } of out) {
      const spot = free.next().value ?? at;
      const figure = newFigure(id, look, { ...spot, heading: towards(spot, at) });
      const left = steps(fire ? CREW.lookAtFire : CREW.look);
      people.set(id, newPerson(figure, { kind: "look", at, left }));
    }
  }
  /**
   * The free ones of these places, one after the other: first those beside the road, then those on it,
   * where nothing solid stands between them and the bus. The last ones are behind something.
   */
  function* placesAround(at: Spot, spots: readonly Spot[], bodies: readonly Box[]) {
    const isFree = (spot: Spot) =>
      world.free(spot.x, spot.z, PLACES.stand) &&
      !bodies.some((body) => circleOutOfBox(spot.x, spot.z, CREW.room, body)) &&
      ![...people.values()].some(({ figure }) => apart(figure, spot) < PLACES.apart);
    const walls: Price = (x, z) => (world.free(x, z, CREW.narrow) ? 1 : Infinity);
    const isReached = (spot: Spot) => lineCost(at, spot, walls) < Infinity;
    for (const onRoad of [false, true])
      for (const spot of spots)
        if (isOnRoad(spot) === onRoad && isFree(spot) && isReached(spot)) yield spot;
    for (const spot of spots) if (isFree(spot)) yield spot;
  }
  const isOnRoad = ({ x, z }: Spot) => world.surfaceAt(x, z) === "carriageway";

  function pass(event: Extract<ServiceEvent, { rider: Rider }>, bus: Pose) {
    const { rider, type } = event;
    const besideDoor = (door: Door, gap: number): Beside => {
      const { x, z } = doorSpot(bus, door, gap);
      return split(x - bus.x, z - bus.z, bus.heading);
    };
    if (type === "off") {
      seats = seats.map((one) => (one?.id === rider.id ? undefined : one));
      const from = besideDoor(event.door, CREW.inside);
      // Something may stand just there.
      const { x, z } = doorSpot(bus, event.door, CREW.beside);
      const isFree =
        world.free(x, z, PLACES.walk) &&
        !things.some((thing) => circleOutOfBox(x, z, CREW.room, thing));
      const to = besideDoor(event.door, isFree ? CREW.beside : PLACES.beside);
      const place = besidePose(bus, from.ahead, from.right);
      const figure = newFigure(rider.id, rider.look, {
        ...place,
        heading: bus.heading - Math.PI / 2,
      });
      people.set(rider.id, newPerson(figure, { kind: "off", rider, from, to, done: 0 }));
      return;
    }
    waves.take(rider.id, count * STEP);
    const person = people.get(rider.id) as Person;
    const { figure, role } = person;
    // Only who stands at a door is let in.
    const { door } = role as { readonly door: Door };
    const from = split(figure.x - bus.x, figure.z - bus.z, bus.heading);
    person.role = { kind: "on", rider, from, to: besideDoor(door, CREW.inside), done: 0 };
  }

  /** One step of the visit, and who goes to the door now. */
  function serve(view: CrewView, bus: NonNullable<CrewView["bus"]>): readonly ServiceEvent[] {
    const { stage, aboard } = service;
    const free = SERVICE.seats - aboard.length;
    here = Math.abs(bus.speed) < CREW.slow ? zoneAt(stops, bus) : undefined;
    const stop = stage === "driving" ? here : service.stop;
    const waiting = stop === undefined ? [] : waitingAt(stop);
    const wayOut = stop !== undefined && outs[stop] === true;
    wanted =
      (stage === "driving" || service.cut) &&
      wayOut &&
      (aboard.some(({ from }) => from !== stop) || (waiting.length > 0 && free > 0));
    const arrived = waiting.filter(
      ({ figure, role, asks }) => role.kind === "board" && !asks && figure.way.length === 0,
    );
    const { service: next, events } = stepService(service, {
      ...{ speed: bus.speed, driven: view.driven, stop, wayOut },
      left: stop !== undefined && outside(stops[stop] as Stop, bus) > ZONE.left,
      waiting: waiting.map(({ figure }) => figure),
      arrived: new Set(arrived.filter((one) => isAtDoor(one, bus)).map(({ figure }) => figure.id)),
      usable: [isUsable(view, bus, 0), isUsable(view, bus, 1)],
    });
    service = next;
    for (const event of events) if ("rider" in event) pass(event, bus);
    if (stop === undefined) return events;
    const calls = service.stage === "boarding" ? SERVICE.seats - service.aboard.length : 0;
    waitingAt(stop).forEach((person, i) => {
      const { role } = person;
      if (role.kind === "wait" && i < calls) {
        person.role = { ...role, kind: "board", door: undefined };
        ask(person);
      } else if (role.kind === "board" && i >= calls) goHome(person, role);
    });
    return events;
  }
  function goHome(person: Person, { stop, home }: Extract<Role, { kind: "board" }>) {
    person.role = { kind: "wait", stop, home };
    ask(person);
  }
  const isAtDoor = ({ figure, role }: Person, bus: Pose) =>
    role.kind === "board" &&
    role.door !== undefined &&
    apart(figure, doorSpot(bus, role.door, PLACES.beside)) < 0.6;

  /** Nothing stands in front of the door; asked only when the bus stands. */
  function isUsable({ threats, traffic }: CrewView, bus: NonNullable<CrewView["bus"]>, door: Door) {
    if (!wanted || Math.abs(bus.speed) >= SERVICE.stands) return false;
    const { x, z } = doorSpot(bus, door, PLACES.beside);
    return (
      world.free(x, z, PLACES.walk) &&
      ![...threats, ...traffic].some((body) => circleOutOfBox(x, z, PLACES.walk, body))
    );
  }

  /**
   * The ground as it is now for one of the guests (the one rule for all ways): round the bus, every
   * other vehicle, the fire and all that is solid; over the road, through a gap or between those who
   * wait only when they must.
   */
  function groundFor(person: Person): Price {
    const isClose = ({ x, z }: Spot) => apart(person.figure, { x, z }) < 1.5 * CREW.far;
    const covers = things.filter(isClose).map((thing) => coverOf(thing, CREW.room));
    const standing = inRole("wait")
      .filter((one) => one !== person && isClose(one.figure))
      .map(({ figure: { x, z } }) => ({ x, z }));
    const fire = burning;
    return (x, z) => {
      // A little farther from the fire than anybody goes.
      if (fire && apart(fire, { x, z }) < CREW.fire + 0.3) return Infinity;
      if (covers.some((isIn) => isIn(x, z))) return Infinity;
      const wide = world.free(x, z, PLACES.walk);
      if (!wide && !world.free(x, z, CREW.narrow)) return Infinity;
      const tight = !wide || standing.some((one) => apart(one, { x, z }) < 2 * PLACES.walk);
      return (tight ? CREW.tight : 1) * (isOnRoad({ x, z }) ? CREW.road : 1);
    };
  }

  /** The way for the role of somebody from where they stand; undefined while there is none. */
  function* wayFor(person: Person): Steps<readonly Spot[] | undefined> {
    const { role } = person;
    const { x, z } = person.figure;
    const from = { x, z };
    const ground = groundFor(person);
    const wayTo = function* (goal: Spot) {
      return (yield* findWalk(from, [goal], ground, apart(from, goal) + CREW.round))?.way;
    };
    if (role.kind === "wait") return yield* wayTo(role.home);
    if (role.kind === "board") {
      const [bus, { inUse }] = [before as Pose, service];
      for (const door of [0, 1] as const) {
        const way = inUse[door] ? yield* wayTo(doorSpot(bus, door, PLACES.beside)) : undefined;
        if (!way) continue;
        role.door = door;
        return way;
      }
      return undefined;
    }
    const paths = pathsAround(world.graph.walk, from, CREW.far);
    yield;
    const walk = yield* findWalk(from, paths, ground, CREW.far);
    if (walk) (role as Extract<Role, { kind: "leave" }>).path = paths[walk.goal];
    return walk?.way;
  }
  function* findWay(person: Person): Steps<void> {
    const { role } = person;
    const way = yield* wayFor(person);
    // Meanwhile they may have got something else to do.
    if (person.role !== role) return;
    if (way) {
      person.asks = false;
      person.figure.way = way;
    } else person.rest = steps(CREW.again);
  }

  /** One piece of a search; false when there is nothing to find. Both kinds go on in turns. */
  function searchOn(): boolean {
    const next = search ? undefined : [...people.values()].find((one) => one.asks && one.rest <= 0);
    if (next) search = findWay(next);
    turn = !turn;
    if (search && (turn || ready)) {
      if (search.next().done) search = undefined;
    } else if (!ready) places.next();
    else return false;
    return true;
  }

  function leave(person: Person) {
    person.role = { kind: "leave", path: undefined };
    ask(person);
  }

  /** The way through a door, in the frame of the bus: it may begin to roll. */
  function throughDoor(person: Person, role: Extract<Role, { done: number }>, bus: Pose) {
    const { figure } = person;
    const { from, to } = role;
    role.done += 1;
    const share = Math.min(1, role.done / steps(CREW.through));
    const at = (key: keyof Beside) => from[key] + (to[key] - from[key]) * share;
    moveTo(figure, besidePose(bus, at("ahead"), at("right")));
    turnTo(figure, bus.heading + (role.kind === "on" ? 1 : -1) * (Math.PI / 2));
    raiseTo(figure, 0);
    if (share < 1) return;
    if (role.kind === "off") {
      leave(person);
      return;
    }
    people.delete(figure.id);
    seats[seats.indexOf(undefined)] = role.rider;
  }

  function movePerson(person: Person, view: CrewView, { sweeps, bodies, rows }: Around) {
    const { figure, role } = person;
    const { bus, fire } = view;
    person.rest -= 1;
    if (role.kind === "on" || role.kind === "off") {
      throughDoor(person, role, bus as Pose);
      return;
    }
    const held = isHeld(
      figure,
      role.kind === "board" || role.kind === "leave" ? rows[role.kind] : [],
    );
    if (isStuck(person, held)) ask(person);
    const near = (body: Box) => isNear(figure, body);
    const isOpen = (to: Spot) => isOpenTo(figure, to);
    if (dodge(figure, sweeps.filter(near), bodies.filter(near), isOpen)) return;
    if (fire && isHot(figure, fire)) {
      const back = stepBack(figure, edgeOf(fire, figure));
      moveTo(figure, isOpen(back) ? back : { x: figure.x, z: figure.z });
      return;
    }
    if (!walkOn(figure, (to) => !held && mayGo(figure, to))) act(person, view);
  }

  /**
   * CR-09: nothing pushes them into a fence or so near to it that they could go on behind it. Whoever
   * is in something solid already may get out of it.
   */
  function isOpenTo(from: Spot, to: Spot): boolean {
    const half = world.free(from.x, from.z, CREW.narrow) ? CREW.narrow : CREW.core;
    const isFree = (x: number, z: number) => world.free(x, z, half);
    return !isFree(from.x, from.z) || lineIsOpen(from, to, isFree);
  }
  /** Something solid or a fire may have come since they found the way. */
  const mayGo = (from: Spot, to: Spot) =>
    !(burning && isHot(to, burning)) &&
    (world.free(to.x, to.z, CREW.core) || !world.free(from.x, from.z, CREW.core));

  /** What somebody does who stands. */
  function act(person: Person, { bus, driven, fire, adopt }: CrewView) {
    const { figure, role } = person;
    if (person.asks) return;
    switch (role.kind) {
      case "wait": {
        // Something has pushed them away.
        const mayReturn = !(fire && isHot(role.home, fire));
        if (mayReturn && apart(figure, role.home) > 0.05) ask(person);
        const burns = fire && apart(figure, fire) < CREW.greets;
        turnTo(figure, burns ? towards(figure, fire) : facing(role.stop));
        const comes = bus && driven && service.stage === "driving" && bus.speed > SERVICE.moving;
        const greets = comes && figure.look % 3 === 0 && apart(figure, bus) < CREW.greets;
        raiseTo(figure, greets ? CREW.arm : 0);
        return;
      }
      case "board":
        // The bus has rolled a little.
        if (!isAtDoor(person, bus as Pose)) ask(person);
        turnTo(figure, (bus as Pose).heading + Math.PI / 2);
        raiseTo(figure, 0);
        return;
      case "look":
        turnTo(figure, towards(figure, role.at));
        role.left -= 1;
        if (role.left <= 0) leave(person);
        return;
      case "leave": {
        if (person.rest > 0) return;
        const { path } = role;
        // Something has pushed them away.
        if (!path || apart(figure, path) > PLACES.walk) {
          ask(person);
          return;
        }
        person.rest = steps(CREW.again);
        if (adopt(figure, path.edge, path.t, figure.look % 2 === 0)) {
          people.delete(figure.id);
          adopted.push(figure.id);
          if (adopted.length > CREW.known) adopted.shift();
        }
      }
    }
  }
  const adopted: number[] = [];

  return {
    /** Nobody is outside or in the bus any more: the streets have new people. */
    reset() {
      service = newService();
      seats = seats.map(() => undefined);
      people.clear();
      search = undefined;
      before = undefined;
      waves.reset();
    },
    /** Once in a picture: a piece of the searches, and more of them as long as `more` allows it (REQ-073). */
    think(more: () => boolean = () => false) {
      while (searchOn() && more());
    },
    /** One fixed step of 1/60 s, after that of the vehicle. */
    step(view: CrewView): readonly ServiceEvent[] {
      const { bus, fire } = view;
      burning = fire;
      if (count % steps(CREW.watch) === 0) watchStops(view);
      count += 1;
      const isEmpty = service.aboard.length === 0 && inRole("on", "off").length === 0;
      const bodies = [...view.threats, ...view.traffic];
      things = bodies;
      if (before && (!bus || (fire && !isEmpty))) setOut(before, { bodies, fire: bus && fire });
      before = bus && { x: bus.x, z: bus.z, heading: bus.heading };
      wanted = false;
      here = undefined;
      const events = bus ? serve(view, bus) : [];
      if (people.size > 0) {
        // Who has no way yet stands in nobody's way.
        const rowOf = (kind: "board" | "leave") =>
          inRole(kind).flatMap(({ asks, figure }) => (asks ? [] : [figure]));
        const rows = { board: rowOf("board"), leave: rowOf("leave") };
        // Whoever stands beside a bus at rest is safe.
        const sweeps = view.threats.filter(isMoving).map(sweepOf);
        const around = { sweeps, bodies, rows };
        for (const person of [...people.values()]) movePerson(person, view, around);
      }
      return events;
    },
    /** Everybody who is outside, for the picture and the simulation of the streets. */
    guests: (): readonly Guest[] => [...people.values()].map(({ figure }) => figure),
    /** The middle of the nearest stop that the riders, or without them the player, can go to. */
    nextStop({ x, z }: Spot): Spot | undefined {
      const { aboard } = service;
      const away = service.stop ?? here;
      let best: Stop | undefined;
      stops.forEach((stop, index) => {
        const goal =
          aboard.length > 0
            ? outs[index] && aboard.some(({ from }) => from !== index)
            : waves.at(index).length > 0;
        if (!goal || index === away) return;
        if (!best || apart(stop, { x, z }) < apart(best, { x, z })) best = stop;
      });
      return best;
    },
    get state() {
      const { stage, stop, aboard, doors, inUse } = service;
      return { stage, stop, aboard, doors, inUse, here, wanted };
    },
    get seats(): readonly (Rider | undefined)[] {
      return seats;
    },
    /** The places of all stops are found. */
    get ready(): boolean {
      return ready;
    },
    /** Who waits where, with the place of the bus that serves the stop. */
    get waiting() {
      return stops.flatMap(({ berth }, stop) => {
        const ids = waitingAt(stop).map(({ figure }) => figure.id);
        return ids.length > 0 ? [{ stop, ids, berth }] : [];
      });
    },
    /** The numbers of those who went on as people of the crowd. */
    adopted: adopted as readonly number[],
  };
}
