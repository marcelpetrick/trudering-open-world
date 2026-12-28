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
import { apart, findFootpath, type Spot } from "../police/footpath";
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
  type Figure,
} from "./guests";
import {
  findPlaces,
  PLACES,
  touchesBus,
  wayFrom,
  wayToDoor,
  type PlaceWorld,
  type WayOut,
} from "./places";
import {
  newService,
  SERVICE,
  stepService,
  type Rider,
  type Service,
  type ServiceEvent,
} from "./service";
import { besidePose, doorSpot, outside, split, ZONE, zoneAt, type Door, type Stop } from "./stops";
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
  /** Half the width of a gap that they go through when there is no other way. */
  narrow: 0.15,
  /** The crowd was too large: they ask again after this time. */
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

/** The way back to the paths of a few people, once it is known. */
interface Exit {
  known: boolean;
  way: WayOut | undefined;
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
      readonly exit: Exit;
      done: number;
    }
  /** Looks at the place that they had to leave for so many steps. */
  | { readonly kind: "look"; readonly at: Spot; readonly exit: Exit; left: number }
  /** On the way to the path; `wait` steps until they ask the crowd again. */
  | { readonly kind: "leave"; readonly out: WayOut; wait: number }
  /** No way leads back to the paths: they stay until nobody looks. */
  | { readonly kind: "stay" };
type Beside = Pick<ReturnType<typeof split>, "ahead" | "right">;

interface Person {
  readonly figure: Figure;
  role: Role;
  /** They need a way to these places, one after the other, or to a door. */
  ask: readonly Spot[] | "door" | undefined;
}

