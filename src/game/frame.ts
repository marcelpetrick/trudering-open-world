// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080: one step and one picture of the game as lists of parts. The order of the parts stands
 * here and nowhere else. main.ts gives the work for each name; no part knows another one.
 *
 * A part with a guard (src/guard/parts.ts) may fail: the parts after it go on, and `instead` says
 * what holds without it. A part of the core (walking, driving, the ground, the picture) has no
 * guard. Its error ends the picture and leaves the loop, so that it is seen (src/guard/watch.ts).
 *
 * The game has no pause of its own: it goes on behind its menus. It rests only while nobody asks for
 * a picture: in a hidden tab, and while the graphics context is lost. Then no part runs at all, and a
 * new `loop` goes on without the time that passed.
 */
import type { Part as Guard } from "../guard/parts";
import type { FrameProfile } from "../perf/frameProfile";
import type { Mode } from "./mode";
import { STEP, fixedSteps, frameSeconds } from "./walker";

/** What every part may read. One object for the whole game, filled anew for each picture. */
export interface Moment {
  /** The time since the picture before (s). */
  readonly seconds: number;
  /** The fixed steps of 1/60 s in it; none when the pictures come faster. */
  readonly steps: number;
  /** The time left over after the last step (s); figures are drawn between two steps by it. */
  readonly rest: number;
  /** Fixed steps since the world loaded. */
  readonly ticks: number;
  /** How the player moves when the step or the picture begins; an explosion changes the next one. */
  readonly view: Mode;
  /** The player is in a house, so the world outside is not drawn. */
  readonly indoors: boolean;
  /** The graphics card has not drawn the world yet, or it has lost everything since. */
  readonly first: boolean;
}

interface Slot {
  readonly name: string;
  /** Only there; without it, both outside and in a house. */
  readonly where?: "outside" | "house";
  /** Only in this view. */
  readonly view?: Mode;
  /** False: not in the scenes of the tests, so their reference pictures stay the same. */
  readonly scenes?: false;
  /** The section of the profile; it ends with the next part, so the last part of a list has none. */
  readonly section?: string;
}

/** How each step begins. The door comes last but one: it decides whether the player is in a house. */
export const BEGIN = [
  // Every part below may read the time.
  { name: "clock" },
  // What the last picture shows: the police and falling trees ask what the player sees.
  { name: "sight" },
  { name: "posts" },
  { name: "door", scenes: false },
  // Nobody walks while the police hold them or a door opens, so it comes after the door.
  { name: "input" },
] as const satisfies readonly Slot[];

/** The rest of the step. */
export const STEP_ORDER = [
  // Before the picnic: a move that ends the picnic is no stroll yet.
  { name: "nearDoor", where: "outside", scenes: false },
  { name: "picnic", where: "outside" },
  // Before the car, whose steps play the police and the errands: they see the plane where it is now.
  { name: "plane", where: "outside", view: "fly" },
  { name: "solids", where: "outside" },
  // Before the walker, who makes way for it. A car left rolling goes on in every view.
  { name: "car" },
  { name: "rooms", where: "house" },
  // The cameras come after what they follow, and that of the arrest after all others.
  { name: "chase", where: "outside", view: "car" },
  { name: "walker", where: "outside", view: "walk", section: "walker" },
  { name: "arrestView", where: "outside", scenes: false },
  { name: "sounds", where: "outside" },
  { name: "police", scenes: false },
  // Before the line that says so.
  { name: "repair", where: "outside" },
  { name: "line", where: "outside" },
  // The arrest scene takes the figure away from the walker, so it comes after it.
  { name: "figure", where: "outside" },
  { name: "arrest", where: "outside", scenes: false },
  { name: "cats", where: "outside", section: "cats" },
  { name: "streets", where: "outside", section: "streets" },
  // From here on the camera stands: the sun, the crows and the people follow what it shows.
  { name: "sun", where: "outside" },
  { name: "crows", where: "outside", scenes: false, section: "crows" },
  { name: "crowsRest", where: "house" },
  // Last of all that moves: they make way for everybody above.
  { name: "people", where: "outside", section: "npc" },
  { name: "lineInside", where: "house" },
  // One crash per hit: the louder of the car's impact and the hit car's crash plays.
  { name: "mix" },
] as const satisfies readonly Slot[];

/** One picture. */
export const PICTURE_ORDER = [
  { name: "effects" },
  { name: "arrival", where: "house" },
  // Before everything that looks through the camera; "steady" takes it back.
  { name: "shake", where: "outside" },
  { name: "trees", where: "outside", section: "trees" },
  { name: "streetView", where: "outside", section: "streetView" },
  { name: "roads", where: "outside", section: "roads" },
  { name: "pose", where: "outside", section: "figure" },
  // After everything that moves and falls, and after the camera is where the picture is taken.
  { name: "contact", where: "outside", section: "figure" },
  // The page changes only with a drawn picture: while the graphics card is behind, each change of the
  // page would wait for it. The errands come first, as the buttons, the hint and the maps show them.
  { name: "errands", scenes: false, section: "map" },
  { name: "buttons", section: "map" },
  { name: "doorHint", scenes: false, section: "map" },
  { name: "maps", scenes: false, section: "map" },
  { name: "dial", scenes: false, section: "map" },
  { name: "house", where: "house" },
  { name: "world", where: "outside", section: "render" },
  { name: "counts", where: "outside" },
  { name: "steady", where: "outside" },
] as const satisfies readonly Slot[];

