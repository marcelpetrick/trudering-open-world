// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088: what counts as one incident, so that people speak of it once (A-88). Only the player
 * causes one. These never come here: water and paint (REQ-096, REQ-097), a harmless touch, a hit on a
 * police car, which has rules of its own, and whatever other cars break. A crash needs only the
 * cue of the driver and no thrown car, so the bicycle can cause one, too (REQ-093). Pure.
 * REQ-088: not used by the game until the street life opens.
 */
import type { BreakKind } from "../../street/breakRules";
import type { PostKind } from "../../street/posts";
import type { Miss, XZ } from "./nearMiss";
import { ROUNDING } from "./startRules";

export type Damage = "hedge" | "fence" | "sign" | "post" | "tree" | "parked" | "other";

/** Something that the player broke or knocked down, in any vehicle or on foot (the pogo stick). */
export interface Harm extends XZ {
  readonly what: Damage;
  readonly by: "vehicle" | "foot";
}

/** What the driver of a hit car begins to do. The cues of drivers.ts have this form. */
export interface CrashCue {
  readonly kind: "yell" | "look" | "aside";
  /** The driver has the id of the car. */
  readonly driver: XZ & { readonly id: number };
  /** The driver knows the player from an earlier crash. */
  readonly again: boolean;
}

export interface Incident {
  readonly id: number;
  readonly kind: "nearMiss" | "crash" | "property";
  /** Times in s: the first part, the last part, and from when on somebody speaks of it. */
  readonly began: number;
  last: number;
  due: number;
  /** The place of the speaker, or of the last break. */
  x: number;
  z: number;
  /** The person who was missed, the driver, or the witness once there is one. */
  who?: number | undefined;
  /** The same person or driver as in an earlier incident. */
  again: boolean;
  /** The greatest damage, and who did it first. Only for "property". */
  what?: Damage | undefined;
  readonly by?: Harm["by"] | undefined;
  /** True from the first word on: after that the damage stays. */
  spoken: boolean;
}

/** Near misses up to this long (s) after the last one are one incident. */
export const SAME_MISS_SECONDS = 2;
/** So are breaks up to this long (s) after the last one and this far (m) from it. */
export const SAME_HARM_SECONDS = 3;
export const SAME_HARM_RANGE = 25;
/** The log keeps so many incidents, and so many people who were missed. */
export const LOG_LENGTH = 32;
const KNOWN_PEOPLE = 200;

/** What is not here is "other": walls, benches, bins, goals. */
const DAMAGES: Partial<Record<BreakKind | PostKind, Damage>> = {
  ...{ hedge: "hedge", fence: "fence", smallTree: "tree", bigTree: "tree", parkedCar: "parked" },
  ...{ sign: "sign", streetName: "sign", lamp: "post", signal: "post", bollard: "post" },
};
export const damageOf = (kind: BreakKind | PostKind): Damage => DAMAGES[kind] ?? "other";

/** The line fits the greatest damage. A sign and a post are equal: the first one counts. */
const WEIGHT: Readonly<Record<Damage, number>> = {
  ...{ hedge: 0, fence: 1, sign: 2, post: 2, other: 3, tree: 4, parked: 5 },
};

export function createIncidents() {
  const all: Incident[] = [];
  /** The first incident of each person who was missed. */
  const known = new Map<number, number>();
  /** The smallest gap of the last near miss, and the crash whose driver has looked already. */
  let gap = Infinity;
  const looked = new Set<number>();
  let count = 0;

  function open(kind: Incident["kind"], time: number, { x, z }: XZ, more: Partial<Incident>) {
    const fresh = { again: false, spoken: false, due: time };
    const incident: Incident = {
      id: ++count,
      kind,
      began: time,
      last: time,
      x,
      z,
      ...fresh,
      ...more,
    };
    all.push(incident);
    if (all.length > LOG_LENGTH) looked.delete((all.shift() as Incident).id);
    return incident;
  }

  const lastOf = (kind: Incident["kind"], who?: number) =>
    all.findLast((one) => one.kind === kind && (who === undefined || one.who === who));

  /** True when the person was in an earlier incident than this one; remembers them. */
  function met(person: number, incident: number): boolean {
    const first = known.get(person) ?? incident;
    // The person at the end of the map is the last one seen; the one at its start goes first.
    known.delete(person);
    known.set(person, first);
    if (known.size > KNOWN_PEOPLE) known.delete(known.keys().next().value as number);
    return first < incident;
  }

  return {
    /** The latest incidents, the oldest first. */
    all: all as readonly Incident[],
    /**
     * A confirmed near miss. The person with the smallest gap speaks. Once the incident is due,
     * somebody has asked for the floor, and the speaker stays.
     */
    nearMiss({ person, x, z, gap: near, due }: Miss, time: number): Incident {
      const latest = lastOf("nearMiss");
      const same = latest && time - latest.last <= SAME_MISS_SECONDS + ROUNDING;
      const incident = same ? latest : open("nearMiss", time, { x, z }, {});
      incident.last = time;
      const again = met(person, incident.id);
      if (!same || (near < gap && time <= incident.due)) {
        gap = near;
        Object.assign(incident, { who: person, x, z, due, again });
      }
      return incident;
    },
    /**
     * The driver yells and looks once in a crash (sameCrash in startRules.ts), so a second yell or
     * look is a new one. Without a yell, the player was too far away. Stepping aside opens none.
     */
    crash({ kind, driver, again }: CrashCue, time: number): Incident | undefined {
      const { id: who } = driver;
      const latest = lastOf("crash", who);
      const over = !latest || kind === "yell" || (kind === "look" && looked.has(latest.id));
      if (kind === "aside" && !latest) return undefined;
      const incident = over ? open("crash", time, driver, { who, again }) : latest;
      incident.last = time;
      if (kind === "look") looked.add(incident.id);
      return incident;
    },
    /** A break. One pass through a garden is one incident, whatever stands in it. */
    harm({ what, x, z, by }: Harm, time: number): Incident {
      const latest = lastOf("property");
      const same =
        latest &&
        time - latest.last <= SAME_HARM_SECONDS + ROUNDING &&
        Math.hypot(x - latest.x, z - latest.z) <= SAME_HARM_RANGE;
      if (!same) return open("property", time, { x, z }, { what, by });
      Object.assign(latest, { x, z, last: time });
      if (!latest.spoken && WEIGHT[what] > WEIGHT[latest.what as Damage]) latest.what = what;
      return latest;
    },
  };
}