/** What moves near the guests in one step, and the two rows in which they walk. */
interface Around {
  readonly sweeps: readonly Box[];
  readonly bodies: readonly Box[];
  readonly board: readonly Figure[];
  readonly leave: readonly Figure[];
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

/** The first free place on the way from one corner to the next: the bus may stand on the corner. */
function clearOf(isFree: (x: number, z: number) => boolean, from: Spot, next = from): Spot {
  const count = Math.ceil(apart(from, next) / 0.25);
  const spots = Array.from({ length: count + 1 }, (_, i) => {
    const share = i / Math.max(1, count);
    return { x: from.x + (next.x - from.x) * share, z: from.z + (next.z - from.z) * share };
  });
  return spots.find(({ x, z }) => isFree(x, z)) ?? from;
}

export function createCrew(world: CrewWorld) {
  const { stops } = world;
  const sites = stops.map(({ x, z }) => ({ x, z, waiting: [] as readonly Spot[] }));
  const outs: (WayOut | undefined)[] = [];
  const waves = createWaves({ ...world, stops: sites });
  let ready = false;
  function* findStops() {
    yield* findPlaces(world, stops, world.start, (stop, { waiting, out }) => {
      (sites[stop] as (typeof sites)[number]).waiting = waiting;
      outs[stop] = out;
    });
    ready = true;
  }
  /** Long searches, one after the other, a piece in each `think`. */
  const searches: Steps<void>[] = [findStops()];

  let service: Service = newService();
  /** Who sits where; nobody moves to another seat. */
  let seats: (Rider | undefined)[] = Array<undefined>(SERVICE.seats).fill(undefined);
  const people = new Map<number, Person>();
  /** The bus in the step before. */
  let before: Pose | undefined;
  /** What burns in the street now. */
  let burning: Spot | undefined;
  /** The stop beside the bus while it is slow, and whether somebody there gets on or off. */
  let here: number | undefined;
  let wanted = false;
  let count = 0;

  const inRole = <K extends Role["kind"]>(...kinds: K[]) =>
    [...people.values()].filter((one) => (kinds as string[]).includes(one.role.kind)) as (Person & {
      role: Extract<Role, { kind: K }>;
    })[];

  /** The guests at a stop, in the order in which they get on. */
  const waitingAt = (stop: number) => waves.at(stop).flatMap(({ id }) => people.get(id) ?? []);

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
        people.set(id, { figure, role: { kind: "wait", stop, home }, ask: undefined });
      }
    });
    for (const { figure } of inRole("wait", "board"))
      if (!waiting.has(figure.id)) people.delete(figure.id);
    // Nobody goes in view (REQ-026).
    for (const { figure, role } of inRole("stay", "leave", "look")) {
      // They found no way, or no room in the crowd at its end.
      const stands = role.kind === "stay" || (role.kind === "leave" && role.wait > 0);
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
    if (out.length === 0) return;
    const spots = fire ? ringsAround(fire) : rowsBeside(bus);
    const taken: Spot[] = [...people.values()].map(({ figure }) => figure);
    const isFree = (spot: Spot) =>
      world.free(spot.x, spot.z, PLACES.stand) &&
      !bodies.some((body) => circleOutOfBox(spot.x, spot.z, PLACES.stand, body)) &&
      !taken.some((other) => apart(other, spot) < PLACES.apart);
    const beside = spots.filter(({ x, z }) => world.surfaceAt(x, z) !== "carriageway");
    const exit: Exit = { known: false, way: undefined };
    const at = fire ?? { x: bus.x, z: bus.z };
    const starts = out.map(({ id, look }, i) => {
      const spot = beside.find(isFree) ?? spots.find(isFree) ?? spots[i] ?? at;
      taken.push(spot);
      const figure = newFigure(id, look, { ...spot, heading: towards(spot, at) });
      const left = steps(fire ? CREW.lookAtFire : CREW.look);
      people.set(id, { figure, role: { kind: "look", at, exit, left }, ask: undefined });
      return spot;
    });
    // They wait for it, so it goes before the places of the stops.
    searches.unshift(findExit(starts, at, exit));
  }
  /** Free, and a little farther from the fire than anybody goes. */
  const isCool = (x: number, z: number, half: number) =>
    !(burning && apart(burning, { x, z }) < CREW.fire + 0.3) && world.free(x, z, half);
  function* findExit(starts: readonly Spot[], at: Spot, exit: Exit): Steps<void> {
    // Not to a path near the fire, and over the road when every way crosses it.
    const cool = { ...world, free: isCool };
    const anywhere = { ...cool, surfaceAt: () => "other" as const };
    exit.way = (yield* wayFrom(cool, at, starts)) ?? (yield* wayFrom(anywhere, at, starts));
    exit.known = true;
  }

  function pass(event: Extract<ServiceEvent, { rider: Rider }>, bus: Pose, stop: number) {
    const { rider, type } = event;
    const besideDoor = (door: Door, gap: number): Beside => {
      const { x, z } = doorSpot(bus, door, gap);
      return split(x - bus.x, z - bus.z, bus.heading);
    };
    const exit = { known: true, way: outs[stop] };
    if (type === "off") {
      seats = seats.map((one) => (one?.id === rider.id ? undefined : one));
      const from = besideDoor(event.door, CREW.inside);
      // Something may stand just there.
      const { x, z } = doorSpot(bus, event.door, CREW.beside);
      const isFree = world.free(x, z, PLACES.walk);
      const to = besideDoor(event.door, isFree ? CREW.beside : PLACES.beside);
      const place = besidePose(bus, from.ahead, from.right);
      const figure = newFigure(rider.id, rider.look, {
        ...place,
        heading: bus.heading - Math.PI / 2,
      });
      const role: Role = { kind: "off", rider, from, to, exit, done: 0 };
      people.set(rider.id, { figure, role, ask: undefined });
      return;
    }
    waves.take(rider.id, count * STEP);
    const person = people.get(rider.id) as Person;
    const { figure, role } = person;
    const door = role.kind === "board" ? (role.door ?? 0) : 0;
    const from = split(figure.x - bus.x, figure.z - bus.z, bus.heading);
    person.role = { kind: "on", rider, from, to: besideDoor(door, CREW.inside), exit, done: 0 };
  }

  /** One step of the visit, and who goes to the door now. */
  function serve(view: CrewView, bus: NonNullable<CrewView["bus"]>): readonly ServiceEvent[] {
    const { stage, aboard } = service;
    const free = SERVICE.seats - aboard.length;
    here = Math.abs(bus.speed) < CREW.slow ? zoneAt(stops, bus) : undefined;
    const stop = stage === "driving" ? here : service.stop;
    const waiting = stop === undefined ? [] : waitingAt(stop);
    const wayOut = stop !== undefined && outs[stop] !== undefined;
    wanted =
      stage === "driving" &&
      wayOut &&
      (aboard.some(({ from }) => from !== stop) || (waiting.length > 0 && free > 0));
    const arrived = waiting.filter(
      ({ figure, role, ask }) => role.kind === "board" && !ask && figure.way.length === 0,
    );
    const { service: next, events } = stepService(service, {
      ...{ speed: bus.speed, driven: view.driven, stop, wayOut },
      left: stop !== undefined && outside(stops[stop] as Stop, bus) > ZONE.left,
      waiting: waiting.map(({ figure }) => figure),
      arrived: new Set(arrived.filter((one) => isAtDoor(one, bus)).map(({ figure }) => figure.id)),
      usable: [isUsable(view, bus, 0), isUsable(view, bus, 1)],
    });
    service = next;
    for (const event of events) if ("rider" in event) pass(event, bus, stop as number);
    if (stop === undefined) return events;
    const calls = service.stage === "boarding" ? SERVICE.seats - service.aboard.length : 0;
    waitingAt(stop).forEach((person, i) => {
      const { role } = person;
      if (role.kind === "wait" && i < calls) {
        person.role = { ...role, kind: "board", door: undefined };
        person.ask = "door";
      } else if (role.kind === "board" && i >= calls) goHome(person, role);
    });
    return events;
  }
  function goHome(person: Person, { stop, home }: Extract<Role, { kind: "board" }>) {
    person.role = { kind: "wait", stop, home };
    person.figure.way = [];
    person.ask = [home];
  }
  const isAtDoor = ({ figure, role }: Person, bus: Pose) =>
    role.kind === "board" &&
    role.door !== undefined &&
    apart(figure, doorSpot(bus, role.door, PLACES.beside)) < 0.6;

  /** Nothing stands in front of the door; asked only when the bus stands. */
  function isUsable({ threats, traffic }: CrewView, bus: NonNullable<CrewView["bus"]>, door: Door) {
    if (service.stage !== "driving" || Math.abs(bus.speed) >= SERVICE.stands || !wanted)
      return false;
    const { x, z } = doorSpot(bus, door, PLACES.beside);
    return (
      world.free(x, z, PLACES.walk) &&
      ![...threats, ...traffic].some((body) => circleOutOfBox(x, z, PLACES.walk, body))
    );
  }

  /** Finds the way for one of those who need one. */
  function findWay(person: Person) {
    const { figure, ask, role } = person;
    const bus = before;
    person.ask = undefined;
    const standing = inRole("wait").filter((one) => one !== person);
    const past = (x: number, z: number) =>
      !standing.some((one) => apart(one.figure, { x, z }) < 2 * PLACES.walk);
    if (ask === "door") {
      const [usable, to] = [service.inUse, bus as Pose];
      const found =
        wayToDoor(
          { free: (x, z, half) => past(x, z) && world.free(x, z, half) },
          to,
          figure,
          usable,
        ) ?? wayToDoor(world, to, figure, usable);
      // Straight on past the thing when there is no way round it.
      const door: Door = found?.door ?? (usable[0] ? 0 : 1);
      if (role.kind === "board") role.door = door;
      figure.way = (found?.way ?? [figure, doorSpot(to, door, PLACES.beside)]).slice(1);
      return;
    }
    const [first, ...rest] = ask as readonly [Spot, ...Spot[]];
    const isFreeFor = (half: number) => (x: number, z: number) =>
      !(bus && touchesBus(bus, x, z, PLACES.walk)) && isCool(x, z, half);
    const isFree = isFreeFor(PLACES.walk);
    const to = clearOf(isFree, first, rest[0]);
    // Past the others, else through between them, else through a narrow gap, else straight on.
    const way = findFootpath(figure, to, (x, z) => past(x, z) && isFree(x, z)) ??
      findFootpath(figure, to, isFree) ??
      findFootpath(figure, to, isFreeFor(CREW.narrow)) ?? [figure, to];
    figure.way = [...way.slice(1), ...rest];
  }

  function leaveBy(person: Person, { way: out }: Exit) {
    if (!out) {
      person.role = { kind: "stay" };
      return;
    }
    person.role = { kind: "leave", out, wait: 0 };
    person.ask = out.way;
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
      leaveBy(person, role.exit);
      return;
    }
    people.delete(figure.id);
    seats[seats.indexOf(undefined)] = role.rider;
  }

  function movePerson(person: Person, view: CrewView, { sweeps, bodies, board, leave }: Around) {
    const { figure, role } = person;
    const { bus, fire } = view;
    if (role.kind === "on" || role.kind === "off") {
      throughDoor(person, role, bus as Pose);
      return;
    }
    const near = (body: Box) => isNear(figure, body);
    if (dodge(figure, sweeps.filter(near), bodies.filter(near))) return;
    if (fire && isHot(figure, fire)) {
      moveTo(figure, stepBack(figure, edgeOf(fire, figure)));
      return;
    }
    const row = role.kind === "board" ? board : role.kind === "leave" ? leave : [];
    const held = isHeld(figure, row);
    if (!walkOn(figure, () => !held)) act(person, view);
    // They go round the fire along its edge.
    else if (fire && isHot(figure, fire)) Object.assign(figure, edgeOf(fire, figure));
  }

  /** What somebody does who stands. */
  function act(person: Person, { bus, driven, fire, adopt }: CrewView) {
    const { figure, role } = person;
    if (person.ask) return;
    switch (role.kind) {
      case "wait": {
        // Something has pushed them away.
        const mayReturn = !(fire && isHot(role.home, fire));
        if (mayReturn && apart(figure, role.home) > 0.05) figure.way = [role.home];
        const burns = fire && apart(figure, fire) < CREW.greets;
        turnTo(figure, burns ? towards(figure, fire) : facing(role.stop));
        const comes = bus && driven && service.stage === "driving" && bus.speed > SERVICE.moving;
        const greets = comes && figure.look % 3 === 0 && apart(figure, bus) < CREW.greets;
        raiseTo(figure, greets ? CREW.arm : 0);
        return;
      }
      case "board":
        if (bus) turnTo(figure, bus.heading + Math.PI / 2);
        raiseTo(figure, 0);
        return;
      case "look":
        turnTo(figure, towards(figure, role.at));
        role.left -= 1;
        if (role.left <= 0 && role.exit.known) leaveBy(person, role.exit);
        return;
      case "leave": {
        role.wait -= 1;
        if (role.wait > 0) return;
        role.wait = steps(CREW.again);
        const { edge, t } = role.out;
        if (adopt(figure, edge, t, figure.look % 2 === 0)) {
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
      before = undefined;
      waves.reset();
    },
    /**
     * Once in a picture: a piece of the long searches, as long as `more` allows it, and the way of one
     * guest (REQ-073).
     */
    think(more: () => boolean = () => false) {
      const asks = [...people.values()].find(({ ask }) => ask);
      if (asks) findWay(asks);
      do {
        const search = searches[0];
        if (!search) return;
        if (search.next().done) searches.shift();
      } while (more());
    },
    /** One fixed step of 1/60 s, after that of the vehicle. */
    step(view: CrewView): readonly ServiceEvent[] {
      const { bus, fire } = view;
      burning = fire;
      if (count % steps(CREW.watch) === 0) watchStops(view);
      count += 1;
      const isEmpty = service.aboard.length === 0 && inRole("on", "off").length === 0;
      const bodies = [...view.threats, ...view.traffic];
      if (before && (!bus || (fire && !isEmpty))) setOut(before, { bodies, fire: bus && fire });
      before = bus && { x: bus.x, z: bus.z, heading: bus.heading };
      wanted = false;
      here = undefined;
      const events = bus ? serve(view, bus) : [];
      if (people.size > 0) {
        const [board, leave] = [inRole("board"), inRole("leave")].map((row) =>
          row.map(({ figure }) => figure),
        ) as [Figure[], Figure[]];
        // Whoever stands beside a bus at rest is safe.
        const sweeps = view.threats.filter(isMoving).map(sweepOf);
        const around = { sweeps, bodies, board, leave };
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
