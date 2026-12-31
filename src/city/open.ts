// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: opens the town: what stands in the streets and breaks, the people and the traffic, the
 * police, and what has lamps at night. main.ts calls each function once, in this order, because three.js
 * picks the shaders of the shadows by the order of the objects in the scene. The town knows no view.
 */
import type { Camera, Object3D, Scene } from "three";
import { honkGain } from "../audio/bridge";
import { crashMix } from "../audio/crashMix";
import type { GameAudio } from "../audio/facade";
import type { HonkingCar } from "../audio/horn";
import { createGarage, type GarageOptions } from "../car/change";
import { withPosts } from "../car/collision";
import { buildStartVehicle } from "../car/startVehicles";
import type { CarEffects } from "../fx/index";
import type { createPanelDebris } from "../fx/panelDebris";
import { loadSoftGround, type SoftGround } from "../fx/softGround";
import type { createScrapeEffects } from "../fx/sparks";
import { createWreckFxPlanner } from "../fx/wreckFx";
import { createPostScene } from "../game/postScene";
import type { TakeCar } from "../game/takeCar";
import type { createGuard } from "../guard";
import { optional } from "../guard/files";
import { messageOf, type Part } from "../guard/parts";
import { nextTurn } from "../guard/steps";
import type { loadWorld } from "../loadWorld";
import type { ContactShade } from "../look/contact";
import type { QualitySetting } from "../look/quality";
import type { LampSources } from "../night/lamps";
import { createNpcLayer, loadRoadGraph, type NpcLayerOptions, type RoadGraph } from "../npc";
import { vehicleOf } from "../night/ofPlayer";
import { busyPlaces, crowdRing, trafficRing } from "../npc/crowd";
import { createLayerPlace } from "../npc/layerPlace";
import { createJunctionLights, planSignals } from "../npc/lights";
import { createPeopleScene, type People, type PeopleScene } from "../npc/scene";
import { gateShouts } from "../npc/street/startRules";
import { wreckGrid } from "../npc/wreckGrid";
import type { Solids } from "../plane/solids";
import type { Player } from "../players/player";
import { createArrestStage } from "../police/arrestStage";
import { createLateSquad, type LateCode } from "../police/lateSquad";
import { createPoliceModel } from "../police/model";
import type { PoliceScene } from "../police/scene";
import { createSight } from "../police/sight";
import { createRng } from "../rng";
import { markMovers, type createSun } from "../shadows";
import type { installStreetSigns } from "../signs/wire";
import type { StreetLife, StreetLifeData } from "../street";
import { createBreakables } from "../street/breakables";
import { createBreakScene } from "../street/breakScene";
import { createFenceBetween } from "../street/fenceBetween";
import { emptyStreetLife } from "../street/furniture";
import { installRamps } from "../street/installRamps";
import { withParkedCars } from "../street/parkedCars";
import { createPieces } from "../street/pieces";
import { collectPosts, createPostField } from "../street/posts";
import { rampAt, type Ramp } from "../street/ramps";
import { createPoliceBanner } from "../ui/policeBanner";
import type { GarageHost } from "./garage/desk";

type World = Awaited<ReturnType<typeof loadWorld>>;
type Guard = Pick<ReturnType<typeof createGuard>, "part" | "missing">;
type Signs = Awaited<ReturnType<typeof installStreetSigns>>;

export interface SoftHost {
  readonly world: Pick<World, "files" | "fetchFile" | "manifestUrl" | "area" | "roads">;
  readonly ramps: readonly Ramp[];
  readonly missing: (text: string) => void;
}

/** REQ-081: the map of the soft ground is read when a player first gets in. */
export function openSoftGround({ world, ramps, missing }: SoftHost) {
  let ground: SoftGround | undefined;
  let asked = false;
  /** Reads the map, once. */
  function read() {
    if (asked) return;
    asked = true;
    const { landclass, ground: photo } = world.files;
    if (typeof landclass !== "string" || typeof photo !== "string") return;
    const picture = async (file: string) =>
      (await world.fetchFile(new URL(file, world.manifestUrl))).blob();
    void optional(
      "The map of the soft ground",
      async () => {
        ground = await loadSoftGround(
          await picture(landclass),
          await picture(photo),
          world.area.bounds,
        );
      },
      undefined,
      missing,
    );
  }
  /** The share of grass and earth; 0 on every street, path and ramp, and 1 on a drawn verge. */
  const at = (x: number, z: number) => {
    if (!world.roads || rampAt(ramps, x, z)) return 0;
    const cover = world.roads.coverAt(x, z);
    if (cover !== undefined) return cover === "other" ? 1 : 0;
    return ground?.(x, z);
  };
  return {
    ...{ read, at },
    /** The map has been read. */
    get known() {
      return ground !== undefined;
    },
  };
}

