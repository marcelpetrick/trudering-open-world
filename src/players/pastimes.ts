// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: what a player does for fun beside walking and driving: the picnic, the pogo stick, the
 * airplane with its parachute, and the cats that go along. A mode may leave them out: each of them
 * asks the rules, and a player who never has them gets `NO_PASTIMES` (noPastimes.ts).
 */
import type { Object3D, Scene } from "three";
import type { GameAudio } from "../audio/facade";
import { createCats } from "../cats";
import type { ActionId } from "../game/actionTable";
import type { Collider } from "../game/collision";
import type { Moment, PlayerMoment } from "../game/frame";
import { isMoveKey } from "../game/input";
import { currentMode, type Mode } from "../game/mode";
import { figureOut } from "../game/play";
import { STEP, type MoveInput } from "../game/walker";
import type { Part, PartOptions } from "../guard/parts";
import type { PicnicModel } from "../picnic/load";
import { picnicSeats, picnicSite } from "../picnic/placement";
import { beginPicnic, endPicnic, picnicMotion, stepPicnic } from "../picnic/state";
import { createChuteModel } from "../plane/chuteModel";
import { createPlaneModel } from "../plane/model";
import { createPlaneScene, type PlaneGame, type PlaneOptions } from "../plane/scene";
import type { createHedgeCrusher } from "../pogo/hedges";
import { createPogoModel, soleHeight } from "../pogo/model";
import { blendPogo, mountPogo, stepPogo, type PogoInput } from "../pogo/physics";
import { pressPogo } from "../pogo/rules";
import { markMovers } from "../shadows";
import type { Figure, Person } from "./open";

/** What the other parts of a player ask of the pastimes. */
export interface Pastimes {
  /** Another view: the airplane and the parachute are only in their own. */
  show(view: Mode): void;
  /** Something else begins: the landing with the parachute is over at once. */
  stand(): void;
  /** Off the stick without a step: the caller places the walker. */
  leavePogo(): void;
  /** Fixed steps under the parachute and of the landing. False when the figure walks. */
  glide(steps: number, wish: MoveInput): boolean;
  /** Fixed steps of a player on the pogo stick. */
  bounce(now: Moment, input: PogoInput): void;
  /** True from the touch of the ground until the figure walks again. */
  readonly landing: boolean;
  /** The steps of this picture that the picnic took from the walker. */
  readonly picnicSteps: number;
  /** How far the picnic is laid out, and how the figure sits at it. */
  readonly tea: ReturnType<typeof picnicMotion>;
}

/** Adds the cats and the hidden models to the scene, in the order that its shaders know. */
export function addToys(
  game: {
    readonly scene: Scene;
    readonly guard: { part(name: string, options: PartOptions): Part };
    readonly world: {
      readonly collider: Collider;
      readonly heightAt: (x: number, z: number) => number;
    };
    /** The model loads late (src/picnic/load.ts). */
    readonly createPicnic: () => PicnicModel;
  },
  /** The longest time (s) that the cats catch up in one picture. */
  most: number,
) {
  const { scene, guard, world } = game;
  const add = <Model extends { readonly group: Object3D }>(model: Model) => {
    markMovers(model.group);
    model.group.visible = false;
    scene.add(model.group);
    return model;
  };
  const allCats = createCats(scene, world.collider, world.heightAt, most);
  const cats = guard.part("cats", { off: () => (allCats.group.visible = false) }).wrap(allCats, {
    state: () => [undefined, undefined],
    picnicState: () => [undefined, undefined],
  });
  markMovers(cats.group);
  return {
    cats,
    picnic: add(game.createPicnic()),
    // The walker keeps its place in step with the stick (REQ-047).
    stick: add(createPogoModel()),
    // The toy airplane (REQ-057): in the air while `flight` is set. Fly mode without it is a camera
    // that stands still (?view, ?profile and the scenes of the tests).
    plane: add(createPlaneModel()),
    // REQ-071: out of the airplane high up the figure comes down with a small parachute.
    chute: add(createChuteModel()),
  };
}
export type Toys = ReturnType<typeof addToys>;

/** What the pastimes need of the game. */
export interface PastimeGame extends Omit<PlaneGame, "play" | "placeWalker"> {
  readonly world: PlaneGame["world"] & { readonly collider: Collider };
  /** The sound of now: after an error there is a new one. */
  readonly audio: Pick<GameAudio, "boing" | "picnic">;
}

export interface PastimeOptions extends Pick<
  PlaneOptions,
  "canStand" | "canReach" | "home" | "stepErrands"
> {
  readonly toys: Toys;
  readonly figure: Pick<Figure, "character">;
  /** What the mode of now allows. */
  readonly rules: () => { readonly actions: ReadonlySet<ActionId> };
  readonly refuses: () => boolean;
  readonly showControls: () => void;
  /** REQ-088: the stick crushes the hedge on which it lands, and whoever sees it complains. */
  readonly crushHedge: ReturnType<typeof createHedgeCrusher>;
}

