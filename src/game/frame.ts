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
 *
 * REQ-104: the list runs once for each step of 1/60 s, so the parts take turns after each step, and two
 * players move side by side. A slot that is `once` runs once for each picture, with all its steps.
 * `scope` says for whom a slot runs: once for the `city`, or for each `player` or `view` of the lists.
 * The slots of a `block` run together for one view and then for the next one.
 *
 * A player who joins later may bring works of their own (`own`): then the slots of a player or of a view
 * run those for them, and no work of the first player runs twice. Each such slot has an answer there: a new
 * one does not compile until somebody has thought of that player too.
 *
 * REQ-045: an `open` slot has its place here and its work from the file of a feature, also from one
 * that loads late: `frame.give`. While it is empty, nothing runs there.
 */
import type { Part as Guard } from "../guard/parts";
import type { FrameProfile } from "../perf/frameProfile";
import type { Player } from "../players/player";
import type { View } from "../views/view";
import type { Mode } from "./mode";
import { STEP, fixedSteps, frameSeconds } from "./walker";

/** What every part may read. One object for the whole game, filled anew for each picture. */
export interface Moment {
  /** The time since the picture before (s); a slot that runs in each step gets its share of it. */
  readonly seconds: number;
  /**
   * The fixed steps of 1/60 s to do now: 1 in a slot that runs in each step, and all of the picture in
   * one that is `once`. None when the pictures come faster; every slot runs once then, too.
   */
  readonly steps: number;
  /** The time left over after the last step (s); figures are drawn between two steps by it. */
  readonly rest: number;
  /** Fixed steps since the world loaded. */
  readonly ticks: number;
  /** The graphics card has not drawn the world yet, or it has lost everything since. */
  readonly first: boolean;
}
/** What a part of a player or of a view may read besides. The city asks each player instead. */
export interface PlayerMoment extends Moment {
  /** How the player moves when the step or the picture begins; an explosion changes the next one. */
  readonly view: Mode;
  /** The player is in a house, so the world outside is not drawn. */
  readonly indoors: boolean;
}

/** What the work of a slot gets. */
interface Given {
  /** Once for all: the traffic, the police, what stands in the streets. */
  readonly city: readonly [now: Moment];
  /** Once for each player: what they sit in, their figure, their keys. */
  readonly player: readonly [now: PlayerMoment, player: Player];
  /** Once for each view: its camera, its picture, its display. */
  readonly view: readonly [now: PlayerMoment, view: View];
}
export type Scope = keyof Given;

interface AnySlot {
  readonly name: string;
  readonly scope: Scope;
  /**
   * Once for each picture. In BEGIN that is before the first step, in STEP_ORDER after the last one.
   * Without it a slot of these two lists runs in each step.
   */
  readonly once?: true;
  /**
   * Only there; without it, both outside and in a house. The city is outside as long as one player is.
   */
  readonly where?: "outside" | "house";
  /** Only in this view. */
  readonly view?: Mode;
  /** False: not in the scenes of the tests, so their reference pictures stay the same. */
  readonly scenes?: false;
  /** The section of the profile; it ends with the next part, so the last part of a list has none. */
  readonly section?: string;
  /** Empty until a feature gives its work (src/game/features.ts). */
  readonly open?: true;
  /**
   * Neighbours that have it run one after the other for one view, and then for the next view. They fill
   * buffers that all views share, so the picture of a view follows at once (REQ-104).
   */
  readonly block?: true;
}
/** The city has no `view`: one player drives while another one walks. */
type Slot =
  | (AnySlot & { readonly scope: "city"; readonly view?: never })
  | (AnySlot & { readonly scope: "player" | "view" });

// For whom a slot runs, and where. Written once, as the lists belong to the code that loads at the start.
const CITY = { scope: "city" } as const;
const PLAYER = { scope: "player" } as const;
const VIEW = { scope: "view" } as const;
const OUTSIDE = { where: "outside" } as const;
const DRAWN = { ...VIEW, ...OUTSIDE, block: true } as const;

