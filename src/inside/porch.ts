// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: in front of a door, through it, and out again. This small part is in the start of the
 * game; the houses themselves (open.ts) load when the first door is near.
 */
import { circleOutOfBox, type Box } from "../npc/collision";
import type { DoorIndex, HouseDoor } from "./doors";
import { doorHint, NOT_INSIDE } from "./doorKey";

/** Seconds until the picture is dark, and until it is bright again. */
export const FADE = 0.16;
/** Seconds that an answer stays. */
export const NOTICE_TIME = 2.5;
/** Seconds that the picture stays dark for code that does not come. */
export const LOAD_WAIT = 8;
export const STUCK = "The door is stuck. Try again";

export type PorchPhase = "outside" | "entering" | "inside" | "leaving";

/** What the porch needs of a house. */
export interface OpenHouse {
  atDoor(): boolean;
  dispose(): { readonly geometries: number; readonly textures: number };
}

export interface PorchOptions<H extends OpenHouse> {
  readonly doors: DoorIndex;
  /** Loads the houses; the result makes the inside of the house behind a door. */
  readonly load: () => Promise<(door: HouseDoor) => H>;
  readonly sound: () => void;
  readonly entered: (house: H, door: HouseDoor) => void;
  readonly left: (door: HouseDoor) => void;
  readonly now: () => number;
  readonly warn: (error: unknown) => void;
}

export function createPorch<H extends OpenHouse>(options: PorchOptions<H>) {
  let phase: PorchPhase = "outside";
  let atHand: HouseDoor | undefined;
  let door: HouseDoor | undefined;
  let house: H | undefined;
  let open: ((door: HouseDoor) => H) | undefined;
  let loading: Promise<void> | undefined;
  let failed = false;
  let dark = 0;
  let waited = 0;
  let notice = { text: "", left: 0 };
  let pressedAt = 0;
  let pictures = 0;
  const stats = { visits: 0, enterMs: 0, freed: { geometries: 0, textures: 0 } };

  const say = (text: string) => (notice = { text, left: NOTICE_TIME });
  function load() {
    failed = false;
    loading ??= options.load().then(
      (ready) => {
        open = ready;
      },
      (error: unknown) => {
        options.warn(error);
        failed = true;
        // The next try loads again.
        loading = undefined;
      },
    );
  }
  function outside() {
    phase = "outside";
    door = undefined;
  }
  function stuck() {
    outside();
    say(STUCK);
  }
  /** In the dark: the world changes to the house, or the house to the world. */
  function change() {
    if (phase === "leaving" && house && door) {
      stats.freed = house.dispose();
      house = undefined;
      options.left(door);
      outside();
      return;
    }
    if (failed || waited > LOAD_WAIT) stuck();
    if (phase !== "entering" || !open || !door) return;
    try {
      house = open(door);
    } catch (error) {
      options.warn(error);
      stuck();
      return;
    }
    stats.visits++;
    pictures = 0;
    phase = "inside";
    options.entered(house, door);
  }

  const side = () => {
    if (phase === "inside") return house?.atDoor() ? "out" : undefined;
    return phase === "outside" && atHand ? "in" : undefined;
  };
  return {
    get phase() {
      return phase;
    },
    get house() {
      return house;
    },
    get stats() {
      return { ...stats };
    },
    /** How dark the picture is, 0 to 1. */
    get dark() {
      return dark;
    },
    /** The player goes through a door now: no key moves them. */
    get busy() {
      return phase === "entering" || phase === "leaving";
    },
    /** The door that E opens now. */
    get side() {
      return side();
    },
    /** Once per frame with the place of a player who walks outside, else with nothing. */
    look(player: { readonly x: number; readonly z: number; readonly heading: number } | undefined) {
      atHand = player && options.doors.at(player.x, player.z, player.heading);
      if (player && !loading && options.doors.near(player.x, player.z)) load();
    },
    /** E or the Door button. False when E means something else now (doorKey.ts). */
    press(): boolean {
      if (phase === "entering" || phase === "leaving") return true;
      const way = side();
      if (!way) return false;
      if (way === "in") {
        door = atHand;
        pressedAt = options.now();
        phase = "entering";
        waited = 0;
        if (failed || !loading) load();
      } else phase = "leaving";
      options.sound();
      return true;
    },
    /** Answers a key without a use in a house; false outside, where the key has its meaning. */
    refuse(): boolean {
      if (phase === "outside") return false;
      say(NOT_INSIDE);
      return true;
    },
    /** Nobody goes in now: the police hold the player at the door (REQ-061). */
    stay() {
      if (phase === "entering") outside();
    },
    tick(seconds: number) {
      if (notice.left > 0) notice.left -= seconds;
      const step = seconds / FADE;
      if (phase !== "entering" && phase !== "leaving") {
        dark = Math.max(0, dark - step);
        return;
      }
      waited += seconds;
      if (dark >= 1) change();
      else dark = Math.min(1, dark + step);
    },
    /** Call it before each picture of a house: the second call means that the first one is done. */
    drawn() {
      pictures++;
      if (pictures === 2) stats.enterMs = options.now() - pressedAt;
    },
    /** What the hint box says. `crows`: they wait for peanuts here (REQ-070). */
    text(errand: boolean, touch: boolean, crows = false): string {
      return notice.left > 0 ? notice.text : doorHint({ door: side(), errand, touch, crows });
    },
  };
}
export type Porch<H extends OpenHouse> = ReturnType<typeof createPorch<H>>;

/** True where a person fits between cars and people. */
export function isClear(
  { x, z }: { readonly x: number; readonly z: number },
  boxes: readonly Box[],
  people: readonly { readonly x: number; readonly z: number }[],
  radius: number,
): boolean {
  return (
    boxes.every((box) => !circleOutOfBox(x, z, radius, box)) &&
    people.every((one) => Math.hypot(one.x - x, one.z - z) >= 2 * radius)
  );
}

/** What the missions know of a player in a house. */
export interface InsidePlayer {
  readonly mode: "walk" | "fly";
  readonly x: number;
  readonly z: number;
}

/**
 * The errands (REQ-050) for a player in a house: in the shop of the next stop they are at the stop.
 * In every other house they only pass time, as in the airplane, so no errand is offered there.
 */
export function errandPlace(
  shop:
    | { readonly name: string; readonly visit: { readonly x: number; readonly z: number } }
    | undefined,
  target: { readonly name: string } | undefined,
  outside: { readonly x: number; readonly z: number },
): InsidePlayer {
  if (shop && target?.name === shop.name) return { mode: "walk", x: shop.visit.x, z: shop.visit.z };
  return { mode: "fly", x: outside.x, z: outside.z };
}