export function openPastimes(player: Person, game: PastimeGame, options: PastimeOptions) {
  const { play, actions, placeWalker, walkerWorld, walkerFrame, pogoFrame } = player;
  const { world } = game;
  const { toys, refuses, showControls, stepErrands } = options;
  const { character } = options.figure;
  const may = (action: ActionId) => options.rules().actions.has(action);
  const air = createPlaneScene(
    { ...game, play, placeWalker },
    { ...options, model: toys.plane, chute: toys.chute, leavePogo, mountPogo: ontoPogo },
  );
  let tea = picnicMotion(play.picnic);
  let picnicSteps = 0;

  function leavePogo() {
    play.pogo = undefined;
    play.previousPogo = undefined;
  }
  function ontoPogo() {
    play.pogo = mountPogo(play.walker, walkerWorld);
    play.previousPogo = play.pogo;
    showControls();
  }
  /** Off the pogo stick: the walker stands where the stick is, or beside a fence below it (REQ-047). */
  function dismount() {
    air.stand();
    if (!play.pogo) return;
    const { x, z, heading } = play.pogo;
    placeWalker(walkerWorld.resolve(x, z, x, z), heading);
    leavePogo();
    showControls();
  }
  /** J or the touch Pogo button: on or off the pogo stick on foot (REQ-047). */
  function togglePogo() {
    if (refuses()) return;
    air.stand();
    const on = pressPogo(
      play.pogo !== undefined,
      currentMode(play.mode),
      play.picnic.phase === "idle",
    );
    if (!on) {
      dismount();
      return;
    }
    if (play.pogo) return;
    ontoPogo();
  }
  function togglePicnic() {
    if (refuses()) return;
    if (play.picnic.phase !== "idle") {
      play.picnic = endPicnic(play.picnic);
      return;
    }
    // P on the pogo stick gets off and lays out the picnic (REQ-047).
    if (currentMode(play.mode) === "walk") dismount();
    play.picnic = beginPicnic(play.picnic, currentMode(play.mode), () =>
      picnicSite(play.walker, world.heightAt, world.collider),
    );
    if (play.picnic.phase !== "idle") {
      // The gesture that started the picnic also releases the current movement request.
      for (const key of actions.pressed) {
        if (isMoveKey(key)) actions.pressed.delete(key);
      }
      actions.touched.stick = { x: 0, y: 0 };
      placeWalker(play.walker, play.picnic.site.yaw);
    }
  }
  actions.give("fly", { press: () => air.toggle(), allowed: () => may("fly") });
  actions.give("picnic", { press: togglePicnic, allowed: () => may("picnic") });
  actions.give("pogo", { press: togglePogo, allowed: () => may("pogo") });

  return {
    air,
    ...{ leavePogo, dismount },
    show: (view: Mode) => {
      air.show(view);
    },
    stand: air.stand,
    glide: (steps: number, wish: MoveInput) => air.glide(steps, wish),
    get landing() {
      return air.landing;
    },
    get picnicSteps() {
      return picnicSteps;
    },
    get tea() {
      return tea;
    },
    /**
     * Fixed steps on the pogo stick (REQ-047): a boing at each takeoff. The walker keeps the
     * stick's place, heading and ground speed, so the car, the cats, the traffic and the streets
     * see the player there; it walks on from there after getting off.
     */
    bounce({ steps, rest }: Moment, input: PogoInput) {
      if (!play.pogo) return;
      for (let step = 0; step < steps; step++) {
        play.previousPogo = play.pogo;
        play.pogo = stepPogo(play.pogo, input, play.orbit.yaw, walkerWorld);
        if (play.pogo.bounces > play.previousPogo.bounces) game.audio.boing(play.pogo.lastJump);
        options.crushHedge(play.previousPogo, play.pogo);
        stepErrands();
      }
      const { x, z, vx, vz, heading } = play.pogo;
      play.walker = {
        ...play.walker,
        x,
        y: world.heightAt(x, z),
        z,
        heading,
        vx,
        vz,
        speed: Math.hypot(vx, vz),
      };
      play.previousWalker = play.walker;
      blendPogo(play.previousPogo ?? play.pogo, play.pogo, rest / STEP, pogoFrame);
      walkerFrame.x = pogoFrame.x;
      walkerFrame.z = pogoFrame.z;
      walkerFrame.heading = pogoFrame.heading;
    },
    /** Puts the stick under the figure and the figure on its pegs; hidden off the stick. */
    placeStick() {
      const { stick } = toys;
      stick.group.visible = play.pogo !== undefined && figureOut(play);
      if (!play.pogo) return;
      character.group.position.y = pogoFrame.y + soleHeight(pogoFrame.spring);
      stick.group.position.set(pogoFrame.x, pogoFrame.y, pogoFrame.z);
      stick.group.rotation.y = pogoFrame.heading;
      stick.update(pogoFrame.spring);
    },
    /** The steps of the picnic, before those of the walker, who wants to go somewhere or not. */
    stepTea({ steps }: Pick<Moment, "steps">, wish: MoveInput) {
      if (wish.forward !== 0 || wish.strafe !== 0) play.picnic = endPicnic(play.picnic);
      picnicSteps = 0;
      for (let step = 0; step < steps && play.picnic.phase !== "idle"; step++) {
        const next = stepPicnic(play.picnic);
        play.picnic = next.state;
        if (next.sound) game.audio.picnic(next.sound);
        picnicSteps++;
      }
      tea = picnicMotion(play.picnic);
      const { picnic } = toys;
      picnic.group.visible = play.picnic.phase !== "idle" && tea.deploy > 0;
      if (play.picnic.phase !== "idle") picnic.update(play.picnic.site, tea.deploy, tea.pour);
    },
    stepCats: ({ seconds, view }: Pick<PlayerMoment, "seconds" | "view">) => {
      const seats =
        play.picnic.phase === "sitting" || (play.picnic.phase === "settingUp" && tea.deploy > 0)
          ? picnicSeats(play.picnic.site)
          : undefined;
      // REQ-047: the cats bound after the pogo stick. They do not see a throw from the edge of the map
      // and are beside the player again at its end (REQ-102). Without a picnic they stay at home.
      const place = play.pogo ? { ...walkerFrame, bounding: true } : walkerFrame;
      const away = play.toss?.figure !== undefined || !may("picnic");
      toys.cats.update(seconds, place, away ? "fly" : view, seats);
    },
  };
}