/** How each step begins. The door comes last but one: it decides whether the player is in a house. */
export const BEGIN = [
  // Every part below may read the time.
  { name: "clock", ...CITY, once: true },
  // What the last picture shows: the police and falling trees ask what the player sees.
  { name: "sight", ...CITY, once: true },
  { name: "posts", ...CITY },
  { name: "door", ...PLAYER, once: true, scenes: false },
  // Nobody walks while the police hold them or a door opens, so it comes after the door.
  { name: "input", ...PLAYER },
  // The horn ends with its key and with a change of the seat, so it is asked everywhere (REQ-086).
  { name: "honk", ...PLAYER, open: true },
] as const satisfies readonly Slot[];

/** The rest of the step. */
export const STEP_ORDER = [
  // Before the picnic: a move that ends the picnic is no stroll yet.
  { name: "nearDoor", ...PLAYER, ...OUTSIDE, scenes: false },
  { name: "picnic", ...PLAYER, ...OUTSIDE },
  // Before the car, whose steps play the police and the errands: they see the plane where it is now.
  { name: "plane", ...PLAYER, ...OUTSIDE, view: "fly" },
  { name: "solids", ...PLAYER, ...OUTSIDE },
  // The player gets on a bicycle before it moves; in a house too, as that counts as not near (REQ-101).
  { name: "bikes", ...CITY, scenes: false, open: true },
  // The charge of the boost goes into the input of the car (REQ-085).
  { name: "boost", ...PLAYER, open: true },
  // Before the walker, who makes way for it. A car left rolling goes on in every view.
  { name: "car", ...PLAYER, section: "car" },
  // Then what the vehicles of all players meet, once: each other, the traffic, what breaks (REQ-104).
  { name: "vehicles", ...CITY, section: "car" },
  // The guests of the bus and the balloons meet the vehicle where it is now (REQ-090, REQ-096).
  { name: "riders", ...CITY, ...OUTSIDE, scenes: false, open: true },
  { name: "throws", ...CITY, ...OUTSIDE, scenes: false, open: true },
  // A race sees the vehicle where it is now, and ends in every place (REQ-099).
  { name: "race", ...PLAYER, scenes: false, open: true },
  { name: "rooms", ...PLAYER, where: "house" },
  // The cameras come after what they follow, and that of the arrest after all others.
  { name: "chase", ...VIEW, once: true, ...OUTSIDE, view: "car" },
  { name: "walker", ...PLAYER, ...OUTSIDE, view: "walk", section: "walker" },
  { name: "arrestView", ...VIEW, once: true, ...OUTSIDE, scenes: false },
  // Who has crossed the red line flies from here on, with the camera at the vehicle (REQ-102).
  { name: "border", ...PLAYER, ...OUTSIDE, scenes: false, open: true },
  // A mode of the game looks at all players once each of them has moved (REQ-104).
  { name: "mode", ...CITY, scenes: false, open: true },
  { name: "sounds", ...PLAYER, once: true, ...OUTSIDE },
  { name: "police", ...CITY, once: true, scenes: false },
  // The speed checks (REQ-094) go on when nobody drives, as the police do.
  { name: "checks", ...CITY, once: true, scenes: false, open: true },
  // Before the line that says so.
  { name: "repair", ...PLAYER, ...OUTSIDE },
  { name: "line", ...VIEW, once: true, ...OUTSIDE },
  // The arrest scene takes the figure away from the walker, so it comes after it.
  { name: "figure", ...PLAYER, once: true, ...OUTSIDE },
  { name: "arrest", ...CITY, once: true, ...OUTSIDE, scenes: false },
  { name: "cats", ...PLAYER, once: true, ...OUTSIDE, section: "cats" },
  { name: "streets", ...CITY, once: true, ...OUTSIDE, section: "streets" },
  // From here on the camera stands: the sun, the crows and the people follow what it shows.
  { name: "focus", ...PLAYER, ...OUTSIDE },
  { name: "sun", ...VIEW, once: true, ...OUTSIDE },
  { name: "crows", ...CITY, ...OUTSIDE, scenes: false, section: "crows" },
  { name: "crowsRest", ...CITY, once: true, where: "house" },
  // The tank rolls out of its garage: it waits for everybody above, and the people for it (REQ-105).
  { name: "garage", ...CITY, scenes: false, open: true },
  // Last of all that moves: they make way for everybody above.
  { name: "people", ...CITY, ...OUTSIDE, section: "npc" },
  // The animals flee from everybody above (REQ-092).
  {
    name: "wildlife",
    ...CITY,
    ...OUTSIDE,
    scenes: false,
    section: "wildlife",
    open: true,
  },
  { name: "lineInside", ...VIEW, once: true, where: "house" },
  // One crash per hit: the louder of the car's impact and the hit car's crash plays.
  { name: "mix", ...CITY, once: true },
  // Its reading of the step is complete here (REQ-091).
  { name: "governor", ...CITY, once: true, scenes: false, open: true },
] as const satisfies readonly Slot[];