export interface StreetsHost {
  readonly scene: Scene;
  readonly world: Pick<World, "carGrid" | "trees" | "heightAt" | "roads">;
  /** Undefined when the data of the streets did not load. */
  readonly streetData: StreetLifeData | undefined;
  readonly signs: Pick<Signs, "signs">;
  /** The part of the effects, and what goes with it after an error. */
  readonly fx: { readonly part: Pick<Part, "wrap">; readonly groups: Object3D[] };
  readonly guard: Pick<Guard, "missing">;
}

/**
 * REQ-041: the posts that can be knocked over. They are obstacles of the car grid until they
 * break, as is everything else that is no house (REQ-059).
 */
export function openStreets({ scene, world, streetData, signs, fx, guard }: StreetsHost) {
  const street = streetData ?? emptyStreetLife();
  const posts = createPostField(collectPosts(street, signs.signs));
  const breakables = createBreakables({
    grid: withPosts(
      withParkedCars(world.carGrid, street.parkedCars),
      posts.posts.map(({ x, z, radius }) => ({ x, z, radius })),
    ),
    street,
    trees: world.trees,
    groundAt: world.heightAt,
    onStreet: (x, z) => world.roads?.surfaceAt(x, z) === "carriageway",
  });
  const pieces = fx.part.wrap(
    createPieces({
      groundAt: world.heightAt,
      trees: world.trees,
      street,
      warn: (error) => {
        guard.missing(`The flying pieces do not load: ${messageOf(error)}`);
      },
    }),
    { load: () => Promise.resolve() },
  );
  fx.groups.push(pieces.mesh);
  scene.add(pieces.mesh);
  const barkMissing = (error: unknown) => {
    guard.missing(`The torn bark does not load: ${messageOf(error)}`);
  };
  return { street, posts, breakables, pieces, barkMissing };
}
type Streets = ReturnType<typeof openStreets>;

export interface CrowdHost {
  /** The scenes of the tests: no police and no ramps, and people only with `?npc=1`. */
  readonly scenes: boolean;
  readonly page: {
    readonly location: { readonly search: string };
    readonly navigator: { readonly webdriver: boolean };
    readonly document: Pick<Document, "createElement">;
    dispatchEvent(event: Event): unknown;
  };
  readonly scene: Scene;
  /** The cameras of all views; the list stays the same one. */
  readonly cameras: readonly Camera[];
  readonly guard: Guard;
  readonly world: World;
  readonly streets: Streets;
  readonly streetData: StreetLifeData | undefined;
  readonly signs: Pick<Signs, "setPostPose">;
  readonly shops: Promise<Parameters<typeof busyPlaces>[0]>;
  readonly quality: QualitySetting;
  readonly profile: NpcLayerOptions["profile"];
  /** The driving of the police cars, which loads beside the world (REQ-073). */
  readonly squadCode: LateCode;
  /** Gets the ramps of the town (REQ-067). */
  readonly ramps: Ramp[];
  readonly compile: (group: Object3D) => Promise<unknown>;
  readonly effects: Pick<CarEffects, "dust">;
  readonly scrape: Pick<ReturnType<typeof createScrapeEffects>, "burst">;
  readonly panelDebris: Pick<ReturnType<typeof createPanelDebris>, "shardsAt">;
  readonly contact: Pick<ContactShade, "open" | "fell"> | undefined;
  readonly sunShadows: Pick<ReturnType<typeof createSun>, "renew">;
  /** The lane of the notices, for the banner of the police. */
  readonly notices: HTMLElement;
  /** The sound of now: after an error there is a new one. */
  readonly audio: Pick<GameAudio, "crash" | "shout">;
  /** What the airplane meets; it is made later. */
  readonly solids: () => Pick<Solids, "fell">;
  /** How far a place is from who hears it (m). */
  readonly earDistance: (x: number, z: number) => number;
  readonly honk: (from: HonkingCar) => void;
}

