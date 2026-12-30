// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: what is drawn in one picture, and in which way: smoke and sparks, the pose of the figure, the
 * dark ground below what touches it, and the world itself. A part gets the player or the view as an
 * argument; when it runs stands in src/game/frame.ts. It reads the players and the city and changes
 * neither.
 */
import type { Object3D, Scene, Vector3Like, WebGLRenderer } from "three";
import { createStunts } from "../car/stunts";
import { rehearseTaken } from "../car/taken";
import { rehearseTank } from "../car/tank";
import type { createCats } from "../cats";
import { poseCharacter, type Character } from "../character";
import { createFigurePose } from "../character/pose";
import type { createYard } from "../crows/yard";
import { createCarEffects, type CarEffects } from "../fx/index";
import { createPanelDebris } from "../fx/panelDebris";
import { createScrapeEffects } from "../fx/sparks";
import type { GameView } from "../game/debug";
import type { PlayerMoment } from "../game/frame";
import type { Play } from "../game/play";
import type { TakeCar } from "../game/takeCar";
import type { blendWalker } from "../game/walker";
import type { createGuard } from "../guard";
import type { loadWorld } from "../loadWorld";
import type { ContactPlaces, ContactShade } from "../look/contact";
import type { installLook } from "../look/install";
import type { PeopleScene } from "../npc/scene";
import type { FrameProfile } from "../perf/frameProfile";
import { picnicPose } from "../picnic/pose";
import { picnicMotion } from "../picnic/state";
import type { PlaneScene } from "../plane/scene";
import type { Player } from "../players/player";
import type { PogoFrame } from "../pogo/physics";
import { pogoPose } from "../pogo/pose";
import type { createArrestStage } from "../police/arrestStage";
import type { createPoliceModel } from "../police/model";
import type { PoliceScene } from "../police/scene";
import type { createSun } from "../shadows";
import type { StreetLife, StreetLifeData } from "../street";
import { barrierPieces } from "../street/barriers";
import type { Views } from "./list";
import { createPort } from "./port";
import type { View } from "./view";

type World = Awaited<ReturnType<typeof loadWorld>>;
export type PictureGuard = Pick<ReturnType<typeof createGuard>, "part" | "missing">;

/** Smoke and fire of a damaged car, and the explosion at 0 % (two draw calls). */
export function openEffects(guard: Pick<PictureGuard, "part">, scene: Scene) {
  const part = guard.part("effects", {
    off() {
      for (const shown of groups) shown.visible = false;
    },
  });
  const effects = part.wrap(createCarEffects(), { shake: () => ({ x: 0, y: 0, z: 0 }) });
  /** All that goes with the part after an error. */
  const groups: Object3D[] = [effects.group];
  scene.add(effects.group);
  return { part, effects, groups };
}
export type Effects = ReturnType<typeof openEffects>;

export interface MarksHost {
  /** The scenes of the tests: their pictures have no marks of tyres. */
  readonly scenes: boolean;
  readonly scene: Scene;
  readonly fx: Effects;
  readonly heightAt: World["heightAt"];
  readonly softAt: Parameters<typeof createStunts>[0]["softAt"];
  readonly eyes: Parameters<typeof createStunts>[0]["eyes"];
}

/** What a vehicle leaves behind: parts, sparks, scratches of the road, marks and smoke of the tyres. */
export function openMarks({ scenes, scene, fx, heightAt, softAt, eyes }: MarksHost) {
  const { part, effects, groups } = fx;
  const panelDebris = part.wrap(createPanelDebris(scene, heightAt), {});
  // REQ-038: sparks behind a dragging bumper (two draw calls while they fly) and the road
  // marks (one draw call once there are any).
  const scrape = part.wrap(createScrapeEffects(scene, heightAt), {});
  // REQ-066, REQ-067: tyre marks, tyre smoke and landings.
  const stunts = scenes
    ? undefined
    : part.wrap(createStunts({ parent: scene, groundAt: heightAt, softAt, effects, eyes }), {
        land: () => 0,
      });
  if (stunts) groups.push(stunts.mesh);
  return { panelDebris, scrape, stunts };
}

export interface ContactHost {
  /** Undefined on low, which does without it. */
  readonly shade:
    { readonly createContactShade: (places: ContactPlaces) => ContactShade } | undefined;
  readonly guard: Pick<PictureGuard, "part">;
  readonly scene: Scene;
  readonly world: Pick<World, "trees" | "outlines" | "heightAt">;
  readonly street: StreetLifeData;
}