/** One picture. */
export const PICTURE_ORDER = [
  { name: "effects", ...CITY },
  // The balloons and their marks, beside the other particles (REQ-096, REQ-097).
  { name: "throws", ...CITY, ...OUTSIDE, scenes: false, section: "throws", open: true },
  { name: "arrival", ...VIEW, where: "house" },
  // Before everything that looks through the camera; "steady" takes it back.
  { name: "shake", ...VIEW, ...OUTSIDE },
  { name: "trees", ...CITY, ...OUTSIDE, section: "trees" },
  { name: "roads", ...CITY, ...OUTSIDE, section: "roads" },
  { name: "pose", ...PLAYER, ...OUTSIDE, section: "figure" },
  // The page changes only with a drawn picture: while the graphics card is behind, each change of the
  // page would wait for it. The errands come first, as the buttons, the hint and the maps show them.
  { name: "errands", ...PLAYER, scenes: false, section: "map" },
  { name: "buttons", ...VIEW, section: "map" },
  { name: "doorHint", ...VIEW, scenes: false, section: "map" },
  { name: "maps", ...VIEW, scenes: false, section: "map" },
  { name: "dial", ...VIEW, scenes: false, section: "map" },
  // The bars stand beside the dial; the subtitle is the lowest line (REQ-084, REQ-085).
  { name: "gauges", ...VIEW, scenes: false, section: "map", open: true },
  { name: "subtitles", ...VIEW, scenes: false, section: "map", open: true },
  // The gates, the arrow above the vehicle and the clock of a race (REQ-099).
  { name: "race", ...VIEW, scenes: false, section: "map", open: true },
  // What a mode of the game shows to each player (REQ-104).
  { name: "mode", ...VIEW, scenes: false, section: "map", open: true },
  { name: "house", ...VIEW, where: "house" },
  // The people and the traffic where this view sees them between two steps.
  { name: "people", ...DRAWN, section: "npc" },
  { name: "streetView", ...DRAWN, section: "streetView" },
  { name: "bikes", ...DRAWN, scenes: false, section: "streetView", open: true },
  // After everything that moves and falls, and after the camera is where the picture is taken.
  { name: "contact", ...DRAWN, section: "contact" },
  { name: "world", ...DRAWN, section: "render" },
  { name: "counts", ...CITY, ...OUTSIDE },
  { name: "steady", ...VIEW, ...OUTSIDE },
] as const satisfies readonly Slot[];

