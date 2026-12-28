// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * One visit of the bus at a stop (REQ-090): the doors open at a full stop, the riders from elsewhere
 * get off, and then those who wait get on. This file knows the order and the times; where the people
 * and the doors are, the caller knows (crew.ts). Pure.
 *
 * driving -> opening: a full stop in a zone with somebody to serve. This begins a visit. At a stop
 *   without a way back to the paths nobody gets on or off: the doors stay shut (A-90).
 * opening -> out -> pause -> boarding -> closing -> served.
 * opening, out, pause, boarding -> closing: the bus drives off, or nobody is at the wheel.
 * served -> opening: the visit was cut short, and the bus makes a full stop again. The same visit goes
 *   on: whoever has passed a door in it does not pass one again.
 * served -> driving: the bus has left the zone. Until then the doors stay shut.
 */
import type { Door } from "./stops";

/** Times in seconds, speeds in m/s; first guesses for the owner to judge (A-90). */
export const SERVICE = {
  /** Slower than this for `still` seconds is a full stop. */
  stands: 0.05,
  still: 0.5,
  /** The doors open and shut in this time, or in `hurry` when the bus is faster than `moving`. */
  doors: 0.8,
  hurry: 0.3,
  moving: 0.3,
  /** One person at a door in this time. */
  each: 0.8,
  /** From the last one out to the first one in. */
  pause: 0.5,
  /** The doors shut when nobody has reached them for this long. */
  patience: 15,
  seats: 12,
} as const;

const steps = (seconds: number) => Math.round(seconds * 60);
const EACH = steps(SERVICE.each);
/** Below this the doors are shut: a sum of shares is not exactly 0. */
const SHUT = 1e-6;

export type Stage = "driving" | "opening" | "out" | "pause" | "boarding" | "closing" | "served";

export interface Passenger {
  readonly id: number;
  readonly look: number;
}

export interface Rider extends Passenger {
  /** The stop where they got on: they get off at another one. */
  readonly from: number;
}

export interface Service {
  readonly stage: Stage;
  /** The stop of this visit. */
  readonly stop: number | undefined;
  /** The visits so far, this one included. */
  readonly visit: number;
  readonly aboard: readonly Rider[];
  /** How far the doors are open, 0 to 1. */
  readonly doors: number;
  /** Which doors are in use in this visit: a blocked one stays shut. */
  readonly inUse: readonly [boolean, boolean];
  /** Who has passed a door in this visit. */
  readonly passed: readonly number[];
  /** The bus drove off, or nobody was at the wheel, before all were served. */
  readonly cut: boolean;
  /** Steps of the full stop, of the pause, or since the last person at a door. */
  readonly count: number;
}

export type ServiceEvent =
  | { readonly type: "open" | "close" }
  | { readonly type: "off" | "on"; readonly rider: Rider; readonly door: Door };

export interface ServiceView {
  /** The speed of the bus, signed. */
  readonly speed: number;
  /** The player is at the wheel and nothing else holds them. */
  readonly driven: boolean;
  /** The stop in whose zone the bus is (zoneAt). */
  readonly stop: number | undefined;
  /** A way leads from there back to the paths (StopPlaces.out). Else the doors stay shut (A-90). */
  readonly wayOut: boolean;
  /** The front door is more than ZONE.left outside the zone of the stop of this visit. */
  readonly left: boolean;
  /** Who waits at the stop, in the order in which they get on. */
  readonly waiting: readonly Passenger[];
  /** Those of them who have reached their door. */
  readonly arrived: ReadonlySet<number>;
  /** Room to get in and out at the front and at the middle door. */
  readonly usable: readonly [boolean, boolean];
}

/** An empty bus with its doors shut. */
export const newService = (): Service => ({
  stage: "driving",
  stop: undefined,
  visit: 0,
  aboard: [],
  doors: 0,
  inUse: [false, false],
  passed: [],
  cut: false,
  count: 0,
});