/** Everybody in the streets. The parts of the game with files of their own come after them. */
export async function openCrowd(host: CrowdHost) {
  const { scenes, page, scene, guard, world, streetData, ramps, compile } = host;
  const { effects, scrape, panelDebris, contact, earDistance } = host;
  const { street, posts, breakables, pieces, barkMissing } = host.streets;
  const { streetLife } = world;
  const breaking = createBreakScene({
    breakables,
    pieces,
    heightAt: world.heightAt,
    setBarrier(ref, standing) {
      streetLife?.setBarrier(ref, standing);
      contact?.open(ref, standing);
    },
    setThingPose: (name, pose) => streetLife?.setThingPose(name, pose),
    setTreePose: world.setTreePose,
    setTreeWounds: (tree) => void world.setTreeWounds(tree).catch(barkMissing),
    removeTrunk(x, z) {
      world.collider.removeTrunk(x, z);
      contact?.fell(x, z);
      host.solids().fell(x, z);
    },
    dust: (at, count) => effects.dust(at, count),
    sound: (kind, level) => host.audio.crash(kind, level),
    refreshShadows: host.sunShadows.renew,
    showShoved: (cars) => streetLife?.showShoved(cars, otherShapes()),
    dentShoved(knock) {
      const loose = streetLife?.dentShoved(knock);
      if (loose) npcs.now?.scatter(loose);
    },
    canSee: (x, z) => sight.canSee(x, z),
  });

  // Traffic cars and pedestrians (REQ-026). Browser tests switch them on with ?npc=1.
  const { search } = page.location;
  const wreckFx = createWreckFxPlanner();
  const npcWanted =
    (!scenes && !page.navigator.webdriver) || new URLSearchParams(search).get("npc") === "1";
  // The police drive on the same lanes (REQ-051), also while a browser test runs without traffic.
  const lanes =
    npcWanted || !scenes
      ? // Without the lanes there is no traffic, no police and no errand (REQ-080).
        await optional(
          "The lanes of the streets",
          () =>
            loadRoadGraph(
              new URL(String(world.files.roadgraph), world.manifestUrl),
              world.fetchFile,
            ),
          undefined,
          guard.missing,
        )
      : undefined;
  await nextTurn();
  if (!scenes) installRamps(ramps, world, breakables, lanes?.walk);
  await nextTurn();
  // REQ-041: a bent or broken signal switches its junction off for traffic. The map marks the same
  // junctions (REQ-021), also without traffic.
  const signalPlan = lanes && streetData && planSignals(lanes, streetData);
  if (signalPlan) streetLife?.followTimes(signalPlan);
  const junctions =
    lanes &&
    createJunctionLights(
      lanes,
      (streetData?.signalApproaches ?? []).map(([node]) => node),
      streetData?.signals ?? [],
      (node, heading) => streetLife?.trafficLightState(node, heading) ?? "off",
      signalPlan &&
        streetLife && {
          ...{ crossings: signalPlan.crossings, phases: signalPlan.signals },
          light: (head) => streetLife.walkLight(head),
        },
    );
  const postScene = createPostScene({
    ...{ posts, heightAt: world.heightAt, streets: host.signs, streetLife, junctions, breakables },
    ...{ scrape, effects },
  });
  const crowded = busyPlaces(await host.shops, streetData?.busStops ?? []);
  /** The people and the traffic; another seed gives them other places. */
  const makePeople = (graph: RoadGraph, seed: number) =>
    createNpcLayer(graph, {
      seed,
      heightAt: world.heightAt,
      insideFootprint: world.collider.insideFootprint,
      // REQ-026, A-59: how many people walk around the player, and where most of them are.
      pedestrianRing: crowdRing(host.quality, search),
      carRing: trafficRing(host.quality, search),
      busyPlaces: crowded,
      // REQ-077: the parked cars draw the traffic in their meshes.
      carHost: streetLife?.carHost,
      trafficLightState: (junctions as NonNullable<typeof junctions>).lights,
      walkLight: (junctions as NonNullable<typeof junctions>).walkLight,
      profile: host.profile,
      // Traffic sends the relative impact speed to the damage model.
      onCrash: (crash) => page.dispatchEvent(new CustomEvent("traffic-crash", { detail: crash })),
      // REQ-078 honk and REQ-031 shout: quieter the farther from the player.
      onHonk: host.honk,
      onShout: gateShouts(({ x, z }) => host.audio.shout(honkGain(earDistance(x, z)))),
      // REQ-031: the speech bubble atlas.
      canvas: page.document.createElement("canvas"),
      // REQ-039: thrown cars stop at houses, walls, trunks and posts, and crash loudly. What the
      // player's car can break gives way to them too (REQ-068).
      wall: wreckGrid(() => breakables.grid, breaking.breaks, world.heightAt),
      railings: breakables.railings,
      // REQ-087, CR-09: the fences stop people, and some walk a dog; the scenes stay as they are.
      fencesNear: scenes ? undefined : breakables.fencesNear,
      fenceBetween: scenes ? undefined : createFenceBetween(street, () => breakables.breaks),
      // REQ-041: they knock posts over by the same rules as the player's car.
      knock: ({ point, normal, speed, travel }) => postScene.knock(point, normal, speed, travel),
      onWreck: (fx) => {
        const { x, y, z } = fx;
        if (fx.kind === "glass") {
          const motion = {
            x,
            z,
            heading: Math.atan2(fx.vx, fx.vz),
            speed: Math.hypot(fx.vx, fx.vz),
          };
          panelDebris.shardsAt(fx, motion);
        }
        const surface = world.roads?.surfaceAt(x, z) ?? "carriageway";
        const plan = wreckFx.plan(fx, earDistance(x, z), surface);
        if (plan.sparks > 0) scrape.burst({ x, y, z }, plan.sparks, plan.push);
        if (plan.dust > 0) effects.dust({ x, y: world.heightAt(x, z), z }, plan.dust);
        // The crash of the car the player's car hits merges with its impact: one per hit.
        crashMix(plan.sound, fx.speed).forEach(({ kind, gain }, i) => {
          host.audio.crash(kind, gain, fx.who !== undefined && i === 0, fx.who);
        });
      },
    });
  const npcs = createPeopleScene({
    ...{ guard, place: createLayerPlace<People>(scene, compile) },
    graph: npcWanted ? lanes : undefined,
    make: makePeople,
  });
  // REQ-051: the police chase. Scene mode has none, so its reference pictures stay the same. The
  // trial chase of warmUp and the hidden model take the slow first steps into the loading time.
  const sight = createSight(host.cameras, world.heightAt);
  const policeRandom = createRng(2);
  const squad =
    lanes && !scenes
      ? createLateSquad(
          {
            graph: lanes,
            grid: () => breakables.grid,
            heightAt: world.heightAt,
            contains: world.area.contains,
            pick: (count) => policeRandom.int(count),
          },
          host.squadCode,
        )
      : undefined;
  await nextTurn();
  const [x, , z] = world.carSpawn;
  squad?.warmUp({ x, z });
  await nextTurn();
  const policeModel = squad && createPoliceModel();
  if (policeModel) {
    markMovers(policeModel.group);
    scene.add(policeModel.group);
  }
  /** REQ-082: the shapes of their own that damaged cars have besides the parked ones. */
  const otherShapes = () => (npcs.now?.ownShapes ?? 0) + (policeModel?.ownShapes ?? 0);
  const policeBanner = squad && createPoliceBanner(host.notices);
  // REQ-061: the figures of the arrest scene are in the scene, hidden, from the start.
  const arrestStage = squad && createArrestStage(page.document.createElement("canvas"));
  if (arrestStage) {
    markMovers(arrestStage.group);
    scene.add(arrestStage.group);
  }
  return {
    ...{ breaking, lanes, junctions, postScene, npcs, sight, otherShapes },
    ...{ squad, policeModel, policeBanner, arrestStage, policeRandom },
  };
}

