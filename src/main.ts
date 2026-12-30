// SPDX-License-Identifier: GPL-3.0-or-later
// Scene glue: renderer, lights, input events and the frame loop. The logic it calls
// (walker, car, modes, collision, cameras, input) lives in tested modules under src/game/
// and src/car/.
import { FogExp2, PCFShadowMap, WebGLRenderer, type Texture } from "three";
import version from "../VERSION?raw";
import {
  carAudioOptions,
  groundSurface,
  honkGain,
  hornPlaces,
  landings,
  moveHorns,
  soundMode,
} from "./audio/bridge";
import { crowSounds, sirenCredit, smokeCredit } from "./audio/credits";
import { createCarRecordings } from "./audio/carSounds";
import { createCrowHearing } from "./audio/crowCalls";
import type { HonkingCar } from "./audio/horn";
import { stepIntensity } from "./audio/footsteps";
import { createRecording } from "./audio/recording";
import { createSirenRecording } from "./audio/siren";
import { browserAudio } from "./audio/webAudio";
import { CHASE_BASE_FOV } from "./car/camera";
import { newCarSession, type CarPose } from "./car/session";
import { createVehicleChange, ofMenu } from "./car/change";
import { sirenSounds } from "./car/ownSiren";
import { redHatchback, VEHICLES } from "./car/spec";
import { createTakenModel } from "./car/taken";
import { createTakenMenu } from "./car/takenMenu";
import { createCats } from "./cats";
import { createCharacter } from "./character";
import type { GarageHost } from "./city/garage/desk";
import { GARAGE } from "./city/garage/site";
import { lampsOf, openCrowd, openGarage, openSoftGround, openStreets } from "./city/open";
import { stepPeople, stepStreets } from "./city/step";
import { raisePose } from "./character/pose";
import { readPitches } from "./crows/pitches";
import { createYard } from "./crows/yard";
import { createBodies, stepOut } from "./game/bodies";
import { OPEN_GARAGE, STOP_ERRAND, STOP_RACE } from "./game/actionTable";
import { createActions } from "./game/actions";
import { createDriving } from "./game/driving";
import { jumpHeld, flyRise, isGameKey, isMoveKey, moveInput, routeKey } from "./game/input";
import {
  createTestView,
  installSendCar,
  installTakeCar,
  installTeleport,
  type GameView,
} from "./game/debug";
import { dangersOf } from "./game/dangers";
import { installFeatures } from "./game/features";
import { createFrame, type Moment, type PlayerMoment } from "./game/frame";
import { createJoin, createLateQueue } from "./game/late";
import { createDisplayOptions, createOptions } from "./game/options";
import { createPlay, figureOut, seatOf, type Toss } from "./game/play";
import { createPointer } from "./game/pointer";
import { earPoint, playerEar, playerPlace } from "./game/playerPlace";
import { stepAside } from "./game/vehicleChoice";
import { createAfterPress } from "./ui/afterPress";
import { createFpsMeter, type FpsReading } from "./ui/fps";
import { createFpsBox } from "./ui/fpsBox";
import "./ui/fpsBox.css";
import { createKeyHint } from "./ui/keyHint";
import { KEY_LINES } from "./ui/controls";
import { createKeyLine } from "./ui/keyLine";
import { openKeys } from "./input/keyStore";
import { onLanguage, say } from "./text/language";
import { startLanguage } from "./text/choice";
import { createTextScale } from "./ui/textSize";
import { worldText } from "./ui/worldText";
import {
  ENTER_DISTANCE,
  START_MODE,
  canEnterCar,
  currentMode,
  exitPlacement,
  keysOf,
  modeWords,
  pressFly,
  pressUse,
} from "./game/mode";
import { cameraPosition } from "./game/orbitCamera";
import {
  RADIUS,
  RUN_SPEED,
  STEP,
  WALK_SPEED,
  type MoveInput,
  blendWalker,
  spawnWalker,
  stepWalker,
} from "./game/walker";
import { createFooting, createWalkerWorld, standWalker } from "./game/walkerPlace";
import { createDoorIndex, readDoors } from "./inside/doors";
import { errandWaits, useKey } from "./inside/doorKey";
import { createPorch, errandPlace } from "./inside/porch";
import type { House } from "./inside/house";
import { createPorchView } from "./inside/porchView";
import { loadWorld } from "./loadWorld";
import { createFramesInFlight } from "./look/framesInFlight";
import { installGrade } from "./look/grade";
import { installLampLight } from "./look/lampLight";
import { caughtUp, shadersReady, uploadSteps } from "./look/rehearsal";
import { parseView } from "./look/view";
import { installMissions, type MissionGame } from "./missions/install";
import { loadShops } from "./missions/load";
import { CAR_COLOURS, colourOf, FIRST_COLOUR } from "./missions/paint";
import { FREE_ROAM } from "./modes/rules";
import type { LampSources } from "./night/lamps";
import { startTime } from "./night/timeOfDay";
import type { Computer } from "./npc/governor";
import { travelOf } from "./cars/collision";
import { createPoliceScene } from "./police/scene";
import { createWayHome } from "./police/sendHome";
import { rampWorld } from "./street/installRamps";
import type { Ramp } from "./street/ramps";
import { createFrameProfile } from "./perf/frameProfile";
import { createPicnicModel } from "./picnic/model";
import { createCarCall } from "./game/carCall";
import { createTakeCar } from "./game/takeCar";
import { typing } from "./game/shortTap";
import { createChuteModel } from "./plane/chuteModel";
import { createPlaneModel } from "./plane/model";
import { createPlaneScene } from "./plane/scene";
import { createSolids } from "./plane/solids";
import { createHedgeCrusher } from "./pogo/hedges";
import { createPogoModel, soleHeight } from "./pogo/model";
import { blendPogo, mountPogo, stepPogo, type PogoFrame, type PogoInput } from "./pogo/physics";
import { pressPogo, touchView } from "./pogo/rules";
import { picnicSeats, picnicSite } from "./picnic/placement";
import { IDLE_PICNIC, beginPicnic, endPicnic, picnicMotion, stepPicnic } from "./picnic/state";
import { createPlayerList, nearestPlayer } from "./players/player";
import {
  createContacts,
  createProfileHooks,
  createSceneHooks,
  type SceneHooks,
  type Stage,
} from "./perf/hooks";
import { installShadowPatch, markMovers } from "./shadows";
import { signsUrl } from "./signs/data";
import { installStreetSigns } from "./signs/wire";
import { parseStreetLife } from "./street";
import { soundToggles } from "./touch/core";
import { mountTouchControls, type TouchControls } from "./touch/dom";
import { takeAway } from "./takeAway";
import { update as updateTrees } from "./trees";
import { createHealthBar } from "./ui/healthBar";
import { createGauges } from "./ui/gauges";
import "./ui/gauges.css";
import { createJumpNotice } from "./ui/jumpNotice";
import { createMenus } from "./ui/menus";
import { isMinimapToggle, lightJunctions, minimapDefault } from "./ui/minimap";
import { errandButton } from "./ui/missionText";
import { LONG_NOTE_MS, createNotes } from "./ui/notes";
import { showMode } from "./ui/modeLabel";
import { createMuteViews, createSoundLabel } from "./ui/soundLabel";
import { speakersOf } from "./ui/speech";
import { readGauge } from "./ui/speedoGauge";
import { createSpeedometer } from "./ui/speedometer";
import "./ui/speedometer.css";
import { createGuard } from "./guard";
import { optional } from "./guard/files";
import { messageOf } from "./guard/parts";
import { createProgress } from "./guard/progress";
import { inTurns, nextTurn } from "./guard/steps";
import { createMeadowView } from "./views/meadow";
import { openFlash, openTimeOfDay, openView } from "./views/open";
import { createPicture, openContact, openMarks } from "./views/picture";
import { WHOLE, type View } from "./views/view";

/** Height of the camera's look-at point above the player's feet. */
const EYE_HEIGHT = 1.5;
/**
 * Longest frame time that is simulated, in seconds. Walker steps are cheap, so slow
 * frames (software WebGL draws a few per second) still move the player at real speed.
 */
const MAX_FRAME = 0.5;
/** Frames between two steps of the vehicles that are built ahead (src/car/buildAhead.ts). */
const STEP_AHEAD = 15;
/** The player's input while the police hold them (REQ-061) or a door opens (REQ-065). */
const NO_MOVE = { forward: 0, strafe: 0, run: false } as const;

function requireElement(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) {
    throw new Error(`index.html must contain ${selector}`);
  }
  return element;
}