export interface Work<Whom extends Scope = "city"> {
  /** Without it the part belongs to the core, and its error is not caught. */
  readonly guard?: Pick<Guard, "run">;
  readonly run: (...given: Given[Whom]) => void;
  /** What holds after an error of the part and while it is off. */
  readonly instead?: (...given: Given[Whom]) => void;
}
type AnyWork = { [Whom in Scope]: Work<Whom> }[Scope];
type Runs = (now: PlayerMoment, whom: Player | View | undefined) => void;
/** The same as the frame calls it. */
interface WorkForAny extends Pick<Work, "guard"> {
  readonly run: Runs;
  readonly instead?: Runs;
}
type OpenName<Slots extends readonly Slot[]> = Extract<Slots[number], { open: true }>["name"];
type ScopeOf<Any extends Slot, Name> = Extract<Any, { name: Name }>["scope"];
/** The work that main.ts has to give: that of every slot that is not open. */
type Works<Slots extends readonly Slot[]> = {
  readonly [Name in Exclude<Slots[number], { open: true }>["name"]]: Work<
    ScopeOf<Slots[number], Name>
  >;
};
/** The open slots of each list. */
export interface OpenSlots {
  readonly step: OpenName<typeof BEGIN> | OpenName<typeof STEP_ORDER>;
  readonly picture: OpenName<typeof PICTURE_ORDER>;
}
interface AllSlots {
  readonly step: (typeof BEGIN)[number] | (typeof STEP_ORDER)[number];
  readonly picture: (typeof PICTURE_ORDER)[number];
}
/** The work for an open slot: it gets the player or the view when the slot runs for each of them. */
export type OpenWork<L extends keyof OpenSlots, Name extends OpenSlots[L]> = Work<
  ScopeOf<AllSlots[L], Name>
>;

/** The names of the slots of a list that run for each player or for each view. */
type NameOf<L extends keyof AllSlots, Whom extends Scope> = Extract<
  AllSlots[L],
  { scope: Whom }
>["name"];
/**
 * A work of the player's own, or `true`: the work of the game runs for them too. Or nothing runs for
 * them, and a string says why they do without it.
 */
type Own<Whom extends "player" | "view"> = Work<Whom>["run"] | true | string;
type OwnList<L extends keyof AllSlots> = Readonly<Record<NameOf<L, "player">, Own<"player">>> &
  Readonly<Record<NameOf<L, "view">, Own<"view">>>;
/** REQ-104: what runs for a player who joined later. No slot of a player or a view may be missing. */
export interface OwnWorks {
  readonly step: OwnList<"step">;
  readonly picture: OwnList<"picture">;
}

/** REQ-091: how busy the computer is. The sums only grow; who reads them keeps the last ones. */
export interface Load {
  /** The time that the processor has worked in the loop, up to the last draw command (ms). */
  readonly busy: number;
  /** Pictures that came, and calls without one because the graphics card was behind. */
  readonly drawn: number;
  readonly refused: number;
  /** The last INTERVALS times between two calls of the browser (ms), in no order. */
  readonly intervals: readonly number[];
}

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
  /** The lists of the game, which may grow while it runs. */
  readonly players: readonly Player[];
  readonly views: readonly View[];
  readonly view: (player: Player) => Mode;
  readonly indoors: (player: Player) => boolean;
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
/** Two seconds on a display of 60 Hz. */
const INTERVALS = 120;

/** A slot in play. */
type Place = Slot & {
  /** Undefined while the slot is empty. */
  play: (() => void) | undefined;
};
/** A player as the step or the picture finds them. */
interface Present {
  readonly player: Player;
  view: Mode;
  indoors: boolean;
}