export interface Work {
  /** Without it the part belongs to the core, and its error is not caught. */
  readonly guard?: Pick<Guard, "run">;
  readonly run: (now: Moment) => void;
  /** What holds after an error of the part and while it is off. */
  readonly instead?: () => void;
}
type Works<Slots extends readonly Slot[]> = Readonly<Record<Slots[number]["name"], Work>>;

export interface LoopWork {
  /** The longest time that one picture catches up with (s). */
  readonly most: number;
  /** The clock of the processor (ms), for the cost of a step. */
  readonly clock: () => number;
  /** Before anything else, at the time of the browser (ms). */
  readonly begin: (time: number) => void;
  /** What moves with the clock of the browser and not with the steps. */
  readonly wind: (time: number) => void;
  /** The graphics card is behind: the step runs, but no picture comes. */
  readonly full: (time: number) => boolean;
  /** A picture is complete. */
  readonly drawn: (time: number) => void;
}

export interface FrameOptions {
  readonly step: Works<typeof BEGIN> & Works<typeof STEP_ORDER>;
  readonly picture: Works<typeof PICTURE_ORDER>;
  /** The scenes of the tests run: they have fewer parts. */
  readonly scenes: boolean;
  readonly view: () => Mode;
  readonly indoors: () => boolean;
  readonly loop: LoopWork;
  readonly profile?: Pick<FrameProfile, "begin" | "end" | "count"> | undefined;
}

/**
 * So long at most the steps of one picture take (ms). Without a limit a late picture has more steps to
 * catch up with, takes longer for them and makes the next one late too.
 */
const STEPS_MS = 150;
/** So many steps a picture may always have. They play 0.15 s, so only a later picture loses time. */
const LEAST_STEPS = 9;

export function createFrame({ step, picture, scenes, profile, loop, ...ask }: FrameOptions) {
  const now: { -readonly [K in keyof Moment]: Moment[K] } = {
    ...{ seconds: 0, steps: 0, rest: 0, ticks: 0 },
    ...{ view: "walk", indoors: false, first: true },
  };
  const drawn = { frames: 0, ticks: 0 };
  /** What one step of the last picture has cost (ms). */
  let cost = 0;

  /** Puts the works into the order of the slots. All closures are made here, none per picture. */
  function inOrder<S extends Slot>(slots: readonly S[], works: Readonly<Record<S["name"], Work>>) {
    return slots
      .filter((slot) => !scenes || slot.scenes !== false)
      .map((slot) => {
        const { guard, run, instead } = works[slot.name as S["name"]];
        const bare = () => {
          run(now);
          return true;
        };
        const guarded = () => {
          if (!guard?.run(bare, false)) instead?.();
        };
        const { where, view, section } = slot as Slot;
        return { where, view, section, play: guard ? guarded : bare };
      });
  }
  const begin = inOrder(BEGIN, step);
  const rest = inOrder(STEP_ORDER, step);
  const parts = inOrder(PICTURE_ORDER, picture);

  function play(list: typeof parts) {
    const place = now.indoors ? "house" : "outside";
    let open: string | undefined;
    for (const { where, view, section, play } of list) {
      if ((where ?? place) !== place || (view ?? now.view) !== now.view) continue;
      if (profile && section !== open) {
        if (open) profile.end(open);
        if (section) profile.begin(section);
        open = section;
      }
      play();
    }
  }

  const frame = {
    now: now as Moment,
    /** Pictures so far, and the steps at the last one. */
    drawn: drawn as Readonly<typeof drawn>,
    /** The game goes on by some fixed steps; `rest` is the time left over after them (s). */
    step(seconds: number, steps: number, rested: number) {
      now.seconds = seconds;
      now.steps = steps;
      now.rest = rested;
      now.ticks += steps;
      now.view = ask.view();
      play(begin);
      // The door may have let the player in or out.
      now.indoors = ask.indoors();
      play(rest);
    },
    draw() {
      now.view = ask.view();
      now.indoors = ask.indoors();
      play(parts);
      drawn.frames += 1;
      drawn.ticks = now.ticks;
      if (!now.indoors) now.first = false;
    },
    /** A new graphics context: the next picture of the world is the first one again. */
    renew() {
      now.first = true;
    },
    /**
     * The work for each call of the browser. The first one counts its time from `previous` (ms), so
     * a new loop after a rest does not catch up with it.
     */
    loop: (previous: number) => (time: number) => {
      loop.begin(time);
      const affordable = Math.max(LEAST_STEPS, Math.floor(STEPS_MS / cost));
      const most = Math.min(loop.most / STEP, affordable);
      const seconds = frameSeconds(time, previous, most * STEP);
      previous = time;
      profile?.begin("update");
      loop.wind(time);
      const { steps, rest } = fixedSteps(now.rest, seconds, most);
      const start = loop.clock();
      frame.step(seconds, steps, rest);
      if (steps > 0) cost = (loop.clock() - start) / steps;
      profile?.end("update");
      if (loop.full(time)) {
        profile?.count("skipped");
        return;
      }
      profile?.begin("draw");
      frame.draw();
      profile?.end("draw");
      loop.drawn(time);
    },
  };
  return frame;
}
export type Frame = ReturnType<typeof createFrame>;