// REQ-106: the keys that the player chose, before the first text names one.
void openKeys(window);
const versionLabel = requireElement("#version");
const progress = createProgress(
  requireElement("#status"),
  matchMedia("(prefers-reduced-motion: reduce)").matches,
);
const modeLabel = requireElement("#mode");
const controlsLabel = requireElement("#controls");
const showControlsLine = createKeyLine(controlsLabel);
// The line of the page gets its key caps before the game has loaded.
showControlsLine(KEY_LINES.page);
const hudLayer = requireElement(".hud");
const sourcesButton = requireElement("#sources-button");
const sourcesContainer = requireElement("#sources");
const helpContainer = requireElement("#help");
const hudHeader = requireElement("header");
const hudDetails = requireElement(".details");
const hudFooter = requireElement("footer");
const notices = requireElement("#notices");
versionLabel.textContent = `v${version.trim()}`;
// REQ-080: each part that the game can do without has a guard of its own; an error of the core
// (walking, driving, the ground, the picture) has none, so that it is seen.
const guard = createGuard(window, console);
// REQ-084: the language of the player; the start below waits for its texts.
const languageReady = startLanguage(window, guard.missing);
// Sound (REQ-019): starts on the first key press or click, before the world has loaded too.
// U or the touch Sound box mutes; the HUD and the box show it and the choice is stored.
// The recorded siren, engine and levers load once the game is ready; without them generated
// sounds play (REQ-051, REQ-042).
const fetchSound = async (file: string, signal?: AbortSignal) => {
  const place = new URL(file, new URL(import.meta.env.BASE_URL, document.baseURI));
  const response = await fetch(place, signal && { signal });
  if (!response.ok) throw new Error(`Could not load ${file} (HTTP ${response.status}).`);
  return response.arrayBuffer();
};
const sirenRecording = createSirenRecording(() => fetchSound(sirenCredit.file));
const carRecordings = createCarRecordings((file) => fetchSound(file));
// The crows (REQ-070) load when the player comes near them.
const crowRecordings = {
  calls: createSirenRecording(() => fetchSound(crowSounds.calls)),
  flock: createSirenRecording(() => fetchSound(crowSounds.flock)),
};
// The words of the driver who smokes (REQ-088) load late, once.
const smokeLine = createRecording(() => fetchSound(smokeCredit.file));
const sounds = browserAudio(
  window,
  {
    ...carAudioOptions(redHatchback),
    siren: sirenRecording,
    car: carRecordings,
    crows: crowRecordings,
    smokeLine,
    warn: (error) => {
      guard.missing(`Some sounds do not load: ${messageOf(error)}`);
    },
  },
  (muted) => muteViews.set(muted),
);
const soundPart = guard.part("sound", {
  off: () => sounds.setOff(true),
  restart() {
    sounds.setOff(false);
    audio = guardSounds();
  },
});
const guardSounds = () =>
  soundPart.wrap(sounds, {
    toggleMute: () => true,
    probe: () => undefined,
    honking: () => false,
  });
let audio = guardSounds();
const muteViews = createMuteViews(audio.muted);
muteViews.add(createSoundLabel(requireElement(".quiet"), audio.muted).set);
// The choices of the options menu (REQ-052). Read gameOptions.current where a choice counts:
// carDamage for the player's car, policeChases before a chase starts (REQ-051).
const gameOptions = createOptions(() => window.localStorage);
// REQ-072: the text size and the FPS box. The text scale comes first, so its size is set before
// other parts of the page measure it after a new window size.
const displayOptions = createDisplayOptions(() => window.localStorage);
const textScale = createTextScale(window, () => displayOptions.current.textSize);
textScale.watch(() => {
  worldText.value = textScale.world;
});
// The layout for fingers has room for other sizes than the one for a keyboard. The other parts
// move only when the size is another one then, and never under a finger that is down.
const forFingers = () => document.body.classList.contains("touch-active");
let fingers = forFingers();
const followLayout = createAfterPress(window, () => {
  if (forFingers() === fingers) return;
  fingers = !fingers;
  const { factor } = textScale;
  textScale.apply();
  if (textScale.factor !== factor) window.dispatchEvent(new Event("resize"));
});
new MutationObserver(() => {
  if (forFingers() !== fingers) followLayout();
}).observe(document.body, { attributeFilter: ["class"] });