/** REQ-079: the dark ground below what stands and moves. */
export function openContact({ shade, guard, scene, world, street }: ContactHost) {
  const part = guard.part("contact shade", {
    off: () => contact && (contact.mesh.visible = contact.casters.visible = false),
  });
  const barriers = barrierPieces(street);
  const contact = shade?.createContactShade({
    ...{ trees: world.trees, outlines: world.outlines, heightAt: world.heightAt },
    ...{ barriers, hedges: barriers.filter(({ kind }) => kind === "hedge") },
  });
  if (contact) scene.add(contact.mesh, contact.casters);
  return { contact, part };
}

export interface PictureParts {
  /** The scenes of the tests: their first picture has only what is there. */
  readonly scenes: boolean;
  readonly renderer: Parameters<typeof createPort>[0] & {
    readonly info: Pick<WebGLRenderer["info"], "render">;
  };
  readonly views: Pick<Views, "all" | "others">;
  /** The posts with the names of the streets, near this eye and near the other views. */
  readonly signs: { readonly show: (eye: Vector3Like) => void };
  readonly scene: Scene;
  readonly look: Pick<ReturnType<typeof installLook>, "render">;
  readonly sunShadows: Pick<ReturnType<typeof createSun>, "pending" | "use">;
  readonly world: Pick<World, "heightAt" | "layers" | "look">;
  readonly effects: Pick<CarEffects, "update" | "shake" | "setViewport">;
  readonly contact: ContactShade | undefined;
  readonly streetLife: Pick<StreetLife, "carHost" | "group" | "rehearse"> | undefined;
  readonly policeModel:
    Pick<ReturnType<typeof createPoliceModel>, "group" | "rehearse"> | undefined;
  readonly arrestStage:
    Pick<ReturnType<typeof createArrestStage>, "group" | "officers"> | undefined;
  readonly police: Pick<PoliceScene, "part" | "of">;
  readonly npcs: Pick<PeopleScene, "now">;
  readonly cats: Pick<ReturnType<typeof createCats>, "group">;
  /** The cars that the players have left (REQ-098). */
  readonly taking: Pick<TakeCar, "left">;
  readonly character: Character;
  /** The walker and the pogo stick as drawn between two steps. */
  readonly walkerFrame: ReturnType<typeof blendWalker>;
  readonly pogoFrame: Pick<PogoFrame, "spring">;
  readonly air: Pick<PlaneScene, "pose">;
  /** The crows of now: after an error there are new ones. */
  readonly yard: () => Pick<ReturnType<typeof createYard>, "pose"> | undefined;
  readonly profile: FrameProfile | undefined;
}

/** So far (m) from every camera a left wreck does not smoke: all smoke shares one number of puffs. */
const SMOKE_SEEN = 300;

