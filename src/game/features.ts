// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-045: the one list of the features. A feature lives in files of its own and gets the whole game
 * as one object, `Game`. It fills its slots of the frame (`game.frame.give`), adds its values to the
 * test view (`game.view.add`) and puts what loads late into the queue (`game.late.add`). main.ts
 * calls `installFeatures` once, when the frame is there and before the first picture.
 *
 * REQ-104: the game has a list of players, and one player is a list with one entry. How a part asks for
 * a player, a view or a rule stands in docs/tech.md, "The interfaces".
 *
 * Still to come with the part that brings it: `splash`, the drops of a burst balloon (REQ-096).
 */
import type { Object3D, Scene } from "three";
import type { GameAudio } from "../audio/facade";
import { edgeOfMap } from "../border/feature";
import { installRampCheers } from "../car/cheers";
import { boost } from "../car/boostFeature";
import type { CarCollisionGrid } from "../car/collision";
import type { GarageHost } from "../city/garage/desk";
import { tankGarage } from "../city/garage/feature";
import type { CarEffects } from "../fx";
import type { createGuard } from "../guard";
import type { loadWorld } from "../loadWorld";
import type { RoadGraph } from "../npc";
import type { Computer } from "../npc/governor";
import { crowdGovernor } from "../npc/governorFeature";
import type { People } from "../npc/scene";
import type { NpcSimulation } from "../npc/simulation";
import { streetLife } from "../npc/street/feature";
import type { Solids } from "../plane/solids";
import { policeFeature } from "../police/feature";
import { busRiders } from "../riders/scene";
import type { ModeOfNow, Rules } from "../modes/rules";
import { twoPlayers } from "../modes/twoPlayers";
import type { Player } from "../players/player";
import type { PoliceScene } from "../police/scene";
import type { WayHome } from "../police/sendHome";
import type { StreetLifeData } from "../street/furniture";
import type { Ramp } from "../street/ramps";
import { races } from "../race/scene";
import type { Breakables } from "../street/breakables";
import type { PostField } from "../street/posts";
import { installThrows } from "../throws/scene";
import type { View } from "../views/view";
import { wildlife } from "../wildlife/near";
import type { Speaker } from "../ui/speech";
import { subtitles } from "../ui/subtitlesFeature";
import type { BodiesNow } from "./bodies";
import type { BorrowHost } from "./borrowBike";
import { bikesToBorrow } from "./borrowNear";
import type { Collider } from "./collision";
import type { Danger } from "./dangers";
import type { TestView } from "./debug";
import type { Frame } from "./frame";
import { installHonk } from "./honk";
import type { LateQueue } from "./late";
import type { Crew } from "./secondPlayer";

export interface Game {
  /** The scenes of the tests run by hand. A feature that would change their pictures stays away. */
  readonly scenes: boolean;
  /** Everybody at the keyboard, one at least. It is live: a player may join later. */
  readonly players: readonly Player[];
  /** Calls `listener` for each player of now at once, and for each one who joins later. */
  onPlayer(listener: (player: Player) => void): void;
  /** The rectangles of the canvas, one for each player. Ask each time: one may join later. */
  readonly views: readonly View[];
  /** What the mode of now allows: the object stays, and its values change with the mode. */
  readonly rules: Rules;
  /** REQ-104: the mode of now, and what one more player is made of (secondPlayer.ts). */
  readonly mode: ModeOfNow;
  readonly crew: Crew;
  /** Lets go of every key and touch control, before a dialog opens. */
  letGo(): void;
  /** Back to the start on foot, without the vehicle (REQ-100). */
  readonly wayHome: WayHome;

  readonly frame: Pick<Frame, "give" | "now" | "load" | "own">;
  readonly view: TestView;
  readonly guard: Pick<ReturnType<typeof createGuard>, "part" | "missing">;
  /** Loads parts after the first picture, one per idle turn. */
  readonly late: LateQueue;

  /** REQ-091: what the size of the crowd goes by. */
  readonly computer: Computer;

  /** Who says something in a bubble of their own: in the arrest scene and in a house (REQ-084). */
  speakers(): readonly Speaker[];

  readonly scene: Scene;
  /** Builds the shaders of a group beside the game. It ends also when the graphics card is gone. */
  readonly compile: (group: Object3D) => Promise<void>;
  /** Adds a late group to the scene once its shaders are built; the result takes it out. */
  readonly join: (group: Object3D) => () => void;
  readonly effects: Pick<CarEffects, "puff" | "dust" | "bump">;
  /** The computer asks for calm: less motion, and quieter surprises. */
  calm(): boolean;

  /** The sound of now: after an error the guard makes a new one, so do not keep it. */
  readonly audio: GameAudio;
  /** Where the player nearest to a place hears from; in a house the walls count as height. */
  ear(from: { readonly x: number; readonly z: number }): {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };

  /** The ground with the roads and the ramps (m). */
  readonly groundAt: (x: number, z: number) => number;
  /** A view sees a car that stands there; houses in between do not count. */
  canSee(x: number, z: number): boolean;
  /** Houses and trunks on the ground, and as solids in the air. */
  readonly collider: Collider;
  readonly solids: Solids;
  /** Everything solid that moves or can be moved. */
  readonly bodiesNow: BodiesNow;
  /** What a vehicle can run into. */
  readonly grid: () => CarCollisionGrid;
  /** The people and the traffic; undefined without them. A restart makes new ones: do not keep it. */
  readonly people: () => NpcSimulation | undefined;
  /**
   * The people and the traffic for a part that attaches to them: `listener` gets the layer of now at
   * once, and each new one after a restart. Run it in the guard of the part (`part.run`).
   */
  onPeople(listener: (people: People) => void): void;
  /** What an animal runs away from. */
  dangers(): Danger[];

  /** The chase, which takes in the speed checks (REQ-094). */
  readonly police: PoliceScene;
  /** The lanes and the ways of the streets; undefined when they did not load. */
  readonly lanes: RoadGraph | undefined;
  /** REQ-101: what the bicycles to borrow need besides. */
  readonly borrowing: BorrowHost;
  /** REQ-105: what the tank garage needs besides, and its door for the key E. */
  readonly tankGarage: GarageHost;
  /** REQ-067: the wooden ramps. */
  readonly ramps: readonly Ramp[];
  /** Bus stops, parked cars and all other things of the streets. */
  readonly street: StreetLifeData;
  /** The posts and how they stand, and everything broken so far, in order. */
  readonly posts: Pick<PostField, "posts" | "state" | "knocked">;
  readonly breaks: Breakables["breaks"];
  /** The files of the world, for what a late part reads, and the area that belongs to the game. */
  readonly world: Pick<
    Awaited<ReturnType<typeof loadWorld>>,
    "area" | "files" | "manifestUrl" | "fetchFile" | "trees" | "solids" | "roads"
  >;
}

export type Feature = (game: Game) => void;

/** One line for each feature. */
export const FEATURES: readonly Feature[] = [
  // First: its rules hold for all that loads late.
  twoPlayers,
  installRampCheers,
  wildlife,
  subtitles,
  streetLife,
  policeFeature,
  installThrows,
  boost,
  crowdGovernor,
  installHonk,
  busRiders,
  races,
  bikesToBorrow,
  edgeOfMap,
  tankGarage,
];

export function installFeatures(game: Game, features: readonly Feature[] = FEATURES) {
  for (const install of features) install(game);
}