async function start() {
  const testBuild = import.meta.env.MODE === "scene-test";
  // The profiling run (tests/perf) splits the frame time with ?profile; off otherwise.
  const profile = new URLSearchParams(location.search).has("profile")
    ? createFrameProfile(() => performance.now())
    : undefined;
  const manual = testBuild && new URLSearchParams(location.search).get("scene") === "1";
  installShadowPatch();
  installLampLight();
  installGrade();
  progress.say(say().loading.world);
  // The stencil buffer keeps tracks from adding up where they cross (REQ-081, src/fx/tyreMarks.ts).
  const renderer = new WebGLRenderer({ antialias: true, stencil: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.domElement.style.touchAction = "none";
  document.body.prepend(renderer.domElement);
  const gl = renderer.getContext() as WebGL2RenderingContext;
  // REQ-080: what is drawn once and then lives only on the graphics card, made again after a loss.
  const remakes: (() => void)[] = [];
  const once = (make: () => void) => {
    remakes.push(make);
    make();
  };
  /** The start is over: a restored picture goes on by itself. */
  let running = false;
  const graphics = guard.watchGraphics({
    canvas: renderer.domElement,
    pause() {
      renderer.setAnimationLoop(null);
      audio.setHidden(true);
    },
    restore: () => remakes.forEach((make) => make()),
    resume() {
      audio.setHidden(document.hidden);
      if (!running) return;
      // The time without a picture is no slow frame.
      fpsMeter.pause(performance.now());
      runAnimation();
    },
  });
  document.addEventListener("visibilitychange", () => {
    if (graphics.lost) audio.setHidden(true);
  });

  const {
    scene,
    sunShadows,
    camera,
    look,
    fx,
    effects,
    resize,
    lookAt,
    fit,
    setFov,
    placeCamera,
    compile,
  } = openView({ page: window, renderer, gl, guard });
  // The picture can also go while the world loads.
  remakes.push(look.restore);
  // REQ-067: the ramps are placed once the streets, the trees and the paths are known.
  const ramps: Ramp[] = [];
  let lampSources: LampSources | undefined = undefined;
  const time = startTime(location.search, displayOptions.current.time);
  const timeOfDay = openTimeOfDay({
    ...{ renderer, guard, load: fetchSound, compile, cover: look.cover },
    lampSources: () => lampSources,
    keep: (chosen) => {
      displayOptions.set("time", chosen);
    },
  });
  const [loaded, letGoOfLight, shade] = await Promise.all([
    loadWorld(
      look.quality,
      guard.missing,
      () => {
        progress.say(say().loading.houses);
      },
      compile,
    ),
    look.lit,
    // REQ-079: the dark contact below what stands and moves. Low quality does without it.
    optional(
      "The contact shade",
      () => (look.quality === "high" ? import("./look/contact") : undefined),
      undefined,
      guard.missing,
    ),
    timeOfDay.set(time.start),
  ]);
  progress.say(say().loading.streets);
  // REQ-073: the long steps from here on are tasks of their own, so that the page can answer.
  await nextTurn();
  const world = rampWorld(loaded, ramps);
  // REQ-050: the shops load beside the rest. Scene mode has no missions.
  const shops = manual
    ? Promise.resolve([])
    : loadShops(world.files, world.manifestUrl, world.fetchFile, guard.missing);
  once(() => world.bakeTreeImpostors(renderer));
  remakes.push(() => world.look?.restore(), sunShadows.refresh);
  // Setup renders (sky light, impostors) are not frames; see renderer.compile below.
  renderer.info.reset();
  scene.add(world.group);
  const { streetLife } = world;
  // Reuse the browser's cached street data for matching barriers and post footprints.
  const streetFile = world.files.streetlife;
  const streetData =
    streetLife && typeof streetFile === "string"
      ? await world
          .fetchFile(new URL(streetFile, world.manifestUrl), { cache: "force-cache" })
          .then(async (file) => parseStreetLife(await file.json(), manual))
          .catch(() => undefined)
      : undefined;
  const soft = openSoftGround({ world, ramps, missing: guard.missing });
  const { panelDebris, scrape, stunts } = openMarks({
    ...{ scenes: manual, scene, fx, heightAt: world.heightAt, softAt: soft.at },
    eye: camera.position,
  });
  const flash = openFlash(document, streetLife);
  // The clock of the browser, which goes on without a picture; a scene turns its own by hand.
  const notes = createNotes(notices, () => (manual ? streetNow : performance.now()));
  const jumpNotice = createJumpNotice((text) => notes.show("jump", text));
  let streetSeconds = 0;
  let streetNow = 0;
  const streets = await installStreetSigns({
    scene,
    camera,
    heightAt: world.heightAt,
    anchor: requireElement(".details"),
    url: signsUrl(world.files, world.manifestUrl),
    fetchFile: world.fetchFile,
    warn: guard.missing,
    anisotropy: renderer.capabilities.getMaxAnisotropy(),
  });
  await nextTurn();
  const town = openStreets({ scene, world, streetData, signs: streets, fx, guard });
  const { street: streetObjects, posts, breakables, pieces, barkMissing } = town;
  const { contact, part: contactPart } = openContact({
    ...{ shade, guard, scene, world, street: streetObjects },
  });
  const meadow = createMeadowView({
    ...{ scenes: manual, quality: look.quality, world, ramps, goals: streetObjects.goals },
    ...{ figure: () => character.group, compile, scene, guard, remakes },
  });
  // The red car waits at its spawn; it keeps its pose while the player walks. Crashes cost
  // health; at 0 % it explodes, and after the wreck has burnt out a new car stands here.
  const [carX, , carZ, carHeading] = world.carSpawn;
  const carSpawn: CarPose = { x: carX, z: carZ, heading: carHeading };
  const healthBar = createHealthBar(hudHeader);
  const contacts = manual ? createContacts() : undefined;
  /** Where the player is now, and whether they walk, drive or fly (REQ-057). */
  const playerNow = () =>
    playerPlace({
      ground: play.mode.ground,
      walker: play.walker,
      car: play.car,
      pogo: play.pogo,
      seated: play.picnic.phase === "sitting",
      inside: porch?.house !== undefined,
      plane: play.flight?.plane,
      // Thrown back from the edge of the map the figure is as far from everybody (REQ-102).
      chute: play.chute ?? play.toss?.figure,
      groundAt: world.heightAt,
    });
  /** The same as drawn between two steps, for the sun, the traffic area and the map. */
  const playerDrawn = () =>
    play.flight?.pose ?? (playerNow().state === "car" ? play.car : walkerFrame);
  const earDistance = (x: number, z: number) => {
    const ear = playerEar(playerNow());
    return Math.hypot(x - ear.x, z - ear.z, ear.height);
  };
  // REQ-078: the horns of the traffic, and that of the own car when it has come (REQ-071).
  const hornEar = () => {
    const player = playerNow();
    const [rightX, , rightZ] = camera.matrixWorld.elements;
    const pace = player.state === "car" ? Math.abs(play.car.speed) : 0;
    const [x, z] = travelOf(play.car);
    return { ...playerEar(player), rightX, rightZ, vx: pace * x, vz: pace * z };
  };
  const honk = (from: HonkingCar) =>
    audio.honk(honkGain(earDistance(from.x, from.z)), from, hornEar());
  const crowd = await openCrowd({
    ...{ scenes: manual, page: window, scene, camera, guard, world, streets: town, streetData },
    ...{ signs: streets, shops, quality: look.quality, profile, ramps, compile },
    ...{ effects, scrape, panelDebris, contact, sunShadows, notices, earDistance, honk },
    get audio() {
      return audio;
    },
    solids: () => solids,
  });
  const { breaking, lanes, junctions, postScene, npcs, sight, otherShapes } = crowd;
  const { squad, policeModel, policeBanner, arrestStage } = crowd;
  const hornPlace = hornPlaces(
    npcs.part,
    (id) => npcs.now?.simulation.carAt(id),
    () => play.car,
  );
  const touchShown = () => document.body.classList.contains("touch-active");
  // REQ-050: timed errands, signs at the shops and the paint shop. The signs and the hidden marker
  // are in the scene before the shaders are compiled.
  const errandPart = guard.part("errands", {
    off() {
      missions?.remove();
      missions = undefined;
    },
    restart: () => {
      missions = makeMissions();
    },
  });
  const places = await shops;
  const makeMissions = () =>
    lanes &&
    installMissions({
      places,
      lanes: lanes.lanes,
      home: { x: world.spawn[0], z: world.spawn[2] },
      heightAt: world.heightAt,
      inHouse: world.collider.insideFootprint,
      houses: world.solids.houses,
      people: npcs.walkers,
      storage: () => window.localStorage,
      scene,
      header: hudHeader,
      canvas: document.createElement("canvas"),
      anisotropy: renderer.capabilities.getMaxAnisotropy(),
      touch: touchShown,
    });
  let missions = errandPart.run(makeMissions, undefined);
  await nextTurn();
  // REQ-058: the chosen vehicle; its model is the only one in the scene.
  const garage = await openGarage({
    ...{ scenes: manual, page: window, guard, compile },
    ...{ storage: () => window.localStorage, audio: () => audio },
  });
  await nextTurn();
  const ownVehicle = () => ({ car: play.car, spec: play.vehicle.spec });
  /** Everything solid beside the map; name the kinds that do not count (src/game/bodies.ts). */
  const bodiesNow = createBodies({
    traffic: npcs.cars,
    wrecks: () => npcs.of((people) => people.simulation.wreckBoxes()),
    vehicle: ownVehicle,
    parked: breakables.standingCars,
    police: () => police.patrol?.boxes ?? [],
    people: npcs.everybody,
    walker: () => play.walker,
    picnic: () => play.picnic,
  });
  const { collider } = world;
  const { contains } = world.area;
  const { fencesNear, railings } = breakables;
  /** Where the player can be put on foot: never into a fence or behind one (CR-09). */
  const footing = createFooting({ collider, contains, fencesNear, railings });
  const { canStand, canReach } = footing;
  const walkerWorld = createWalkerWorld({
    ...{ collider, contains, fencesNear },
    heightAt: world.heightAt,
    vehicle: ownVehicle,
    bodiesNow,
    observe: contacts?.player,
  });
  const [spawnX, , spawnZ, heading] = world.spawn;
  // A stored tank is so long, and a bicycle so short, that the player starts beside it.
  const [place, { spec: first }] = [{ x: spawnX, z: spawnZ }, garage.first];
  const start = stepAside(place, carSpawn, first, RADIUS, canReach(carSpawn), ENTER_DISTANCE);
  const newcomer = spawnWalker(start?.x ?? spawnX, start?.z ?? spawnZ, heading, walkerWorld);
  // The parts above read it from their first step on, which comes later.
  const play = createPlay({
    ...{ session: newCarSession(carSpawn), vehicle: garage.first, mode: START_MODE },
    ...{ walker: newcomer, previousWalker: newcomer, picnic: IDLE_PICNIC },
    orbit: { yaw: heading, pitch: 0.35, distance: 6 },
    ...{ pogo: undefined, previousPogo: undefined, chute: undefined, flight: undefined },
    chase: undefined,
  });
  const fpsMeter = createFpsMeter();
  let fps: FpsReading | undefined;
  // REQ-072: as the maps, the box is not in the reference pictures of the scenes.
  const fpsBox = manual ? undefined : createFpsBox(hudLayer);
  fpsBox?.setSize(displayOptions.current.fpsBox);
  // The time that the page was hidden is no slow frame.
  document.addEventListener("visibilitychange", () => fpsMeter.pause(performance.now()));
  const walkerFrame = blendWalker(play.walker, play.walker, 0);
  /** Puts the walker on their feet at a place, or at the height `y` in the air. */
  function placeWalker(spot: { x: number; z: number }, heading: number, y?: number) {
    play.walker = play.previousWalker = standWalker(spot, heading, walkerWorld, walkerFrame, y);
  }
  /** How far the smoothed ground of the gait lies above the drawn one (m). */
  let figureRaise = 0;
  const character = createCharacter();
  markMovers(character.group);
  scene.add(character.group);
  const allCats = createCats(scene, world.collider, world.heightAt, MAX_FRAME);
  const catPart = guard.part("cats", { off: () => (allCats.group.visible = false) });
  const cats = catPart.wrap(allCats, {
    state: () => [undefined, undefined],
    picnicState: () => [undefined, undefined],
  });
  markMovers(cats.group);
  const picnicModel = createPicnicModel();
  markMovers(picnicModel.group);
  picnicModel.group.visible = false;
  scene.add(picnicModel.group);
  // The pogo stick (REQ-047): on it while pogo is set. The walker keeps its place in step.
  const stick = createPogoModel();
  markMovers(stick.group);
  stick.group.visible = false;
  scene.add(stick.group);
  const pogoFrame: PogoFrame = { x: 0, y: 0, z: 0, heading: 0, spring: 0 };
  // REQ-088: it crushes the hedge on which it lands, and whoever sees it complains.
  const crushHedge = createHedgeCrusher({
    ...{ street: streetObjects, grid: () => breakables.grid, breaks: breaking.breaks },
    harm: (broken) => npcs.now?.harm(broken),
  });
  // The toy airplane (REQ-057): in the air while flight is set. Fly mode without it is a camera
  // that stands still (?view, ?profile and the scenes of the tests).
  const planeModel = createPlaneModel();
  markMovers(planeModel.group);
  planeModel.group.visible = false;
  scene.add(planeModel.group);
  // REQ-071: out of the airplane high up the figure comes down with a small parachute.
  const chuteModel = createChuteModel();
  markMovers(chuteModel.group);
  chuteModel.group.visible = false;
  scene.add(chuteModel.group);
  // The vehicle stays last: three.js picks the shadow shaders by the order of the objects, and a
  // vehicle before the police car would compile one more when the police car first shows.
  scene.add(garage.group);
  const solids = createSolids({ ...world.solids, groundAt: world.heightAt });
  // What the parts of the game with files of their own share.
  const host = {
    ...{
      guard,
      play,
      npcs,
      world,
      solids,
      bodiesNow,
      footing,
      gameOptions,
      camera,
      effects,
      sight,
    },
    get audio() {
      return audio;
    },
    ...{ player: playerNow, figure: character.group, knock: postScene.knock },
    ...{ dismount, placeWalker, setMode },
    level: (x: number, z: number) => honkGain(earDistance(x, z)),
    watch(view: SceneCamera) {
      setFov(CHASE_BASE_FOV);
      placeCamera(view);
    },
  };
  const police = createPoliceScene(host, {
    ...{ squad, model: policeModel, stage: arrestStage, banner: policeBanner },
  });
  /** REQ-105: the tank garage loads late; until then it has no door and no lamp. */
  const tankGarage: GarageHost = {
    stand: (box) => breakables.standVehicle(box),
    arrive: (vehicle, pose) => {
      taking.arrive(vehicle, pose);
    },
    ...{ desk: undefined, lamp: undefined },
  };
  lampSources = lampsOf({
    ...{ heightAt: world.heightAt, streetLife, tankGarage, npcs, policeModel, police, play },
    left: () => taking.left,
  });
  const home = { x: spawnX, z: spawnZ };
  const air = createPlaneScene(host, {
    ...{ model: planeModel, chute: chuteModel, canStand, canReach, home },
    ...{ leavePogo, mountPogo: ontoPogo },
    refuses: () => police.busy || thrown() || porch?.refuse(),
    stepErrands: () => {
      stepMissions();
    },
  });
  /** The player or their vehicle flies back from the edge of the map (REQ-102). */
  function thrown() {
    return play.toss?.vehicle !== undefined || play.toss?.figure !== undefined;
  }
  /** Off the stick without a step: the caller places the walker. */
  function leavePogo() {
    play.pogo = undefined;
    play.previousPogo = undefined;
  }
  /** Where the player sits or stands: it decides what a key does. */
  const seat = () => seatOf(playerNow().state, play.vehicle.spec.id);
  const actions = createActions({ seat, held: () => police.holds });
  // Touch controls (REQ-015): the stick walks and steers, a drag on the right looks, a pinch zooms.
  const { pressed: keys, touched: touch } = actions;
  // REQ-071: a short tap of S on foot, or the touch button, calls the car. Scene mode has no call.
  const call = createCarCall(
    { ...host, actions },
    {
      ...{ graph: manual ? undefined : lanes, police, honk, notes },
      grid: () => breakables.grid,
      house: () => porch?.house !== undefined,
      place: (seconds) => {
        driving.place(seconds);
      },
    },
  );
  // Asked in each picture, so there is one list for all of them.
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const driving = createDriving(host, {
    ...{ page: window, police, posts: postScene, breakables, breaking, streetLife, otherShapes },
    ...{ panelDebris, scrape, stunts, effectsPart: fx.part, jumpNotice, notes, home },
    canStand: (x, z) => canReach(play.car)(x, z),
    ...{ policeModel, carSpawn, keys, touch, profile, setFov, placeCamera },
    readSoftGround: soft.read,
    call,
    calm: () => calm.matches,
    observe: contacts?.car,
    showKeys: showControls,
    now: () => streetNow,
    stepErrands: () => {
      stepMissions();
    },
  });
  const carEvents = driving.events;
  driving.place(0);
  /** REQ-103: a red car, a buggy or a school bus of the traffic in the hands of the player. */
  const takenMenu = createTakenMenu({
    page: window,
    // The sound of now: after an error the guard makes a new one.
    sound: (sound) => {
      audio.ride(sound);
    },
  });
  // REQ-098: the cars of the street. In the scenes of the tests F only gets in as before.
  const taking = createTakeCar(host, {
    makeOfMenu: (car) => takenMenu.make(car),
    ...{ on: !manual, group: garage.group, police, breakables, streetLife, otherShapes, carSpawn },
    porch: () => porch,
    cancelCall: () => {
      call.cancel();
    },
    placeCar: () => {
      driving.place(0);
    },
    getIn() {
      air.stand();
      leavePogo();
      setMode({ ground: "car", flying: false });
    },
  });
  const changeVehicle = createVehicleChange(host, {
    ...{ garage, police, breakables, breaking },
    canStand: (x, z) => canReach(play.walker)(x, z),
    cancelCall: () => {
      call.cancel();
    },
    ...{ resetCar: driving.reset, placeCar: driving.place },
    applySession: carEvents.apply,
    changed() {
      showPlayer();
      showControls();
      call.bring();
    },
  });

  // REQ-065: the houses behind the doors. Their code loads when the first door is near. Scene mode
  // has none, so its reference pictures stay the same.
  const houseWalls = world.look?.buildings ?? [];
  const housePart = guard.part("houses", {
    // The player stands in front of the door again.
    off() {
      porch?.eject();
      // An error in the middle of a picture leaves the target of a shadow map.
      renderer.setRenderTarget(null);
    },
    restart: () => undefined,
  });
  const porch = manual
    ? undefined
    : createPorch({
        doors: createDoorIndex(houseWalls.flatMap(readDoors)),
        load: async () => {
          const { openHouses } = await import("./inside/open");
          const tags = world.files.buildingAppearance;
          const open = await openHouses({
            meshes: houseWalls,
            places: shops,
            appearance: tags ? new URL(tags as string, world.manifestUrl) : undefined,
            fetchFile: world.fetchFile,
            inHouse: world.collider.insideFootprint,
            player: character,
            onStep: (speed) =>
              audio.footstep("indoor", stepIntensity(speed, WALK_SPEED, RUN_SPEED)),
            createCanvas: () => document.createElement("canvas"),
          });
          return (door) => {
            if (!housePart.on) throw new Error("the houses are off");
            const house = open(door);
            const work: Pick<House, "step" | "update" | "draw"> = {
              step: (...now) => house.step(...now),
              update: (...now) => house.update(...now),
              draw: (...now) => house.draw(...now),
            };
            return { ...house, ...housePart.wrap(work, {}) };
          };
        },
        sound: () => audio.houseDoor(),
        entered(_, { heading }) {
          play.orbit = { ...play.orbit, yaw: heading, pitch: 0.18 };
          showControls();
        },
        left: leaveHouse,
        now: () => performance.now(),
        warn: (error) => guard.missing(`A house has a problem: ${messageOf(error)}`),
      });
  const porchView = porch && createPorchView(document.body, notes.door);
  /** Out of the door to the place in front of it, or beside a car or a person that stands there. */
  function leaveHouse({ heading }: { readonly heading: number }) {
    placeWalker(stepOut(play.walker, bodiesNow, footing), heading + Math.PI);
    play.orbit = { ...play.orbit, yaw: heading + Math.PI, pitch: 0.35 };
    showControls();
  }
  // REQ-070: the crows of the sports ground. Their code and sounds load within 250 m of it. Scene
  // mode has none, so its reference pictures stay the same.
  const pitches = readPitches(streetObjects.goals, world.sportsMiddle);
  const hearCrows = createCrowHearing();
  const crowPart = guard.part("crows", {
    off() {
      closeYard();
      yard = undefined;
      audio.crows(undefined);
    },
    restart: () => {
      yard = makeYard();
    },
  });
  let closeYard: () => void = () => undefined;
  const makeYard = () => {
    const made = createYard({
      pitches,
      load: async () => {
        const { openCrows } = await import("./crows/open");
        const crows = await openCrows({
          street: streetObjects,
          trees: world.trees,
          pitches,
          groundAt: world.heightAt,
          solids,
          breaks: () => breakables.breaks,
          leans: breakables.leans,
          compile: (group) => renderer.compileAsync(group, camera, scene),
          scene,
        });
        crowRecordings.calls.load();
        crowRecordings.flock.load();
        return crows;
      },
      warn: (error) => guard.missing(`The crows do not load: ${messageOf(error)}`),
      free: ({ group }) => takeAway(group),
    });
    // While the part is off, the guard answers in place of its yard.
    closeYard = () => {
      made.close();
    };
    return crowPart.wrap(made, { press: () => false, pose: (gait) => gait, takeCalls: () => [] });
  };
  let yard = manual ? undefined : makeYard();
  let startRender: GameView["startRender"];
  // The scene-test build fills this in; it stays undefined in the production build.
  let sceneHook: SceneHooks | undefined;

  /** What the errands show in this picture. */
  let errands: ReturnType<MissionGame["frame"]> | undefined;
  const pointer = createPointer(renderer.domElement, play);
  const touchControls: TouchControls = mountTouchControls(
    document.body,
    {
      move(vector) {
        touch.stick = vector;
        if (vector.x !== 0 || vector.y !== 0) play.picnic = endPicnic(play.picnic);
      },
      look: pointer.look,
      rest: pointer.rest,
      zoom: pointer.zoom,
      button: (button, down) => actions.touch(button, down),
      sound(on) {
        if (soundToggles(on, audio.muted)) audio.toggleMute();
        audio.unlock();
      },
      help: () => menus.openHelp(),
      options: () => menus.openOptions(),
      vehicles: () => menus.openVehicles(),
    },
    {
      // In the top corner of a low screen the FPS box is in the way of the buttons (fpsBox.css).
      hud: () => {
        const corner = document.querySelector("#fps");
        return corner && getComputedStyle(corner).getPropertyValue("--fps-corner")
          ? [hudHeader, corner]
          : [hudHeader];
      },
      dial: () => document.querySelector("#speedometer"),
      foot: () => hudFooter,
    },
  );
  muteViews.add((muted) => touchControls.setMuted(muted));
  // REQ-079: the first keys of each state. The scenes have none: no key works there.
  const keyHint = manual
    ? undefined
    : createKeyHint(hudFooter, { storage: () => window.localStorage, touch: touchShown });
  /** Shows the touch buttons and the key help of the mode, and of the pogo stick on foot. */
  function showControls() {
    const view = currentMode(play.mode);
    const indoors = porch?.phase === "inside";
    showButtons();
    showControlsLine(
      indoors ? KEY_LINES.inside : keysOf(view, play.pogo !== undefined, play.vehicle.spec.id),
    );
    keyHint?.mode(indoors || play.pogo ? undefined : view);
  }
  onLanguage(() => {
    showControls();
  });
  function setMode(next: typeof play.mode) {
    // On foot and in the air the vehicle of the player is the own one again (REQ-101).
    if (next.ground === "walk") taking.giveBack();
    const same = next === play.mode;
    play.mode = next;
    showControls();
    if (same) return;
    const view = currentMode(play.mode);
    if (view !== "walk") play.picnic = endPicnic(play.picnic);
    air.show(view);
    showPlayer();
    play.chase = undefined;
  }
  /** The engine runs, and the figure shows, as the seat of the player asks for. */
  function showPlayer() {
    audio.setMode(soundMode(playerNow(), play.vehicle.spec));
    character.group.visible = figureOut(play);
  }
  /** E or the touch Errand button (REQ-050). In the arrest scene no such button does anything. */
  function pressErrand() {
    if (!police.busy) errandPart.run(() => missions?.press(), undefined);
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
    if (police.busy || play.chute || thrown()) return;
    if (porch?.refuse()) return;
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
  function ontoPogo() {
    play.pogo = mountPogo(play.walker, walkerWorld);
    play.previousPogo = play.pogo;
    showControls();
  }
  function togglePicnic() {
    if (police.busy || play.chute || thrown()) return;
    if (porch?.refuse()) return;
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
      for (const key of keys) {
        if (isMoveKey(key)) keys.delete(key);
      }
      touch.stick = { x: 0, y: 0 };
      placeWalker(play.walker, play.picnic.site.yaw);
    }
  }

  // The work of each key and of its touch button (src/game/actionTable.ts).
  actions.give("fly", { press: () => air.toggle() });
  actions.give("picnic", { press: togglePicnic });
  actions.give("pogo", { press: togglePogo });
  actions.give("enter", {
    press: useCar,
    button: (button) => button !== "enterCar" || play.session.wreck === undefined || taking.offers,
    text: (button) => (button === "enterCar" ? taking.text : undefined),
  });
  actions.give("paint", {
    press: () => menus.openPaint(),
    button: () => errands?.workshop !== undefined,
  });
  // A key has the one rule of src/inside/doorKey.ts; a finger has a button for each (REQ-065, REQ-070).
  actions.give("use", {
    press(button) {
      // At a start line and in a race the race comes first (REQ-099).
      const raced = (!button || button === "race") && play.race?.press();
      if (raced || button === "race") return;
      const { desk } = tankGarage;
      const waits = errandWaits(missions?.state);
      if (button === "door") {
        if (!porch?.press()) desk?.press();
      } else if (button === "feed") yard?.press(false);
      // The door of the tank garage comes after that of a house and after an errand (REQ-105).
      else if (button || !(porch?.press() || (!waits && desk?.press()) || yard?.press(waits)))
        pressErrand();
    },
    button(button) {
      if (button === "door") return porch?.side !== undefined || tankGarage.desk?.offers() === true;
      if (button === "feed") return yard?.feeds === true;
      if (button === "race") return play.race?.offer !== undefined;
      return errands !== undefined && errandButton(errands) !== undefined;
    },
    text(button) {
      if (button === "race") return play.race?.offer === "stop" ? STOP_RACE : undefined;
      if (button === "door") return tankGarage.desk?.offers() ? OPEN_GARAGE : undefined;
      return button === "errand" && errands && errandButton(errands) === "stop"
        ? STOP_ERRAND
        : undefined;
    },
  });

  showControls();
  // ?view=x,y,z,tx,ty,tz starts in fly mode at a fixed camera (screenshots, src/look/view.ts).
  const fixedView = parseView(location.search);
  if (fixedView) {
    setMode(pressFly(play.mode));
    const [x, y, z] = fixedView.position;
    const [tx, ty, tz] = fixedView.target;
    placeCamera({ eye: { x, y, z }, target: { x: tx, y: ty, z: tz } });
  }

  // F or Enter: get in within 4 m of the car; get out beside the driver door. A moving car
  // then brakes to a stop by itself (see the walk branch of the frame loop).
  function useCar() {
    if (police.busy || play.chute || thrown()) return;
    if (porch?.refuse()) return;
    if (play.mode.ground === "walk") {
      if (taking.press()) return;
      // A wreck cannot be driven. Getting in leaves the pogo stick behind (REQ-047).
      const next = pressUse(
        play.mode,
        canEnterCar(play.walker, play.car, play.vehicle.spec) && play.session.wreck === undefined,
        false,
      );
      if (next !== play.mode) {
        air.stand();
        leavePogo();
      }
      setMode(next);
      return;
    }
    const spot = play.car.flight
      ? undefined
      : exitPlacement(play.car, RADIUS, canReach(play.car), play.vehicle.spec);
    const next = pressUse(play.mode, false, spot !== undefined);
    if (spot && next !== play.mode) {
      placeWalker(spot, play.car.heading);
      play.orbit = { ...play.orbit, yaw: play.car.heading };
    }
    setMode(next);
  }

  window.addEventListener("traffic-crash", ({ detail }) => {
    carEvents.hitTraffic(detail);
  });

  function letGo() {
    actions.clear();
    pointer.stop();
    touchControls.release();
  }
  const menus = createMenus({
    page: window,
    containers: { help: helpContainer, sources: sourcesContainer },
    ...{
      sourcesButton,
      header: hudHeader,
      anchor: hudDetails,
      part: guard.part,
      missing: guard.missing,
    },
    dialogs: () => ({
      version: version.trim(),
      options: {
        options: gameOptions.current,
        onChange(name, on) {
          gameOptions.set(name, on);
        },
        display: {
          current: displayOptions.current,
          onChange(name, value) {
            displayOptions.set(name, value);
            fpsBox?.setSize(displayOptions.current.fpsBox);
            // As for a new window size: the text scale sets the root, and the parts move.
            window.dispatchEvent(new Event("resize"));
          },
          watchNote: (show) => textScale.watch(() => show(textScale.note())),
        },
        ...(time.menu && { time: { now: timeOfDay.now, set: timeOfDay.choose } }),
      },
      vehicles: VEHICLES,
      // A taken car (REQ-098) is none of the menu, and its paint is its own.
      chosen: () => ofMenu(play)?.spec.id ?? "",
      colour: () =>
        play.vehicle.spec.taken === undefined
          ? (garage.carPaint.of(play.vehicle.spec)?.id ?? "")
          : "",
      colours: CAR_COLOURS,
      onVehicle: changeVehicle,
      onColour(id) {
        // The own vehicle keeps its paint while the player rides a borrowed bicycle (REQ-101).
        if (play.parked) play.vehicle.paint((colourOf(id) ?? FIRST_COLOUR).hex);
        else garage.colour(play.vehicle, id);
      },
      decal: () => play.vehicle.wear.decals.shown,
      onDecal(id) {
        const own = ofMenu(play);
        if (own) garage.decal(own, id);
      },
      finish: () => garage.finish(play.vehicle),
      attribution: world.attribution,
    }),
    letGo,
    mayChangeVehicle: () => !thrown() && !porch?.refuse(),
    atWorkshop: () => missions?.state.workshop !== undefined,
    hint: (text) => notes.show("call", text),
    maps:
      world.roads && lanes && !manual
        ? {
            roads: world.roads,
            lights: lightJunctions(streetData?.signals ?? [], junctions?.junctionOfSignal ?? []),
            pixelRatio: () => devicePixelRatio,
            textScale: () => textScale.factor,
            shown: minimapDefault(location.search, matchMedia("(any-pointer: fine)").matches),
            bounds: world.area.bounds,
            clamp: (x, z) => world.area.clampFlyTarget(x, z, 0),
            inHouse: world.collider.insideFootprint,
            houses: world.outlines,
            graph: lanes,
            streets: streets.lines,
            places,
            stops: streetData?.busStops ?? [],
            garages: [GARAGE],
            calm: () => matchMedia("(prefers-reduced-motion: reduce)").matches,
            now: () => performance.now(),
          }
        : undefined,
  });
  /** REQ-062: on foot the view is up, as on the screen; the walker turns with every step. */
  const mapUp = () =>
    play.flight?.pose.heading ?? (playerNow().state === "car" ? play.car.heading : play.orbit.yaw);
  // The speedometer (REQ-064). As the minimap, it is not in the reference pictures of the scenes
  // and not in the profiling run.
  const dialPart = guard.part("speedometer", {
    off() {
      document.querySelector("#speedometer")?.remove();
      document.querySelector("#gauges")?.remove();
      document.body.classList.remove("speedometer-shown");
      speedometer = undefined;
    },
  });
  const gauges = createGauges(document);
  let speedometer =
    manual || profile
      ? undefined
      : createSpeedometer(
          document,
          () => window.localStorage,
          () => textScale.factor,
          gauges.count,
        );
  /** What the speedometer has not seen yet: simulated seconds and driven metres. */
  const undialed = { seconds: 0, driven: 0 };

  // Enter and Space press a focused button only after Tab; any other game key ends that.
  let navigating = false;
  const onControl = (event: KeyboardEvent) =>
    event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement;
  window.addEventListener("keydown", (event) => {
    if (menus.key(event)) return;
    // Esc closes the result of a race (REQ-099).
    if (event.code === "Escape" && play.race?.close()) return;
    // Esc closes the result of an errand while no dialog is open (REQ-050).
    if (event.code === "Escape" && errandPart.run(() => missions?.closeResult(), false)) return;
    if (isMinimapToggle(event)) {
      menus.toggleMinimap();
      return;
    }
    const route = routeKey(navigating, event.code, onControl(event));
    navigating = route.navigating;
    if (route.toPage) return;
    if (!isGameKey(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    // A key that would walk ends the picnic; S calls no car then, and no repeat of a key walks.
    const picnic = isMoveKey(event.code) && play.picnic.phase !== "idle";
    if (picnic && event.repeat) return;
    actions.down(event.code, event.repeat, typing(event.target) ? undefined : event.timeStamp);
    if (picnic) play.picnic = endPicnic(play.picnic);
  });
  window.addEventListener("keyup", (event) => {
    actions.up(event.code, event.timeStamp);
    // A button can also be pressed by the Space keyup; keep it for the handbrake.
    if (!menus.open && !navigating && event.code === "Space" && onControl(event)) {
      event.preventDefault();
    }
  });
  window.addEventListener("blur", () => {
    actions.clear();
    pointer.stop();
  });

  // A slow GPU (software WebGL in CI) shows fewer frames instead of falling seconds behind the
  // input.
  const inFlight = createFramesInFlight(gl);
  // REQ-091: the crowd grows while there is time for it (src/npc/governor.ts).
  const computer: Computer = {
    ...{ quality: look.quality, gl, begin: () => undefined, end: () => undefined, share: 1 },
    smooth: () => gameOptions.current.smoothPicture,
    rests: () => menus.open || police.asks || late.left > 0,
  };

  /** One fixed step of the missions (REQ-050), with the pose of the player in that step. */
  const stepMissions = () => {
    // An errand waits while a race runs (REQ-099).
    if (play.race?.running) return;
    errandPart.run(() => missions && playMissions(missions), undefined);
  };
  function playMissions(missions: MissionGame) {
    const { state, x, z, speed } = playerNow();
    // Under the parachute and thrown through the air nobody reaches a checkpoint.
    const at = state === "chute" || thrown() ? "fly" : currentMode(play.mode);
    const place = porch?.house
      ? errandPlace(porch.house.facts.place, missions.state.target, { x, z })
      : { mode: at, x, z };
    missions.step({ ...place, pogo: state === "pogo", speed });
  }

  /**
   * Fixed steps on the pogo stick (REQ-047): a boing at each takeoff. The walker keeps the
   * stick's place, heading and ground speed, so the car, the cats, the traffic and the streets
   * see the player there; it walks on from there after getting off.
   */
  function bounce({ steps, rest }: Moment, input: PogoInput) {
    if (!play.pogo) return;
    for (let step = 0; step < steps; step++) {
      play.previousPogo = play.pogo;
      play.pogo = stepPogo(play.pogo, input, play.orbit.yaw, walkerWorld);
      if (play.pogo.bounces > play.previousPogo.bounces) audio.boing(play.pogo.lastJump);
      crushHedge(play.previousPogo, play.pogo);
      stepMissions();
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
  }

  /** Puts the stick under the figure and the figure on its pegs; hidden off the stick. */
  function placeStick() {
    stick.group.visible = play.pogo !== undefined && figureOut(play);
    if (!play.pogo) return;
    character.group.position.y = pogoFrame.y + soleHeight(pogoFrame.spring);
    stick.group.position.set(pogoFrame.x, pogoFrame.y, pogoFrame.z);
    stick.group.rotation.y = pogoFrame.heading;
    stick.update(pogoFrame.spring);
  }

  /** The player walks in a house (REQ-065). */
  function walkInside(
    house: NonNullable<NonNullable<typeof porch>["house"]>,
    { seconds, steps, rest }: Moment,
  ) {
    const yaw = play.orbit.yaw - house.facts.heading;
    for (let step = 0; step < steps; step++) {
      stepMissions();
      house.step(wish, yaw);
    }
    house.update({ ...play.orbit, yaw }, rest / STEP, seconds);
  }

  /** The crows (REQ-070), once per frame, after everybody they look at. */
  function playCrows({ steps, rest }: Moment) {
    const crows = yard;
    if (!crows) return;
    crows.look(focus, strolls ? play.walker : undefined);
    const player = playerNow();
    if (crows.distance !== undefined) {
      const around = {
        player,
        cars: bodiesNow({ without: ["parked", "people", "walker", "picnic"] }),
        plane: play.flight?.plane,
        people: npcs.walkers(),
        cats: cats.state(),
      };
      for (let step = 0; step < steps; step++) crows.step(STEP, walkerFrame, around);
      crows.show(rest);
    }
    const [rightX, , rightZ] = camera.matrixWorld.elements;
    audio.crows(
      hearCrows(crows.takeCalls(), crows.distance, { ...playerEar(player), rightX, rightZ }),
    );
  }

  // What one part of a picture leaves for a later one; the order is in src/game/frame.ts.
  /** Where the player wants to go; nowhere while the police hold them or a door opens. */
  let wish: MoveInput = NO_MOVE;
  /** The player walks about freely, so doors and crows take notice of them. */
  let strolls = false;
  let tea = picnicMotion(play.picnic);
  /** The steps of this picture that the picnic took from the walker. */
  let picnicSteps = 0;
  /** Whom the traffic and the people see in the arrest scene. */
  let cast: ReturnType<typeof police.show> = [];
  /** The place that the sun, the crows and the people follow. */
  let focus: { x: number; z: number } = play.walker;

  function stepTea({ steps }: Moment) {
    if (wish.forward !== 0 || wish.strafe !== 0) play.picnic = endPicnic(play.picnic);
    picnicSteps = 0;
    for (let step = 0; step < steps && play.picnic.phase !== "idle"; step++) {
      const next = stepPicnic(play.picnic);
      play.picnic = next.state;
      if (next.sound) audio.picnic(next.sound);
      picnicSteps++;
    }
    tea = picnicMotion(play.picnic);
    picnicModel.group.visible = play.picnic.phase !== "idle" && tea.deploy > 0;
    if (play.picnic.phase !== "idle") picnicModel.update(play.picnic.site, tea.deploy, tea.pour);
  }

  /** REQ-102: the figure flies back from the edge of the map, with the pogo stick if it is on it. */
  function flyBack(thrown: Pick<Toss["figure"] & object, "step">, { steps, rest }: Moment) {
    for (let step = 0; step < steps; step++) {
      thrown.step();
      stepMissions();
    }
    blendWalker(play.previousWalker, play.walker, rest / STEP, walkerFrame);
    if (play.pogo) blendPogo(play.previousPogo ?? play.pogo, play.pogo, rest / STEP, pogoFrame);
  }

  /** The player on foot, on the pogo stick or under the parachute, with the camera around them. */
  function walk(now: Moment) {
    const { steps, rest } = now;
    setFov(CHASE_BASE_FOV);
    const toss = play.toss?.figure;
    // Of a landing with the parachute only the canopy goes on.
    if (toss) air.stand();
    if (air.glide(steps, wish)) {
      // Under the parachute and while it lands, the errands go on with it.
    } else if (toss) {
      flyBack(toss, now);
    } else if (play.pogo) {
      bounce(now, { ...wish, jump: jumpHeld(keys, touch) });
    } else {
      for (let step = 0; step < steps; step++) {
        stepMissions();
        if (step < picnicSteps) continue;
        play.previousWalker = play.walker;
        play.walker = stepWalker(play.walker, wish, play.orbit.yaw, walkerWorld);
        for (const foot of landings(play.previousWalker.stride, play.walker.stride, play.walker)) {
          audio.footstep(
            groundSurface(world.roads?.surfaceAt(foot.x, foot.z)),
            stepIntensity(play.walker.speed, WALK_SPEED, RUN_SPEED),
          );
        }
      }
      blendWalker(play.previousWalker, play.walker, rest / STEP, walkerFrame);
    }
    // Sample at the drawn position so interpolation does not float across a kerb. Under the
    // parachute the figure hangs at its own height.
    if (!toss) walkerFrame.y = play.chute?.y ?? world.heightAt(walkerFrame.x, walkerFrame.z);
    // The gait stands the figure on its own smoothed ground (REQ-043); the feet keep to it.
    figureRaise = play.pogo || play.chute || toss ? 0 : walkerFrame.figureY - walkerFrame.y;
    raisePose(walkerFrame.pose, figureRaise);
    // On the pogo stick the view rises half as high as the jump, so it does not bob hard.
    const jump = play.pogo ? (pogoFrame.y - walkerFrame.y) / 2 : 0;
    lookAt.set(walkerFrame.x, walkerFrame.y + EYE_HEIGHT + jump, walkerFrame.z);
    const picnicOrbit = { ...play.orbit };
    if (play.picnic.phase !== "idle") {
      lookAt.x += (play.picnic.site.x - walkerFrame.x) * tea.posture;
      lookAt.z += (play.picnic.site.z - walkerFrame.z) * tea.posture;
      lookAt.y -= 1.03 * tea.posture;
      picnicOrbit.pitch += (0.18 * tea.posture * (1.35 - play.orbit.pitch)) / 1.35;
      picnicOrbit.distance *= 1 - 0.3 * tea.posture;
    }
    const eye = cameraPosition(picnicOrbit, lookAt, world.heightAt);
    lookAt.y += eye.raised;
    camera.position.set(eye.x, eye.y, eye.z);
    camera.lookAt(lookAt);
  }

  /** The line of the page with the mode, the health of the car, and what the speedometer missed. */
  function showLine({ steps, view }: PlayerMoment) {
    showMode(modeLabel, {
      ...modeWords(view, play.car.speed, play.pogo !== undefined, play.vehicle.spec.id),
      note: driving.repairing ? say().mode.repairing : undefined,
    });
    undialed.seconds += steps * STEP;
    if (driving.driving) undialed.driven += Math.abs(play.car.speed) * steps * STEP;
    healthBar.set(
      play.session.damage.health,
      (view === "car" && driving.canBreak()) || driving.repairing,
    );
  }

  function stepCats({ seconds, view }: PlayerMoment) {
    const seats =
      play.picnic.phase === "sitting" || (play.picnic.phase === "settingUp" && tea.deploy > 0)
        ? picnicSeats(play.picnic.site)
        : undefined;
    // REQ-047: the cats bound after the pogo stick. They do not see a throw from the edge of the map
    // and are beside the player again at its end (REQ-102).
    const place = play.pogo ? { ...walkerFrame, bounding: true } : walkerFrame;
    cats.update(seconds, place, play.toss?.figure ? "fly" : view, seats);
  }

  function showStreets() {
    const eye = camera.position;
    const clocks = { seconds: streetSeconds, now: streetNow, clock: performance.now() };
    stepStreets({ signs: streets, streetLife }, { players: players.all, eye, ...clocks });
    flash(streetNow, police.flash);
  }

  /** The parts of the town that the people and the traffic see. */
  const inStreets = {
    ...{ npcs, breakables, police, policeModel },
    moveHorns() {
      moveHorns(audio, hornEar, hornPlace);
    },
  };

  function ready() {
    progress.done();
    keyHint?.start();
    guard.started();
    guard.tellNewRelease((text) => notes.show("call", text, LONG_NOTE_MS));
    performance.mark("world-ready");
    window.__ready = true;
  }

  function showButtons() {
    const mode = touchView(currentMode(play.mode), play.pogo !== undefined);
    const alone = porch?.phase === "inside" ? "inside" : play.chute && "chute";
    touchControls.update(alone ?? mode, (group) => actions.shown(group));
  }

  function showDoorHint() {
    if (!porch) return;
    const crows = yard?.feeds === true;
    const waits = errands?.phase === "offered" || errands?.confirming === true;
    const feeds = useKey({ door: undefined, crows, errand: errandWaits(errands) }) === "crows";
    const touch = housePart.run(touchShown, false);
    const garage = tankGarage.desk?.hint(touch, errandWaits(errands)) ?? "";
    const hint = porch.text(waits, touch, feeds) || garage || taking.hint(touch);
    porchView?.show(hint, porch.dark);
  }

  // REQ-080: what the maps, the dial and the errands show is read outside their guards. An error
  // there belongs to the player or the car and must be seen.
  function showMaps() {
    const shown = {
      ...{ player: playerDrawn(), police: police.drawn, mission: errands },
      // An impounded vehicle is far off the map (REQ-100).
      car: police.tookVehicle ? undefined : play.car,
      errand: missions?.map,
      race: play.race?.map,
      travel: play.mode.ground === "car" ? ("car" as const) : ("foot" as const),
      up: gameOptions.current.mapTurns ? mapUp() : undefined,
    };
    menus.mapPart.run(() => menus.drawMaps(shown), undefined);
  }

  function showDial() {
    const shown = {
      ...undialed,
      // In the arrest scene (REQ-061) the player's figure is out of the vehicle, and nothing may
      // cover the picture of the scene.
      gauge: readGauge(
        police.arrested ? "foot" : playerNow().state,
        play.car,
        play.vehicle.spec,
        play.flight?.plane,
      ),
      on: gameOptions.current.speedometer,
    };
    dialPart.run(() => speedometer?.update(shown), undefined);
    undialed.seconds = undialed.driven = 0;
  }

  const picture = createPicture({
    ...{ scenes: manual, renderer, scene, look, sunShadows, world, effects, contact, streetLife },
    ...{ policeModel, arrestStage, police, npcs, cats, taking, character, walkerFrame, pogoFrame },
    ...{ air, yard: () => yard, takeBlast: () => carEvents.takeBlast(), profile },
  });

  // REQ-104: one player, whose view is the whole canvas.
  const players = createPlayerList();
  players.join({
    ...{ id: 0, actions, play, place: playerNow, seat, placeWalker, notes, gauges },
    ...{ held: () => police.holds, called: () => call.coming },
  });
  const views = players.all.map((player): View => {
    return { player, camera, rectangle: WHOLE, page: hudLayer };
  });
  /** Whom a part of the picture follows that knows one player only (REQ-104). */
  const beside = () => nearestPlayer(players.all, camera.position);
  const frame = createFrame({
    scenes: manual,
    ...{ profile, players: players.all, views },
    view: (player) => currentMode(player.play.mode),
    indoors: () => porch?.house !== undefined,
    step: {
      clock: {
        run({ seconds, ticks }) {
          streetSeconds += seconds;
          streetNow = manual ? ticks * STEP * 1000 : performance.now();
          picture.pass(seconds);
          notes.update();
        },
      },
      sight: { run: () => sight.refresh() },
      posts: {
        run({ steps }) {
          for (let step = 0; step < steps; step++) postScene.step();
        },
      },
      door: {
        run({ seconds }) {
          // Nobody goes in who flies back from the edge of the map: no step ends it there (REQ-102).
          if (police.holds || play.toss?.figure) porch?.stay();
          porch?.tick(seconds);
        },
      },
      input: {
        run() {
          actions.step(performance.now());
          wish = police.busy || porch?.busy ? NO_MOVE : moveInput(keys, touch);
        },
      },
      nearDoor: {
        run({ view }) {
          const free =
            !play.pogo &&
            !play.chute &&
            !play.toss?.figure &&
            !air.landing &&
            !police.busy &&
            play.picnic.phase === "idle";
          strolls = view === "walk" && free;
          porch?.look(strolls ? play.walker : undefined);
        },
      },
      picnic: { run: stepTea },
      plane: {
        run(now) {
          setFov(CHASE_BASE_FOV);
          air.fly(now, moveInput(keys, touch), flyRise(keys, touch));
        },
      },
      solids: {
        run(now) {
          air.warmUp(now);
          taking.step(now.steps);
        },
      },
      car: { run: driving.move },
      rooms: { run: (now) => porch?.house && walkInside(porch.house, now) },
      chase: { run: driving.chase },
      walker: { run: walk },
      arrestView: { run: police.watch },
      sounds: { run: driving.sound },
      police: { guard: police.part, run: police.draw },
      repair: { run: driving.repair },
      line: { run: showLine },
      figure: {
        run() {
          character.group.position.set(walkerFrame.x, walkerFrame.y, walkerFrame.z);
          character.group.rotation.set(0, walkerFrame.heading, 0);
          placeStick();
        },
      },
      arrest: {
        guard: police.part,
        run: (now) => (cast = police.show(now)),
        instead: () => (cast = []),
      },
      cats: { run: stepCats },
      streets: { run: showStreets },
      focus: {
        run: ({ view }) =>
          (focus = view === "fly" && !play.flight ? camera.position : playerDrawn()),
      },
      sun: {
        run({ view }) {
          const ground = world.heightAt(focus.x, focus.z);
          const { vehicle, figure } = play.toss ?? {};
          const thrownUp = view === "car" ? vehicle?.height : figure && figure.y - ground;
          const above = play.flight ? play.flight.pose.y - ground : (thrownUp ?? 0);
          sunShadows.follow(focus.x, ground, focus.z, above);
        },
      },
      crows: { guard: crowPart, run: playCrows },
      crowsRest: {
        run() {
          audio.crows(undefined);
          // Nobody feeds the crows in a house, also not in one beside the sports ground (REQ-070).
          yard?.look(play.walker, undefined);
        },
      },
      people: {
        run({ seconds }) {
          stepPeople(inStreets, { seconds, players: players.all, focus, cast, camera });
        },
      },
      lineInside: {
        run() {
          // Nobody moves the horns in a house, so they stop at the door (REQ-078).
          moveHorns(audio, hornEar, () => undefined);
          healthBar.set(play.session.damage.health, false);
          showMode(modeLabel, { name: say().mode.inside });
        },
      },
      mix: {
        run() {
          const { vehicle, session } = play;
          const driven = playerNow().state === "car" && !police.busy && !session.wreck;
          audio.ownSiren(sirenSounds(vehicle, driven));
          audio.flush();
        },
      },
    },
    picture: {
      effects: { run: () => picture.drawEffects(beside()) },
      arrival: { run: () => porch?.drawn() },
      shake: { run: (now, view) => picture.shake(now, view) },
      trees: {
        run() {
          world.updateTreeLod(camera.position, camera);
          meadow.show({ player: beside(), camera });
        },
      },
      streetView: { run: () => streetLife?.updateView(camera, otherShapes()) },
      roads: { run: () => void world.streets.update(camera.position.x, camera.position.z) },
      pose: { run: (now, player) => picture.poseFigure(now, player) },
      contact: { guard: contactPart, run: (_, view) => picture.shadeContacts(view) },
      errands: {
        run() {
          const atDoor = porch?.side !== undefined;
          errands = errandPart.run(() => missions?.frame(atDoor), undefined);
        },
      },
      buttons: { run: showButtons },
      doorHint: { run: showDoorHint },
      maps: { run: showMaps },
      dial: { run: showDial },
      house: { run: () => porch?.house?.draw(renderer, camera.aspect) },
      world: {
        run(now, view) {
          picture.draw(now, view);
          // It is long, also after a new graphics context, and says nothing about the speed (REQ-072).
          if (now.first) fpsMeter.pause(performance.now());
        },
      },
      counts: { run: () => picture.count(beside()) },
      steady: { run: (_, view) => picture.steady(view) },
    },
    loop: {
      // REQ-100: the world stands still while the police wait for an answer.
      get most() {
        return police.asks ? 0 : MAX_FRAME;
      },
      clock: () => performance.now(),
      // A phone can turn or settle its viewport without a resize event (REQ-015).
      begin: resize,
      wind: (time) => updateTrees(time / 1000),
      full(time) {
        if (inFlight.full(time)) return true;
        // A canvas of another size is empty until the next picture, so it changes only before one.
        fit(computer.share);
        computer.begin();
        return false;
      },
      drawn: pictureDone,
    },
  });
  // A new graphics context has lost all of it (REQ-080).
  remakes.push(() => frame.renew());

  // What the hooks of the profiling run and of the scenes do in the game (src/perf/hooks.ts).
  const stage: Stage = {
    ...{ frame, gl, camera, lookAt, keys, carSpawn },
    walker: () => play.walker,
    ...{ setMode, leavePogo, placeWalker, resetCar: driving.reset, placeCamera, ready },
    turn: (view) => (play.orbit = { ...play.orbit, ...view }),
    /** The ground tiles too, so a capture shows the same ground each run. */
    async settle() {
      await world.streets.update(camera.position.x, camera.position.z);
      await world.streets.settled();
      world.look?.update(camera.position.x, camera.position.z);
      await world.look?.settled();
      await meadow.ready();
      meadow.show({ player: beside(), camera }, Infinity);
    },
  };
  /** The layers of the profiling runs. */
  const layerGroups = () => ({
    terrain: [world.layers.terrain],
    buildings: [world.layers.buildings],
    trees: world.layers.trees,
    roads: world.roads ? [world.roads.group] : [],
    street: streetLife ? [streetLife.group] : [],
    signs: [streets.object3d],
    npc: npcs.now ? [npcs.now.object3d] : [],
    vehicle: [garage.group],
    movers: [character.group, cats.group, stick.group],
    effects: [effects.group],
    meadow: meadow.now ? [meadow.now.mesh] : [],
  });
  const profiling =
    profile &&
    createProfileHooks({
      ...{ ...stage, profile, renderer, scene, shadows: sunShadows, eyeHeight: EYE_HEIGHT },
      ...{ groups: layerGroups, resume: runAnimation, loop: frame.loop, settleStart },
      place(pose) {
        play.session = { ...play.session, car: { ...play.car, ...pose } };
      },
      exact: () => ({
        ...{ walker: play.walker, session: play.session, police: police.patrol?.places },
        random: { ...npcs.now?.simulation.random, police: policeRandom.state },
      }),
    });

  const view = createTestView(window, {
    ...{ manual, play, frame, world, camera, renderer, effects, gameOptions, touch, porch, cats },
    ...{ picnicModel, planeModel, character, panelDebris, scrape, ramps, jumpNotice, stunts },
    ...{ arrest: police.arrest, profiling, streetLife, posts, pieces, breakables },
    now: () => ({
      ...{ audio, yard, npc: npcs.now, missions, fps, shadow: picture.shadow },
      ...{ patrol: police.patrol, policeDrawn: police.drawn, arrested: police.arrested },
      staticShadowUpdates: picture.staticShadowUpdates,
      ...{ startRender, figureRaise, sceneHook },
      ...{ explosions: carEvents.explosions, respawns: carEvents.respawns },
      ...{ softAt: soft.known ? soft.at : undefined, speedometer: speedometer?.state },
    }),
  });
  installTeleport(window, window.location.search, {
    ...{ play, porch, custody: () => police.custody },
    ...{ resetCar: driving.reset, placeWalker, leavePogo },
  });
  installTakeCar(view, window.location.search, (car) => {
    changeVehicle.take(takenMenu.make(car) ?? createTakenModel(car), car.health);
    if (play.mode.ground === "walk") setMode(pressUse(play.mode, true, false));
  });
  installSendCar(view, window.location.search, (type, x, z) =>
    npcs.now?.simulation.send(type, { x, z }),
  );
  // REQ-080: what loads after the first picture. The menus come first: the player may ask for them.
  const late = createLateQueue(window, (name, error) => {
    guard.missing(`A late part (${name}) does not load: ${messageOf(error)}`);
  });
  late.add("menus", () => menus.ahead());
  late.add("parachute poses", () => air.loadPoses());
  if (!manual) late.add("vehicles", () => garage.ahead());
  if (!manual) late.add("the voice of the driver", () => smokeLine.load());
  late.add("torn bark", () => world.loadTreeWounds().catch(barkMissing));
  late.add("meadow", meadow.ready);
  // Beside the dial, so it goes with the dial when that one fails.
  frame.give("picture", "gauges", {
    guard: dialPart,
    run: () => speedometer?.beside(gauges.draw),
  });
  view.add({
    get take() {
      return taking.state;
    },
    get loading() {
      return late.left;
    },
    get grass() {
      const mesh = meadow.now?.mesh;
      return mesh?.visible ? mesh.geometry.instanceCount : 0;
    },
  });
  const wayHome = createWayHome(host, {
    ...{ home: { ...home, heading }, leavePogo, streets: world.streets, look: world.look },
    ...{ resetCar: driving.reset, placeCar: driving.place },
    failErrand: () => errandPart.run(() => missions?.fail(), undefined),
    leaveHouse: () => porch?.eject(),
  });
  installFeatures({
    ...{ letGo, wayHome },
    join: createJoin(scene, (group) => late.during(compile(group))),
    ...{ players: players.all, onPlayer: players.onPlayer, views, rules: FREE_ROAM },
    ...{
      police,
      computer,
      scenes: manual,
      frame,
      view,
      guard,
      late,
      scene,
      compile,
      effects,
      bodiesNow,
    },
    ...{ collider: world.collider, solids, groundAt: world.heightAt, canSee: sight.canSee },
    ...{ lanes, street: streetObjects, world, ramps },
    ...{ calm: () => matchMedia("(prefers-reduced-motion: reduce)").matches },
    ...{ posts, breaks: breakables.breaks },
    tankGarage,
    borrowing: {
      ...{ taking, breakables, places, start: home, doors: () => houseWalls.flatMap(readDoors) },
      strolls: () => strolls && !menus.open && !porch?.busy,
      getOff() {
        placeWalker(stepOut(play.car, bodiesNow, footing), play.car.heading);
        setMode(START_MODE);
      },
    },
    get audio() {
      return audio;
    },
    speakers: () => speakersOf(police, porch?.house),
    ear: (from) => earPoint(nearestPlayer(players.all, from).place(), world.heightAt),
    grid: () => breakables.grid,
    people: () => npcs.now?.simulation,
    onPeople: npcs.onPeople,
    dangers: () =>
      dangersOf(playerNow(), bodiesNow({ without: ["parked", "people", "walker", "picnic"] })),
  });
  // REQ-103: the red cars, the buggies and the school buses among the other cars. It is the longest of
  // the late works, so all others come before it.
  if (!manual)
    late.add("the menu's vehicles in the traffic", async () => {
      const { openMenuTraffic } = await import("./game/menuTraffic");
      // It counts as loading until its end, also on a slow machine (MOST_WAIT).
      await late.during(
        openMenuTraffic({
          ...{ people: npcs, page: window, compile },
          models: takenMenu,
          surfaceAt: (x, z) => world.roads?.surfaceAt(x, z) ?? "carriageway",
          failed: (error) => {
            guard.missing(`A vehicle of the traffic does not load: ${messageOf(error)}`);
          },
        }),
      );
    });

  // The page is ready once the GPU has finished the first frame.
  let pictures = 0;
  // The scenes of the tests press a key and read the page in the same step.
  if (manual || profile) await menus.ahead();
  if (testBuild && contacts) {
    sceneHook = createSceneHooks({
      ...{ ...stage, contacts, heightAt: world.heightAt, fog: scene.fog as FogExp2 },
      spawn: { x: spawnX, z: spawnZ, heading },
      state: () => ({
        mode: currentMode(play.mode),
        car: play.car,
        carY: play.vehicle.root.position.y,
        figure: character.group.position,
      }),
      load: () => pieces.load(),
      endPicnic: () => (play.picnic = IDLE_PICNIC),
      ...{ changeVehicle, placeCar: driving.place },
      show({ vehicle: id, colour, decal, at }) {
        const model = garage.models.take(id);
        model.paint(colour);
        model.wear.decals.show(decal);
        if (!at) return;
        garage.group.add(model.root);
        model.place({ ...at, speed: 0, steerAngle: 0 }, world.heightAt, 0);
      },
    });
    return;
  }

  if (profile) {
    letGoOfLight();
    return;
  }
  await settleStart();
  running = true;
  if (!graphics.lost) runAnimation();

  async function settleStart() {
    progress.say(say().loading.picture);
    const startEye = cameraPosition(
      play.orbit,
      { x: play.walker.x, y: play.walker.y + EYE_HEIGHT, z: play.walker.z },
      world.heightAt,
    );
    // Without the view of the roads the photo of the ground shows them (REQ-080).
    await optional(
      "The view of the roads",
      () => world.streets.update(startEye.x, startEye.z),
      undefined,
      guard.missing,
    );
    // Compile the shaders and convert the car's reflection map now, not in the first frame. The
    // look counts every pass of a frame by hand, so the setup renders are dropped from the count.
    let shaders: Promise<unknown> | undefined;
    picture.withEveryCar(() => {
      shaders = renderer.compileAsync(scene, camera);
    }, frame.now.first);
    letGoOfLight();
    // The graphics card builds the shaders beside the page, and takes the textures in turns.
    await shaders;
    await shadersReady(renderer);
    const pictures = [...(world.look?.pictures ?? [])];
    world.roads?.warmUp((texture) => pictures.push(texture));
    const upload = (texture: Texture) => renderer.initTexture(texture);
    await inTurns(uploadSteps(scene, pictures, upload), () => caughtUp(gl));
    // The measured scenes have the grass from their first picture on; a player gets it a little later.
    if (profile) await meadow.ready();
    renderer.info.reset();
  }

  function runAnimation() {
    renderer.setAnimationLoop(frame.loop(performance.now()));
  }

  /** What follows a picture that began at the time `now` (ms). */
  function pictureDone(now: number) {
    computer.end();
    // REQ-029: count only the frames that are drawn, not the skipped animation callbacks.
    // The first picture belongs to loading (REQ-072).
    const reading = pictures > 1 ? fpsMeter.frame(now) : undefined;
    if (reading) {
      fps = reading;
      fpsBox?.show(reading, fpsMeter.history());
    }
    profiling?.drawn(now);
    inFlight.sent(now);
    guard.drawn();
    if (pictures === 1) {
      const { calls, triangles } = renderer.info.render;
      startRender = { calls, triangles };
      ready();
      fpsMeter.pause(performance.now());
      if (police.patrol) sirenRecording.load();
      if (!manual) carRecordings.load();
      void pieces.load();
      late.start();
    }
    pictures += 1;
    if (pictures % STEP_AHEAD === 0) garage.models.step();
  }
}

void languageReady.then(start).catch((error: unknown) => {
  progress.done();
  guard.failed(error);
  console.error(error);
});