export function createPicture(parts: PictureParts) {
  const { scenes, scene, world, effects, contact, streetLife, npcs, police, character } = parts;
  const { policeModel, arrestStage, sunShadows, cats, taking, walkerFrame, profile, views } = parts;
  const port = createPort(parts.renderer, effects.setViewport);
  const seatedPose = createFigurePose();
  const riderPose = createFigurePose();
  /** The meshes with the parked cars and the traffic (REQ-077). */
  const streetCars = streetLife?.carHost?.meshes.map(({ mesh }) => mesh) ?? [];
  let effectSeconds = 0;
  let staticShadowUpdates = 0;
  let shadow: GameView["shadow"];

  /** Smoke and fire rise from the engine, where the vehicle stands now. */
  function smokeOf(of: object, { vehicle, session }: Pick<Play, "vehicle" | "session">) {
    const { ahead, height } = vehicle.spec.engineAt;
    const { car, damage, wreck } = session;
    const x = car.x + ahead * Math.sin(car.heading);
    const z = car.z + ahead * Math.cos(car.heading);
    const y = world.heightAt(x, z) + height;
    return { of, x, y, z, health: damage.health, wreck: wreck !== undefined };
  }

  /**
   * REQ-073: the first picture, which belongs to loading, draws every kind of car once deep below the
   * ground. So no later picture waits for a shader, a texture or a buffer. Scene mode does not.
   */
  function withEveryCar(work: () => void, first: boolean) {
    if (scenes || !first) {
      work();
      return;
    }
    const cars = police.part.run(() => policeModel?.rehearse(), undefined);
    const undo = [
      rehearseTank(scene),
      rehearseTaken(scene),
      streetLife?.rehearse(),
      npcs.now?.rehearse(),
      () => police.part.run(() => cars?.(), undefined),
    ];
    try {
      work();
    } finally {
      for (const step of undo) step?.();
    }
  }

  return {
    withEveryCar,
    /** Draws into the part of the canvas of a view. */
    port,
    /** So much time (s) has passed for the smoke, also while no picture was drawn. */
    pass(seconds: number) {
      effectSeconds += seconds;
    },
    /**
     * REQ-104: the vehicle of each player smokes and burns by its own damage. With more than one player
     * also those that they have left, because the other one may still look at them. The vehicle that a
     * player alone leaves for another one goes out.
     */
    drawEffects(players: readonly Player[]) {
      const own = players.map((player) => smokeOf(player, player.play));
      const left = (players.length > 1 ? taking.left : [])
        .map((one) => smokeOf(one.vehicle, one))
        .filter((one) =>
          views.all.some(({ camera }) => camera.position.distanceTo(one) < SMOKE_SEEN),
        );
      effects.update(effectSeconds, ...own, ...left);
      effectSeconds = 0;
    },
    /** The fly camera without a plane keeps its place; the others are set anew each frame. */
    shake({ view: mode }: PlayerMoment, { player, camera, shake }: View) {
      const stands = mode === "fly" && !player.play.flight;
      shake(stands ? undefined : effects.shake(player, camera.position));
    },
    poseFigure({ view }: PlayerMoment, player: Player) {
      const { play } = player;
      const base = play.pogo ? pogoPose(parts.pogoFrame.spring, riderPose) : walkerFrame.pose;
      const aloft =
        police.of(player).arrested?.pose ??
        play.toss?.figure?.pose(base) ??
        parts.air.pose(walkerFrame.pose);
      if (aloft) {
        poseCharacter(character, aloft);
      } else if (view === "walk" && play.picnic.phase !== "idle") {
        const { posture, pour } = picnicMotion(play.picnic);
        const knees = picnicPose(walkerFrame.pose, posture, pour, seatedPose);
        poseCharacter(character, seatedPose, knees);
      } else if (view === "car" && play.vehicle.mount) {
        play.vehicle.mount(character);
      } else if (play.pogo) {
        poseCharacter(character, base);
      } else {
        poseCharacter(character, parts.yard()?.pose(walkerFrame.pose) ?? walkerFrame.pose);
      }
    },
    shadeContacts(view: View) {
      if (!contact) return;
      const {
        camera,
        player: { play },
      } = view;
      sunShadows.use(views.all.indexOf(view));
      contact.begin(camera.position, views.others.length === 0, sunShadows.pending());
      contact.vehicle(play.vehicle.root.position, play.car.heading, play.vehicle.spec);
      for (const { vehicle, box } of taking.left)
        contact.vehicle(vehicle.root.position, box.heading, vehicle.spec);
      if (character.group.visible) contact.person(character.group.position);
      if (arrestStage?.group.visible)
        for (const { visible, position } of arrestStage.officers)
          if (visible) contact.person(position);
      if (cats.group.visible) for (const { position } of cats.group.children) contact.cat(position);
      // New people join the scene when their shaders are ready; until then they have no shade (REQ-080).
      const streets = npcs.now?.object3d;
      if (streets?.parent) contact.herds(streets.children);
      contact.herds(scene.children);
      // REQ-079: the cars have their dark ground themselves; here they get their shadow.
      contact.herds(streetCars);
      // The parked cars that were hit have a mesh each beside the others.
      if (streetLife) contact.herds(streetLife.group.children);
      if (policeModel?.group.visible) contact.herds(policeModel.group.children);
      contact.update();
    },
    draw({ first }: PlayerMoment, view: View) {
      sunShadows.use(views.all.indexOf(view));
      const updateStatic = sunShadows.pending();
      world.layers.terrain.updateVisibility?.(view.camera);
      // One choice for all views: once, and after all cameras stand where the picture is taken.
      if (views.others.length > 0 && view === views.all[0]) parts.signs.show(view.camera.position);
      withEveryCar(() => {
        port(view, parts.look.render);
      }, first);
      if (updateStatic && !sunShadows.pending()) staticShadowUpdates += 1;
    },
    /** What the picture had: the profile gives the mean and the peak, the tests read the rest. */
    count({ play }: Player) {
      const { calls, triangles } = parts.renderer.info.render;
      // Counts per drawn frame, kept with the times so the summary gives their mean and peak.
      profile?.add("calls", calls);
      profile?.add("triangles", triangles);
      // The mover map is redrawn in every frame.
      const { x, z, heading } = play.car;
      shadow = { x, z, heading, walkerVisible: character.group.visible };
    },
    get shadow() {
      return shadow;
    },
    /** So often a picture drew the cached shadows again. */
    get staticShadowUpdates() {
      return staticShadowUpdates;
    },
  };
}