export interface VehiclesHost extends Pick<GarageOptions, "compile"> {
  /** The scenes of the tests have no choices of a player. */
  readonly scenes: boolean;
  readonly page: GarageOptions["late"]["page"];
  readonly guard: Guard;
  readonly storage: NonNullable<GarageOptions["storage"]>;
  /** The sound of now: after an error there is a new one. */
  readonly audio: () => GarageOptions["audio"];
}

/** REQ-058: the vehicles of the menu; the model of the chosen one is the only one in the scene. */
export const openGarage = ({ scenes, page, guard, storage, compile, audio }: VehiclesHost) =>
  createGarage({
    ...{ storage: scenes ? undefined : storage, build: buildStartVehicle, compile },
    late: { page, part: guard.part, missing: guard.missing },
    get audio() {
      return audio();
    },
  });

export interface LampHost {
  readonly heightAt: World["heightAt"];
  readonly streetLife: Pick<StreetLife, "eachLamp" | "carHost"> | undefined;
  readonly tankGarage: Pick<GarageHost, "lamp">;
  readonly npcs: Pick<PeopleScene, "now">;
  readonly policeModel: { readonly group: Object3D } | undefined;
  readonly police: Pick<PoliceScene, "drawn" | "of">;
  readonly players: readonly Player[];
  /** Asks whether a camera follows a player. */
  readonly follows: (camera: Camera) => (player: Player) => boolean;
  /** The cars that the players have left (REQ-098); they are known later. */
  readonly left: () => TakeCar["left"];
}

/** REQ-075: what has lamps at night. Before this the world has no picture. */
export function lampsOf(host: LampHost): LampSources {
  const { heightAt, streetLife, tankGarage, npcs, policeModel, police, players, follows, left } =
    host;
  const lamps = (player: Player) => vehicleOf(player, police.of(player).out);
  return {
    heightAt,
    street: {
      eachLamp(visit) {
        streetLife?.eachLamp(visit);
        const { lamp } = tankGarage;
        if (lamp) visit(lamp.x, lamp.y, lamp.z);
      },
    },
    traffic: () => npcs.now?.simulation,
    police: () => police.drawn,
    drawn: () => [
      ...(streetLife?.carHost?.meshes.map(({ mesh }) => mesh) ?? []),
      ...(policeModel?.group.children ?? []),
      ...(npcs.now?.object3d.children ?? []),
    ],
    player: (seen) => players.filter(follows(seen)).map(lamps)[0],
    others: (seen) => players.filter((one) => !follows(seen)(one)).map(lamps),
    left: () => left().map(({ vehicle }) => vehicle.root),
  };
}