/** One fixed step of 1/60 s. */
export function stepService(
  service: Service,
  view: ServiceView,
): { readonly service: Service; readonly events: readonly ServiceEvent[] } {
  const { stage, stop, aboard, inUse, passed, cut } = service;
  const count = service.count + 1;
  const open = ([0, 1] as const).filter((door) => inUse[door]);
  const events: ServiceEvent[] = [];
  const to = (changes: Partial<Service>) => ({
    service: { ...service, count, ...changes },
    events,
  });
  const leaves = !view.driven || Math.abs(view.speed) > SERVICE.moving || view.left;

  /** Lets people on through the front door, or through the middle one when that is blocked. */
  const board = (people: readonly Passenger[]): Partial<Service> => {
    const riders = people.map(({ id, look }): Rider => ({ id, look, from: stop as number }));
    for (const rider of riders) events.push({ type: "on", rider, door: open[0] as Door });
    return {
      aboard: [...aboard, ...riders],
      passed: [...passed, ...riders.map(({ id }) => id)],
      count: 0,
    };
  };
  const close = (changes: Partial<Service> = {}) => {
    events.push({ type: "close" });
    return to({ ...changes, stage: "closing" });
  };
  const free = SERVICE.seats - aboard.length;
  const next = view.waiting.filter(({ id }) => !passed.includes(id));
  const atDoor = next.filter(({ id }) => view.arrived.has(id));
  const stands = view.driven && Math.abs(view.speed) < SERVICE.stands;
  /** A full stop with a free door, and one of these or a rider has to pass it. */
  const mayOpen = (here: number | undefined, people: readonly Passenger[]) =>
    count >= steps(SERVICE.still) &&
    view.wayOut &&
    (aboard.some(({ from }) => from !== here) || (people.length > 0 && free > 0)) &&
    view.usable.includes(true);

  switch (stage) {
    case "driving": {
      if (!stands || view.stop === undefined) return to({ count: 0 });
      if (!mayOpen(view.stop, view.waiting)) return to({});
      events.push({ type: "open" });
      const visit = service.visit + 1;
      return to({ stage: "opening", stop: view.stop, visit, inUse: view.usable, passed: [] });
    }
    case "opening": {
      if (leaves) return close({ cut: true });
      const doors = service.doors + 1 / steps(SERVICE.doors);
      // The first person does not wait for one before them.
      return doors < 1 - SHUT ? to({ doors }) : to({ stage: "out", doors: 1, count: EACH });
    }
    case "out": {
      if (leaves) return close({ cut: true });
      if (count < EACH) return to({});
      const out = aboard.filter(({ from }) => from !== stop).slice(0, open.length);
      if (out.length === 0) return to({ stage: "pause", count: 0 });
      out.forEach((rider, i) => events.push({ type: "off", rider, door: open[i] as Door }));
      return to({
        aboard: aboard.filter((rider) => !out.includes(rider)),
        passed: [...passed, ...out.map(({ id }) => id)],
        count: 0,
      });
    }
    case "pause":
      if (leaves) return close({ cut: true });
      return count < steps(SERVICE.pause) ? to({}) : to({ stage: "boarding", count: EACH });
    case "boarding":
      // Whoever is at the door gets on, also when the bus drives off.
      if (leaves) return close({ ...board(atDoor.slice(0, free)), cut: true });
      if (count < EACH) return to({});
      if (next.length === 0 || free === 0 || count >= steps(SERVICE.patience)) return close();
      return atDoor.length > 0 ? to(board(atDoor.slice(0, 1))) : to({});
    case "closing": {
      const doors = service.doors - 1 / steps(leaves ? SERVICE.hurry : SERVICE.doors);
      return doors > SHUT ? to({ doors }) : to({ stage: "served", doors: 0 });
    }
    case "served":
      if (view.left) return to({ stage: "driving", stop: undefined, cut: false, count: 0 });
      if (!stands) return to({ count: 0 });
      if (!cut || !mayOpen(stop, next)) return to({});
      events.push({ type: "open" });
      return to({ stage: "opening", inUse: view.usable, cut: false });
  }
}