export function createFrame({ step, picture, scenes, profile, loop, ...ask }: FrameOptions) {
  const { players, views } = ask;
  const now: { -readonly [K in keyof PlayerMoment]: PlayerMoment[K] } = {
    ...{ seconds: 0, steps: 0, rest: 0, ticks: 0 },
    ...{ view: "walk", indoors: false, first: true },
  };
  /** What `now` says in a slot that is `once`, and in one that runs in each step. */
  const whole = { seconds: 0, steps: 0, ticks: 0 };
  const share = { seconds: 0, steps: 0, ticks: 0 };
  const drawn = { frames: 0, ticks: 0 };
  /** What one step of the last picture has cost (ms). */
  let cost = 0;

  /** Whom the work of now is for; undefined for the city. */
  let whom: Player | View | undefined;
  /** What a slot does when it runs. All closures are made here, none per picture. */
  function playing(work: AnyWork) {
    // The scope of the slot says what `whom` is, and the type of its work agrees with it.
    const { guard, run, instead } = work as WorkForAny;
    const bare = () => {
      run(now, whom);
      return true;
    };
    return guard
      ? () => {
          if (!guard.run(bare, false)) instead?.(now, whom);
        }
      : bare;
  }
  /** Puts the works into the order of the slots; the open ones are empty. */
  const inOrder = (slots: readonly Slot[], works: Readonly<Partial<Record<string, AnyWork>>>) =>
    slots
      .filter((slot) => !scenes || slot.scenes !== false)
      .map((slot): Place => {
        const work = slot.open ? undefined : works[slot.name];
        return { ...slot, play: work && playing(work) };
      });
  const begin = inOrder(BEGIN, step);
  const rest = inOrder(STEP_ORDER, step);
  const parts = inOrder(PICTURE_ORDER, picture);
  const lists = { step: [...begin, ...rest], picture: parts };
  /** What runs for a player with works of their own, for each slot that they do not do without. */
  const own = new Map<Player, ReadonlyMap<Slot, Runs | true>>();
  /** The slots that run together: those of a block; every other one is alone. */
  function inBlocks(places: readonly Place[]) {
    const blocks: Place[][] = [];
    let last: Place[] = [];
    for (const place of places) {
      if (!place.block || last.length === 0) blocks.push((last = []));
      last.push(place);
      if (!place.block) last = [];
    }
    return blocks;
  }
  const [beginBlocks, restBlocks, partBlocks] = [begin, rest, parts].map(inBlocks) as [
    ...[Place[][], Place[][], Place[][]],
  ];

  /** The players of this step or picture; who joins in the middle of it comes with the next one. */
  const present: Present[] = [];
  function look() {
    players.forEach((player, at) => {
      present[at] ??= { player, view: "walk", indoors: false };
    });
    for (const one of present) one.view = ask.view(one.player);
  }
  function lookInside() {
    for (const one of present) one.indoors = ask.indoors(one.player);
  }

  const intervals: number[] = [];
  const load = { busy: 0, drawn: 0, refused: 0, intervals };
  /** Where the next interval goes. */
  let oldest = 0;
  function keepInterval(time: number) {
    intervals[oldest] = time;
    oldest = (oldest + 1) % INTERVALS;
  }

  const fits = ({ where, view }: Slot, player: Present) =>
    (where === undefined || (where === "house") === player.indoors) &&
    (view === undefined || view === player.view);
  const isOut = ({ indoors }: Present) => !indoors;

  /** Runs the slots of a list with their time; those that are `once` only in the pass that has them. */
  function play(list: readonly (readonly Place[])[], time: typeof share, hasOnce = true) {
    let open: string | undefined;
    function run({ section }: Place, work: Runs, to?: Player | View) {
      if (profile && section !== open) {
        if (open) profile.end(open);
        if (section) profile.begin(section);
        open = section;
      }
      whom = to;
      work(now, to);
    }
    /** The work of the slot in this pass; from here on `now` has its time. */
    function begins(slot: Place, player?: Player) {
      const works = player && own.get(player);
      const mine = works ? works.get(slot) : true;
      const work = mine === true ? slot.play : mine;
      if (work && (!slot.once || hasOnce)) {
        Object.assign(now, slot.once ? whole : time);
        return work;
      }
      return undefined;
    }
    function runFor(slot: Place, player: Present, to: Player | View) {
      const work = fits(slot, player) ? begins(slot, player.player) : undefined;
      if (!work) return;
      now.view = player.view;
      now.indoors = player.indoors;
      run(slot, work, to);
    }
    for (const block of list) {
      const [slot] = block as [Place];
      if (slot.scope === "city") {
        const here = !slot.where || (slot.where === "outside") === present.some(isOut);
        const work = here ? begins(slot) : undefined;
        if (work) run(slot, work);
      } else if (slot.scope === "player") {
        for (const player of present) runFor(slot, player, player.player);
      } else {
        for (const view of views) {
          const player = present.find((one) => one.player === view.player);
          if (player) for (const each of block) runFor(each, player, view);
        }
      }
    }
    if (profile && open) profile.end(open);
  }

  const frame = {
    now: now as Moment,
    /** Pictures so far, and the steps at the last one. */
    drawn: drawn as Readonly<typeof drawn>,
    load: load as Load,
    /**
     * Fills an open slot, also in the middle of the game, and returns what empties it again: the
     * `off` of a part calls that. In the scenes of the tests most of the slots are not there.
     */
    give<L extends keyof OpenSlots, Name extends OpenSlots[L]>(
      list: L,
      name: Name,
      work: OpenWork<L, Name>,
    ): () => void {
      const slot = lists[list].find((one) => one.name === name);
      if (!slot) return () => undefined;
      if (slot.play) throw new Error(`The slot "${name}" has work already.`);
      const given = playing(work as AnyWork);
      slot.play = given;
      return () => {
        if (slot.play === given) slot.play = undefined;
      };
    },
    /** REQ-104: this player joins with works of their own; call it before they are in the list. */
    own(player: Player, works: OwnWorks) {
      const runs = new Map<Slot, Runs | true>();
      for (const list of ["step", "picture"] as const) {
        // The city has slots too, and those are nobody's own.
        const answers = works[list] as Partial<Record<string, Runs | true | string>>;
        for (const slot of lists[list]) {
          const work = answers[slot.name];
          if (work && typeof work !== "string") runs.set(slot, work);
        }
      }
      own.set(player, runs);
    },
    /** The game goes on by some fixed steps; `rest` is the time left over after them (s). */
    step(seconds: number, steps: number, rested: number) {
      now.rest = rested;
      Object.assign(whole, { seconds, steps, ticks: whole.ticks + steps });
      // Without a step there is one pass all the same: figures and cameras move on by `rest`.
      const passes = Math.max(1, steps);
      Object.assign(share, { seconds: seconds / passes, steps: Math.min(1, steps) });
      for (let pass = 1; pass <= passes; pass++) {
        share.ticks = whole.ticks - passes + pass;
        look();
        play(beginBlocks, share, pass === 1);
        // The door may have let a player in or out.
        lookInside();
        play(restBlocks, share, pass === passes);
      }
      Object.assign(now, whole);
    },
    draw() {
      look();
      lookInside();
      play(partBlocks, whole);
      drawn.frames += 1;
      drawn.ticks = now.ticks;
      if (present.some(isOut)) now.first = false;
    },
    /** A new graphics context: the next picture of the world is the first one again. */
    renew() {
      now.first = true;
    },
    /**
     * The work for each call of the browser. The first one counts its time from `previous` (ms), so
     * a new loop after a rest does not catch up with it.
     */
    loop: (previous: number) => {
      let began = false;
      return (time: number) => {
        loop.begin(time);
        // The first call is as late as the way into the loop was long.
        if (began) keepInterval(time - previous);
        began = true;
        const affordable = Math.max(LEAST_STEPS, Math.floor(STEPS_MS / cost));
        const most = Math.min(loop.most / STEP, affordable);
        const seconds = frameSeconds(time, previous, most * STEP);
        previous = time;
        profile?.begin("update");
        loop.wind(time);
        const { steps, rest } = fixedSteps(now.rest, seconds, most);
        const start = loop.clock();
        frame.step(seconds, steps, rest);
        const stepped = loop.clock();
        load.busy += stepped - start;
        if (steps > 0) cost = (stepped - start) / steps;
        profile?.end("update");
        if (loop.full(time)) {
          load.refused += 1;
          profile?.count("skipped");
          return;
        }
        profile?.begin("draw");
        frame.draw();
        profile?.end("draw");
        load.busy += loop.clock() - stepped;
        load.drawn += 1;
        loop.drawn(time);
      };
    },
  };
  return frame;
}
export type Frame = ReturnType<typeof createFrame>;
