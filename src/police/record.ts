// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: what the police know of a player, and how two wanted players share the police cars by it. The
 * worse one gets more of them. The weights are in rules.ts. Pure; patrol.ts tells of each deed, and
 * scene.ts asks for the shares.
 */
import { POLICE, steps } from "./rules";

export type Deed = keyof typeof POLICE.deeds;

export function createRecord() {
  let points = 0;
  let clock = 0;
  /** The objects of the last seconds, and when each one counted. */
  const seen = new Map<string, number>();
  return {
    /** The weights of all deeds since the last arrest. */
    get points(): number {
      return points;
    },
    /** One fixed step has passed. */
    step(): void {
      clock += 1;
    },
    /** One more deed. The same object (`key`) counts again after sameObjectAgain. */
    count(deed: Deed, key?: string): void {
      for (const [old, at] of seen)
        if (clock - at >= steps(POLICE.sameObjectAgain)) seen.delete(old);
      if (key !== undefined) {
        if (seen.has(key)) return;
        seen.set(key, clock);
      }
      points += POLICE.deeds[deed];
    },
    /** The player has paid for all of it. */
    clear(): void {
      points = 0;
      seen.clear();
    },
  };
}
export type PoliceRecord = ReturnType<typeof createRecord>;

/** A player with police cars or with a chase. */
export interface Hunted {
  readonly id: number;
  readonly points: number;
  /** The police are after them or hold them; false while the cars only drive off. */
  readonly wanted: boolean;
}

export interface Share {
  /** So many of the ten cars they may have. */
  readonly share: number;
  /** So many cars more than after the other one come at least. */
  readonly more: number;
}

const HALF = POLICE.most / 2;

/** Two share by their points; who is not wanted has none. Any other number has equal shares. */
function shareOut(active: readonly Hunted[]): ReadonlyMap<number, Share> {
  const equal = Math.floor(POLICE.most / active.length);
  const points = active.map((one) => (one.wanted ? one.points : 0));
  const worse = Math.max(...points);
  const sum = points.reduce((all, one) => all + one, 0);
  if (active.length !== 2 || 2 * worse === sum)
    return new Map(active.map(({ id }) => [id, { share: equal, more: 0 }]));
  // Rounded up, so that one point more is one car more.
  const most = Math.min(POLICE.shareMost, Math.ceil((POLICE.most * worse) / sum));
  const both = active.every(({ wanted }) => wanted);
  return new Map(
    active.map(({ id }, i) => {
      const isWorse = points[i] === worse;
      return [
        id,
        { share: isWorse ? most : POLICE.most - most, more: isWorse && both ? most - HALF : 0 },
      ];
    }),
  );
}

/** The shares of now. They stay for shareTime, so that no car comes and goes with each hit. */
export function createShares() {
  let shares: ReadonlyMap<number, Share> = new Map();
  let clock = 0;
  let until = 0;
  let before = "";
  return {
    /** One fixed step. When somebody is wanted, or not any more, the shares change at once. */
    step(active: readonly Hunted[]): ReadonlyMap<number, Share> {
      clock += 1;
      const now = active
        .map(({ id, wanted }) => `${id}:${wanted}`)
        .sort()
        .join();
      if (now === before && clock < until) return shares;
      before = now;
      until = clock + steps(POLICE.shareTime);
      shares = shareOut(active);
      return shares;
    },
  };
}
