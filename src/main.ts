// SPDX-License-Identifier: GPL-3.0-or-later
// Scene glue: renderer, lights, input events and the frame loop. The logic it calls
// (walker, car, modes, collision, cameras, input) lives in tested modules under src/game/
// and src/car/.
import {
  FogExp2,
  Group,
  HemisphereLight,
  Matrix4,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
  type Object3D,
  type Texture,
} from "three";
import version from "../VERSION?raw";
import {
  carAudioOptions,
  groundSurface,
  honkGain,
  landings,
  soundMode,
  trackSpeed,
} from "./audio/bridge";
import { crowSounds, sirenCredit } from "./audio/credits";
import { createCarRecordings } from "./audio/carSounds";
import { crashMix } from "./audio/crashMix";
import { createPressing } from "./audio/pressing";
import { createCrowHearing } from "./audio/crowCalls";
import { stepIntensity } from "./audio/footsteps";
import { createSirenRecording } from "./audio/siren";
import { browserAudio } from "./audio/webAudio";
import { CHASE_BASE_FOV, updateChaseCamera, type ChaseCameraState } from "./car/camera";
import { crushPush } from "./car/crush";
import { conditionOf, stepDamage, WHEEL_NAMES } from "./car/damage";
import { carTelemetry, gearLabel, type CarState } from "./car/physics";
import {
  ejectSpot,
  limitCar,
  newCarSession,
  reportCarCrash,
  stepCarSession,
  type CarEvent,
  type CarPose,
  type CarSession,
} from "./car/session";
import { keepDamage, settle } from "./car/swap";
import { createBuildAhead } from "./car/buildAhead";
import { VEHICLES, redHatchback, vehicleSpec, type VehicleSpec } from "./car/spec";
import { createStunts } from "./car/stunts";
import type { VehicleModel } from "./car/vehicleModel";
import { buildVehicle } from "./car/vehicles";
import { scrapeSources, scrapeVoice, type ScrapeSource } from "./car/scrape";
import { wheelRotation } from "./car/wheelDamage";
import { createCats } from "./cats";
import { createCharacter, poseCharacter } from "./character";
import { createFigurePose, raisePose } from "./character/pose";
import { readPitches } from "./crows/pitches";
import { createYard } from "./crows/yard";
import { createCarEffects } from "./fx/index";
import { createPanelDebris, type PanelHit } from "./fx/panelDebris";
import { loadSoftGround, type SoftGround } from "./fx/softGround";
import { crashStrength } from "./fx/shake";
import { createWreckFxPlanner } from "./fx/wreckFx";
import { createScrapeEffects } from "./fx/sparks";
import { blanketOf, createBodies, figureFits, stepOut } from "./game/bodies";
import {
  ERRAND_KEY,
  FLY_KEY,
  PAINT_KEY,
  PICNIC_KEY,
  POGO_KEY,
  jumpHeld,
  repairPressed,
  carInput,
  flyRise,
  isGameKey,
  isMoveKey,
  isUseKey,
  moveInput,
  routeKey,
  type TouchInput,
} from "./game/input";
import { createFrame, type Moment } from "./game/frame";
import { createDisplayOptions, createOptions } from "./game/options";
import { onFoot, playerEar, playerPlace } from "./game/playerPlace";
import { createVehicleChoice, stepAside, swapProblem } from "./game/vehicleChoice";
import { canRepair, stepRepair } from "./car/repair";
import { createAfterPress } from "./ui/afterPress";
import { createFpsMeter, type FpsReading } from "./ui/fps";
import { createFpsBox } from "./ui/fpsBox";
import "./ui/fpsBox.css";
import { createKeyLine } from "./ui/keyLine";
import { createTextScale } from "./ui/textSize";
import { worldText } from "./ui/worldText";
import {
  DRIVERLESS,
  START_MODE,
  canEnterCar,
  controlsText,
  currentMode,
  distanceToCar,
  exitPlacement,
  hudText,
  isStandable,
  planeStart,
  pressFly,
  pressUse,
  type Mode,
} from "./game/mode";
import {
  DRAG_RATE,
  cameraPosition,
  orbitDrag,
  orbitTurn,
  orbitZoom,
  type Orbit,
} from "./game/orbitCamera";
import {
  RADIUS,
  RUN_SPEED,
  STEP,
  WALK_SPEED,
  desiredVelocity,
  type MoveInput,
  type WalkerState,
  blendWalker,
  spawnWalker,
  stepWalker,
} from "./game/walker";
import { createWalkerWorld, standWalker } from "./game/walkerPlace";
import { createDoorIndex, readDoors } from "./inside/doors";
import { errandWaits, INSIDE_CONTROLS, useKey } from "./inside/doorKey";
import { createPorch, errandPlace } from "./inside/porch";
import type { House } from "./inside/house";
import { createPorchView } from "./inside/porchView";
import { loadWorld } from "./loadWorld";
import { createFramesInFlight } from "./look/framesInFlight";
import { installLook } from "./look/install";
import { caughtUp, shadersReady, uploadSteps } from "./look/rehearsal";
import { parseView } from "./look/view";
import { installMissions, type MissionGame } from "./missions/install";
import { loadShops } from "./missions/load";
import { CAR_COLOURS, createCarPaint } from "./missions/paint";
import { peopleNow } from "./missions/people";
import { createNpcLayer, loadRoadGraph, type RoadGraph } from "./npc";
import { busyPlaces, crowdRing } from "./npc/crowd";
import { travelOf } from "./npc/collision";
import { bodyHeading, bottomHeight } from "./npc/flight";
import { createJunctionLights } from "./npc/lights";
import { collideCar, isBlocked, withPosts, type CrashContact } from "./car/collision";
import { wreckHeight } from "./npc/pileup";
import { createRng } from "./npc/rng";
import { tankGround } from "./npc/tankGround";
import { wreckGrid } from "./npc/wreckGrid";
import { parkedCarAt, type HitKind } from "./police/chase";
import { createArrest, SCENE, type ArrestCue, type Player3D } from "./police/arrest";
import { arrestRoom, arrestSetting } from "./police/arrestPlace";
import { createArrestStage } from "./police/arrestStage";
import { pickView } from "./police/arrestView";
import { createCustody, type Custody } from "./police/custody";
import type { PolicePose } from "./police/drive";
import { createPoliceModel } from "./police/model";
import { createPatrol, type Patrol } from "./police/patrol";
import { createSight } from "./police/sight";
import { longerBy } from "./police/space";
import { createSquad } from "./police/squad";
import { installRamps, rampWorld } from "./street/installRamps";
import { withParkedCars } from "./street/parkedCars";
import { rampAt, type Ramp } from "./street/ramps";
import { createBreakables } from "./street/breakables";
import { createBreakScene } from "./street/breakScene";
import { emptyStreetLife } from "./street/furniture";
import { createPieces } from "./street/pieces";
import { postMatrix, postTip } from "./street/postPose";
import { collectPosts, createPostField, type Post, type PointXZ } from "./street/posts";
import { createFrameProfile } from "./perf/frameProfile";
import { createPicnicModel } from "./picnic/model";
import {
  newPlaneCamera,
  showsPlane,
  turnPlaneCamera,
  updatePlaneCamera,
  zoomPlaneCamera,
} from "./plane/camera";
import {
  blendPlane,
  bumpStrength,
  launchPlane,
  stepPlane,
  type PlaneInput,
  type PlaneWorld,
} from "./plane/flight";
import {
  CALL,
  CALL_HINTS,
  callProblem,
  createCarCaller,
  type Arrival,
  type CallAnswer,
} from "./car/call";
import { createDoubleTap, typing } from "./game/doubleTap";
import { createCallHint } from "./ui/callHint";
import { exitPlane, stepChute, type Chute, type ChuteWorld } from "./plane/chute";
import { createChuteModel } from "./plane/chuteModel";
import { createPlaneModel } from "./plane/model";
import { createSolids } from "./plane/solids";
import { createPogoModel, soleHeight } from "./pogo/model";
import {
  blendPogo,
  mountPogo,
  springCompression,
  stepPogo,
  type PogoFrame,
  type PogoInput,
  type PogoState,
} from "./pogo/physics";
import { pogoPose } from "./pogo/pose";
import { pressPogo, touchView } from "./pogo/rules";
import { PICNIC_HALF_SIZE, picnicSeats, picnicSite } from "./picnic/placement";
import { picnicPose } from "./picnic/pose";
import {
  IDLE_PICNIC,
  beginPicnic,
  endPicnic,
  picnicMotion,
  stepPicnic,
  type PicnicState,
} from "./picnic/state";
import { inventory, layerNames, measureVariants, type Variant } from "./perf/layers";
import {
  MOVER_LAYER,
  STATIC_SHADOW_LAYER,
  createSun,
  installShadowPatch,
  markMovers,
} from "./shadows";
import { signsUrl } from "./signs/data";
import { installStreetSigns } from "./signs/wire";
import { createSpeedOverlay, parseStreetLife } from "./street";
import { soundToggles } from "./touch/core";
import { mountTouchControls, type TouchControls } from "./touch/dom";
import { takeAway } from "./takeAway";
import { update as updateTrees } from "./trees";
import { createHealthBar } from "./ui/healthBar";
import { createJumpNotice } from "./ui/jumpNotice";
import { overlayStep, type OpenOverlay } from "./ui/overlayKeys";
import type { Dialogs } from "./ui/dialogs";
import { createMaps } from "./ui/maps";
import { createMinimap, isMinimapToggle, lightJunctions, minimapDefault } from "./ui/minimap";
import { errandButton } from "./ui/missionText";
import { trackHudBottom } from "./ui/hudBottom";
import { createPoliceBanner } from "./ui/policeBanner";
import { showMode } from "./ui/modeLabel";
import { createMuteViews, createSoundLabel } from "./ui/soundLabel";
import { readGauge } from "./ui/speedoGauge";
import { createSpeedometer } from "./ui/speedometer";
import "./ui/speedometer.css";
import { createGuard } from "./guard";
import { optional } from "./guard/files";
import { createLater, notLoaded, whenIdle } from "./guard/later";
import { messageOf } from "./guard/parts";
import { createProgress } from "./guard/progress";
import { inTurns, nextTurn } from "./guard/steps";
import { MAX_PIXEL_RATIO, choosePixelRatio, viewportSize } from "./viewport";

/** Height of the camera's look-at point above the player's feet. */
const EYE_HEIGHT = 1.5;
/** Far clip plane before the look sets its own (src/look/atmosphere.ts). */
const FAR = 1400;
/**
 * The airplane stays within 150 m of the playable circles. The terrain corners beyond were
 * filled with a flat base height and drop by up to 20.6 m at least 211 m from the edge (REQ-049).
 */
const FLY_MARGIN = 150;
/**
 * Longest frame time that is simulated, in seconds. Walker steps are cheap, so slow
 * frames (software WebGL draws a few per second) still move the player at real speed.
 */
const MAX_FRAME = 0.5;
/** Frames between two steps of the vehicles that are built ahead (src/car/buildAhead.ts). */
const STEP_AHEAD = 15;
/** The player's input while the police hold them (REQ-061) or a door opens (REQ-065). */
const NO_MOVE = { forward: 0, strafe: 0, run: false } as const;
/** REQ-081: a hit car leaves tracks from this speed (m/s) on, at most so high (m) above the ground. */
const ROLLING = 0.3;
const ON_WHEELS = 0.12;
/** The numbers of the tracks of hit cars follow those of the police cars (squad.ts has up to 4). */
const MOST_POLICE = 10;
/** Half the width of somebody on foot, for the traffic that waits for them. */
const HALF_BODY = 0.35;

function requireElement(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) {
    throw new Error(`index.html must contain ${selector}`);
  }
  return element;
}

const versionLabel = requireElement("#version");
const progress = createProgress(
  requireElement("#status"),
  matchMedia("(prefers-reduced-motion: reduce)").matches,
);
const modeLabel = requireElement("#mode");
const controlsLabel = requireElement("#controls");
const showControlsLine = createKeyLine(controlsLabel);
// The line of the page gets its key caps before the game has loaded.
showControlsLine(controlsLabel.textContent.replaceAll(/\s+/g, " ").trim());
const hudLayer = requireElement(".hud");
const sourcesButton = requireElement("#sources-button");
const sourcesContainer = requireElement("#sources");
const helpContainer = requireElement("#help");
const hudHeader = requireElement("header");
const hudFooter = requireElement("footer");
versionLabel.textContent = `v${version.trim()}`;
// REQ-080: each part that the game can do without has a guard of its own; an error of the core
// (walking, driving, the ground, the picture) has none, so that it is seen.
const guard = createGuard(window, console);
// Sound (REQ-019): starts on the first key press or click, before the world has loaded too.
// U or the touch Sound box mutes; the HUD and the box show it and the choice is stored.
// The recorded siren, engine and levers load once the game is ready; without them generated
// sounds play (REQ-051, REQ-042).
const fetchSound = async (file: string) => {
  const response = await fetch(new URL(file, new URL(import.meta.env.BASE_URL, document.baseURI)));
  if (!response.ok) throw new Error(`Could not load ${file} (HTTP ${response.status}).`);
  return response.arrayBuffer();
};
const sirenRecording = createSirenRecording(() => fetchSound(sirenCredit.file));
const carRecordings = createCarRecordings(fetchSound);
// The crows (REQ-070) load when the player comes near them.
const crowRecordings = {
  calls: createSirenRecording(() => fetchSound(crowSounds.calls)),
  flock: createSirenRecording(() => fetchSound(crowSounds.flock)),
};
const sounds = browserAudio(
  window,
  {
    ...carAudioOptions(redHatchback),
    siren: sirenRecording,
    car: carRecordings,
    crows: crowRecordings,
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
  soundPart.wrap(sounds, { toggleMute: () => true, probe: () => undefined });
let audio = guardSounds();
const muteViews = createMuteViews(audio.muted);
muteViews.add(createSoundLabel(requireElement(".details"), audio.muted).set);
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
  progress.say("Loading the world…");
  // The stencil buffer keeps tracks from adding up where they cross (REQ-081, src/fx/tyreMarks.ts).
  const renderer = new WebGLRenderer({ antialias: true, stencil: true });
  renderer.setPixelRatio(choosePixelRatio(window.devicePixelRatio, MAX_PIXEL_RATIO));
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

  const scene = new Scene();
  // The look (installLook below) sets the sky, the fog and the strength of this fill.
  scene.add(new HemisphereLight(0xdce9ff, 0xa39a81, 1.65));

  // Buildings and trees shadow into a cached map, the car and the walker into one per frame.
  const sunShadows = createSun();
  const { sun } = sunShadows;
  scene.add(...sunShadows.objects);

  const camera = new PerspectiveCamera(CHASE_BASE_FOV, 1, 0.2, FAR);
  camera.layers.enable(MOVER_LAYER);
  function resize() {
    // A window can have no size for a moment (REQ-080).
    const { width, height, aspect } = viewportSize(innerWidth, innerHeight);
    if (renderer.getSize(drawingBuffer).equals(wantedSize.set(width, height))) return;
    renderer.setSize(width, height);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    effects.setViewport(renderer.getDrawingBufferSize(drawingBuffer).y, camera.fov);
  }
  const drawingBuffer = new Vector2();
  const wantedSize = new Vector2();
  const effectsPart = guard.part("effects", {
    off() {
      for (const shown of effectGroups) shown.visible = false;
    },
  });
  // Smoke and fire of a damaged car, and the explosion at 0 % (two draw calls).
  const effects = effectsPart.wrap(createCarEffects(), { shake: () => ({ x: 0, y: 0, z: 0 }) });
  const effectGroups: Object3D[] = [effects.group];
  scene.add(effects.group);
  window.addEventListener("resize", resize);
  resize();
  // Sky, light and fog for the chosen quality (D-023).
  const look = installLook(renderer, scene, camera, sunShadows);
  // The picture can also go while the world loads.
  remakes.push(look.restore);
  // The clip capture can change the fog density and the far plane; these are the game's.
  const fog = scene.fog as FogExp2;
  const fogDensity = fog.density;
  // REQ-067: the ramps are placed once the streets, the trees and the paths are known.
  const ramps: Ramp[] = [];
  const [loaded, letGoOfLight] = await Promise.all([
    loadWorld(look.quality, guard.missing, () => {
      progress.say("Building the houses and the trees…");
    }),
    look.lit,
  ]);
  progress.say("Placing the streets, the people and the cars…");
  // REQ-073: the long steps from here on are tasks of their own, so that the page can answer.
  await nextTurn();
  const world = rampWorld(loaded, ramps);
  // REQ-050: the shops load beside the rest. Scene mode has no missions.
  const shops = manual
    ? Promise.resolve([])
    : loadShops(world.files, world.manifestUrl, world.fetchFile, guard.missing);
  const { far } = camera;
  once(() => world.bakeTreeImpostors(renderer));
  remakes.push(
    () => world.look?.restore(),
    () => (sun.shadow.needsUpdate = true),
  );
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
          .then(async (file) => parseStreetLife(await file.json()))
          .catch(() => undefined)
      : undefined;
  const panelDebris = effectsPart.wrap(createPanelDebris(scene, world.heightAt), {});
  // REQ-038: sparks behind a dragging bumper (two draw calls while they fly) and the road
  // marks (one draw call once there are any).
  const scrape = effectsPart.wrap(createScrapeEffects(scene, world.heightAt), {});
  let scraping: ScrapeSource[] = [];
  // The car just before the latest crash, and that crash: a torn-off door flies with both.
  let beforeCrash: CarState | undefined;
  let tearHit: PanelHit | undefined;
  const speedOverlay =
    streetLife &&
    createSpeedOverlay(
      () => document.createElement("div"),
      (element) => document.body.append(element),
    );
  const jumpNotice = createJumpNotice(
    () => document.createElement("div"),
    (element) => document.body.append(element),
  );
  // REQ-081: the map of the soft ground is read when the player first gets in.
  let softGround: SoftGround | undefined;
  let softGroundAsked = false;
  function readSoftGround() {
    if (softGroundAsked) return;
    softGroundAsked = true;
    const { landclass, ground } = world.files;
    if (typeof landclass !== "string" || typeof ground !== "string") return;
    const picture = async (file: string) =>
      (await world.fetchFile(new URL(file, world.manifestUrl))).blob();
    void optional(
      "The map of the soft ground",
      async () => {
        softGround = await loadSoftGround(
          await picture(landclass),
          await picture(ground),
          world.area.bounds,
        );
      },
      undefined,
      guard.missing,
    );
  }
  /** The share of grass and earth; 0 on every street, path and ramp, and 1 on a drawn verge. */
  const softAt = (x: number, z: number) => {
    if (!world.roads || rampAt(ramps, x, z)) return 0;
    const cover = world.roads.coverAt(x, z);
    if (cover !== undefined) return cover === "other" ? 1 : 0;
    return softGround?.(x, z);
  };
  // REQ-066, REQ-067: tyre marks, tyre smoke and landings. The pictures of the scene mode have none.
  const stunts = manual
    ? undefined
    : effectsPart.wrap(
        createStunts({
          parent: scene,
          groundAt: world.heightAt,
          softAt,
          effects,
          eye: camera.position,
        }),
        { land: () => 0 },
      );
  if (stunts) effectGroups.push(stunts.mesh);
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
  // REQ-041: the posts that can be knocked over. They are obstacles of the car grid until they
  // break, as is everything else that is no house (REQ-059).
  const streetObjects = streetData ?? emptyStreetLife();
  const posts = createPostField(collectPosts(streetObjects, streets.signs));
  const breakables = createBreakables({
    grid: withPosts(
      withParkedCars(world.carGrid, streetObjects.parkedCars),
      posts.posts.map(({ x, z, radius }) => ({ x, z, radius })),
    ),
    street: streetObjects,
    trees: world.trees,
    groundAt: world.heightAt,
    onStreet: (x, z) => world.roads?.surfaceAt(x, z) === "carriageway",
  });
  const pieces = effectsPart.wrap(
    createPieces({
      groundAt: world.heightAt,
      trees: world.trees,
      street: streetObjects,
      warn: (error) => {
        guard.missing(`The flying pieces do not load: ${messageOf(error)}`);
      },
    }),
    { load: () => Promise.resolve() },
  );
  effectGroups.push(pieces.mesh);
  scene.add(pieces.mesh);
  const breaking = createBreakScene({
    breakables,
    pieces,
    heightAt: world.heightAt,
    setBarrier: (ref, standing) => streetLife?.setBarrier(ref, standing),
    setThingPose: (name, pose) => streetLife?.setThingPose(name, pose),
    setTreePose: world.setTreePose,
    setTreeWounds: (tree) =>
      void world.setTreeWounds(tree).catch((error: unknown) => {
        guard.missing(`The torn bark does not load: ${messageOf(error)}`);
      }),
    removeTrunk: world.collider.removeTrunk,
    dust: (at, count) => effects.dust(at, count),
    sound: (kind, level) => audio.crash(kind, level),
    refreshShadows: () => (sun.shadow.needsUpdate = true),
    showShoved: (cars) => streetLife?.showShoved(cars, otherShapes()),
    dentShoved(knock) {
      const loose = streetLife?.dentShoved(knock);
      if (loose) npc?.scatter(loose);
    },
    canSee: (x, z) => sight.canSee(x, z),
  });
  // The red car waits at its spawn; it keeps its pose while the player walks. Crashes cost
  // health; at 0 % it explodes, and after the wreck has burnt out a new car stands here.
  const [carX, , carZ, carHeading] = world.carSpawn;
  const carSpawn: CarPose = { x: carX, z: carZ, heading: carHeading };
  let session: CarSession = newCarSession(carSpawn);
  let car: CarState = session.car;
  let explosions = 0;
  let respawns = 0;
  let blastQueued = false;
  const healthBar = createHealthBar(hudHeader);
  let contacts: SceneContact[] = [];
  const recordPlayer = manual
    ? (obstacle: SceneObstacle, incomingSpeedMps: number) =>
        contacts.push({ actor: "player", obstacle, incomingSpeedMps })
    : undefined;
  const recordCar = manual
    ? (obstacle: SceneObstacle, incomingSpeedMps: number) =>
        contacts.push({ actor: "car", obstacle, incomingSpeedMps })
    : undefined;
  /** Where the player is now, and whether they walk, drive or fly (REQ-057). */
  const playerNow = () =>
    playerPlace({
      ground: mode.ground,
      walker,
      car,
      pogo,
      seated: picnic.phase === "sitting",
      inside: porch?.house !== undefined,
      plane: flight?.plane,
      chute,
      groundAt: world.heightAt,
    });
  /** The same as drawn between two steps, for the sun, the traffic area and the map. */
  const playerDrawn = () => flight?.pose ?? (playerNow().state === "car" ? car : walkerFrame);
  // Traffic cars and pedestrians (REQ-026). Browser tests switch them on with ?npc=1.
  const earDistance = (x: number, z: number) => {
    const ear = playerEar(playerNow());
    return Math.hypot(x - ear.x, z - ear.z, ear.height);
  };
  const wreckFx = createWreckFxPlanner();
  const npcWanted =
    (!manual && !navigator.webdriver) || new URLSearchParams(location.search).get("npc") === "1";
  // The police drive on the same lanes (REQ-051), also while a browser test runs without traffic.
  const lanes =
    npcWanted || !manual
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
  if (!manual) installRamps(ramps, world, breakables, lanes?.walk);
  await nextTurn();
  const roadGraph = npcWanted ? lanes : undefined;
  // REQ-041: a bent or broken signal switches its junction off for traffic. The map marks the same
  // junctions (REQ-021), also without traffic.
  const junctions =
    lanes &&
    createJunctionLights(
      lanes,
      (streetData?.signalApproaches ?? []).map(([node]) => node),
      streetData?.signals ?? [],
      (node, heading) => streetLife?.trafficLightState(node, heading) ?? "off",
    );
  const crowded = busyPlaces(await shops, streetData?.busStops ?? []);
  /** The people and the traffic; another seed gives them other places. */
  const makePeople = (graph: RoadGraph, seed: number) =>
    createNpcLayer(graph, {
      seed,
      heightAt: world.heightAt,
      insideFootprint: world.collider.insideFootprint,
      // REQ-026, A-59: how many people walk around the player, and where most of them are.
      pedestrianRing: crowdRing(look.quality, location.search),
      busyPlaces: crowded,
      // REQ-077: the parked cars draw the traffic in their meshes.
      carHost: streetLife?.carHost,
      trafficLightState: (junctions as NonNullable<typeof junctions>).lights,
      profile,
      // Traffic sends the relative impact speed to the damage model.
      onCrash: (crash) => window.dispatchEvent(new CustomEvent("traffic-crash", { detail: crash })),
      // REQ-028 honk and REQ-031 shout: quieter the farther from the player.
      onHonk: ({ x, z }) => audio.honk(honkGain(earDistance(x, z))),
      onShout: ({ x, z }) => audio.shout(honkGain(earDistance(x, z))),
      // REQ-031: the speech bubble atlas.
      canvas: document.createElement("canvas"),
      // REQ-039: thrown cars stop at houses, walls, trunks and posts, and crash loudly. What the
      // player's car can break gives way to them too (REQ-068).
      wall: wreckGrid(() => breakables.grid, breaking.breaks, world.heightAt),
      railings: breakables.railings,
      // REQ-041: they knock posts over by the same rules as the player's car.
      knock: ({ point, normal, speed, travel }) => knockPost(point, normal, speed, travel),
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
          audio.crash(kind, gain, fx.byPlayer && i === 0);
        });
      },
    });
  const peoplePart = guard.part("people", {
    off() {
      npc = undefined;
      dropPeople?.();
    },
    restart: () => addPeople(),
  });
  let npc: ReturnType<typeof makePeople> | undefined;
  let crowds = 0;
  /** Takes the people and the traffic out of the picture, and frees them on the graphics card. */
  let dropPeople: (() => void) | undefined;
  function addPeople() {
    if (!roadGraph) return;
    crowds += 1;
    const layer = makePeople(roadGraph, crowds);
    npc = peoplePart.wrap(layer, {
      collideCar: (car) => car,
      rehearse: () => () => undefined,
    });
    scene.add(layer.object3d);
    // The guard is off by then, so this is the layer without it.
    dropPeople = () => {
      scene.remove(layer.object3d);
      layer.dispose();
    };
  }
  addPeople();
  /** What the people and the traffic say about themselves; nothing without them. */
  const ofPeople = <T>(read: (people: NonNullable<typeof npc>) => readonly T[]): readonly T[] =>
    peoplePart.run(() => npc && read(npc), undefined) ?? [];
  const walkers = () =>
    ofPeople((people) => (lanes ? peopleNow(lanes.walk, people.simulation.pedestrians) : []));
  // REQ-051: the police chase. Scene mode has none, so its reference pictures stay the same. The
  // trial chase of warmUp and the hidden model take the slow first steps into the loading time.
  const sight = createSight(camera, world.heightAt);
  const policeRandom = createRng(2);
  const squad =
    lanes && !manual
      ? createSquad({
          graph: lanes,
          grid: () => breakables.grid,
          heightAt: world.heightAt,
          contains: world.area.contains,
          pick: (count) => policeRandom.int(count),
        })
      : undefined;
  await nextTurn();
  squad?.warmUp({ x: carX, z: carZ });
  await nextTurn();
  const policePart = guard.part("police", {
    off() {
      // The player is free where they are.
      patrol = custody = undefined;
      policeDrawn = [];
      arrested = arrestView = undefined;
      arrest.stop();
      audio.siren(undefined);
      policeBanner?.show("idle");
      policeModel?.clear();
      if (arrestStage) arrestStage.group.visible = false;
      character.group.visible = mode.ground === "walk" && !flight;
      // The arrest scene stops the engine of the car that the player sits in.
      audio.setMode(soundMode(playerNow()));
    },
    restart: () => addPolice(),
  });
  let patrol: Patrol | undefined;
  let custody: Custody | undefined;
  function addPolice() {
    if (!squad) return;
    patrol = policePart.wrap(
      createPatrol(squad, () => gameOptions.current.policeChases),
      {
        nearestTo: () => [],
        distance: () => undefined,
        stopCar: () => undefined,
        rollOver: () => [],
        takeKnocks: () => [],
      },
    );
    custody = policePart.wrap(
      createCustody(arrest, () => gameOptions.current.arrestScene),
      { step: () => [] },
    );
  }
  const policeModel = squad && createPoliceModel();
  if (policeModel) {
    markMovers(policeModel.group);
    scene.add(policeModel.group);
  }
  /** REQ-082: the shapes of their own that damaged cars have besides the parked ones. */
  const otherShapes = () => (npc?.ownShapes ?? 0) + (policeModel?.ownShapes ?? 0);
  /** The police cars as drawn, the nearest to the player first. */
  let policeDrawn: readonly PolicePose[] = [];
  const policeBanner = squad && createPoliceBanner(document.body);
  // REQ-061: the arrest scene after a catch. Its figures are in the scene, hidden, from the start.
  const arrest = createArrest({ heightAt: world.heightAt, seed: 3 });
  addPolice();
  const arrestStage = squad && createArrestStage(document.createElement("canvas"));
  if (arrestStage) {
    markMovers(arrestStage.group);
    scene.add(arrestStage.group);
  }
  /** The view of the running scene, and the player's figure in it as drawn. */
  let arrestView: ReturnType<typeof pickView> | undefined;
  let arrested: Player3D | undefined;
  trackHudBottom(hudHeader);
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
      people: walkers,
      storage: () => window.localStorage,
      scene,
      header: hudHeader,
      canvas: document.createElement("canvas"),
      anisotropy: renderer.capabilities.getMaxAnisotropy(),
      touch: touchShown,
    });
  let missions = errandPart.run(makeMissions, undefined);
  await nextTurn();
  // REQ-058: the chosen vehicle. Only its model is in the scene. The others are built ahead in
  // small steps between the frames, and their shaders compile in the background (REQ-073).
  const carPaint = manual ? undefined : createCarPaint(() => window.localStorage);
  const vehicleModels = createBuildAhead(
    VEHICLES.map(({ id }) => id),
    buildVehicle,
    ({ root }) => {
      markMovers(root);
      // settleStart compiles the first one with the rest of the scene.
      if (garage.parent) renderer.compile(root, camera, scene);
    },
  );
  const garage = new Group();
  function showVehicle({ id }: VehicleSpec) {
    const model = vehicleModels.take(id);
    if (carPaint) model.paint(carPaint.current.hex);
    garage.add(model.root);
    audio.vehicle(carAudioOptions(model.spec));
    return model;
  }
  const vehicleChoice = manual ? undefined : createVehicleChoice(() => window.localStorage);
  let vehicle = showVehicle(vehicleChoice?.current ?? redHatchback);
  await nextTurn();
  const trafficCars = () => ofPeople((people) => people.simulation.carBoxes());
  /** The people in the streets, the drivers of hit cars among them. */
  const peopleNear = () => ofPeople((people) => people.simulation.everybody());
  const ownVehicle = () => ({ car, spec: vehicle.spec });
  /** Everything solid beside the map; name the kinds that do not count (src/game/bodies.ts). */
  const bodiesNow = createBodies({
    traffic: trafficCars,
    wrecks: () => ofPeople((people) => people.simulation.wreckBoxes()),
    vehicle: ownVehicle,
    parked: breakables.standingCars,
    police: () => patrol?.boxes ?? [],
    people: peopleNear,
    walker: () => walker,
    picnic: () => picnic,
  });
  const canStand = (x: number, z: number) =>
    world.area.contains(x, z) && isStandable(world.collider, x, z, RADIUS);
  const walkerWorld = createWalkerWorld({
    collider: world.collider,
    contains: world.area.contains,
    heightAt: world.heightAt,
    vehicle: ownVehicle,
    bodiesNow,
    observe: recordPlayer,
  });
  const [spawnX, , spawnZ, heading] = world.spawn;
  // A stored tank is so long that the player starts beside it.
  const start = stepAside({ x: spawnX, z: spawnZ }, car, vehicle.spec, RADIUS, canStand);
  let walker = spawnWalker(start?.x ?? spawnX, start?.z ?? spawnZ, heading, walkerWorld);
  let previousWalker = walker;
  // Held R time not yet turned into a whole health point (REQ-030).
  let repairCarry = 0;
  const fpsMeter = createFpsMeter();
  let fps: FpsReading | undefined;
  // REQ-072: as the maps, the box is not in the reference pictures of the scenes.
  const fpsBox = manual ? undefined : createFpsBox(hudLayer);
  fpsBox?.setSize(displayOptions.current.fpsBox);
  // The time that the page was hidden is no slow frame.
  document.addEventListener("visibilitychange", () => fpsMeter.pause(performance.now()));
  const walkerFrame = blendWalker(walker, walker, 0);
  /** Puts the walker on their feet at a place, or at the height `y` in the air. */
  function placeWalker(spot: { x: number; z: number }, heading: number, y?: number) {
    walker = previousWalker = standWalker(spot, heading, walkerWorld, walkerFrame, y);
  }
  /** How far the smoothed ground of the gait lies above the drawn one (m). */
  let figureRaise = 0;
  let orbit: Orbit = { yaw: heading, pitch: 0.35, distance: 6 };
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
  let picnic: PicnicState = IDLE_PICNIC;
  const seatedPose = createFigurePose();
  // The pogo stick (REQ-047): on it while pogo is set. The walker keeps its place in step.
  const stick = createPogoModel();
  markMovers(stick.group);
  stick.group.visible = false;
  scene.add(stick.group);
  let pogo: PogoState | undefined;
  let previousPogo: PogoState | undefined;
  const pogoFrame: PogoFrame = { x: 0, y: 0, z: 0, heading: 0, spring: 0 };
  const riderPose = createFigurePose();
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
  let chute: Chute | undefined;
  /** The pogo stick went up in the airplane and comes back on the ground (REQ-047). */
  let pogoInBag = false;
  // The vehicle stays last: three.js picks the shadow shaders by the order of the objects, and a
  // vehicle before the police car would compile one more when the police car first shows.
  scene.add(garage);
  const planeWorld: PlaneWorld = {
    solids: createSolids({ ...world.solids, groundAt: world.heightAt }),
    limit(spot) {
      if (world.area.contains(spot.x, spot.z)) return;
      Object.assign(spot, world.area.clampFlyTarget(spot.x, spot.z, FLY_MARGIN));
    },
  };
  let flight: ReturnType<typeof takeOff> | undefined;
  function takeOff(from: { x: number; z: number }, heading: number) {
    const plane = launchPlane(from, heading, planeWorld);
    const pose = { ...plane.last };
    return { plane, pose, view: newPlaneCamera(heading) };
  }
  /** Off the stick without a step: the caller places the walker. */
  function leavePogo() {
    pogo = undefined;
    previousPogo = undefined;
  }
  const propWorld = new Vector3();
  function propPosition(prop: Object3D) {
    if (!picnicModel.group.visible || !prop.visible) return undefined;
    const { x, y, z } = prop.getWorldPosition(propWorld);
    return { x, y, z };
  }

  const phases = WHEEL_NAMES.map(() => 0);
  const separation: NonNullable<Parameters<VehicleModel["showDamage"]>[2]> = {
    detach: (name, hinge) => {
      panelDebris.detach(name, hinge, car, tearHit);
      audio.impact("debris", tearHit?.impactSpeed ?? Math.abs(car.speed));
    },
    shatter: (_name, pane) => {
      panelDebris.shatter(pane, car);
      audio.impact("glass", tearHit?.impactSpeed ?? Math.abs(car.speed));
    },
  };
  const pressing = createPressing((kind, gain) => audio.crash(kind, gain));
  const placeCar = (seconds: number) => {
    const { crushes } = vehicle.spec;
    const hit = crushes
      ? [...ofPeople((people) => people.simulation.wrecks), ...breakables.shoved()]
      : [];
    pressing.step(hit, seconds);
    vehicle.place(car, crushes ? tankGround(car, hit, world.heightAt) : world.heightAt, seconds);
    vehicle.aim?.(car, breakables.grid, seconds);
  };
  placeCar(0);
  let chase: ChaseCameraState | undefined;
  /** Sets the field of view of the projection, and the particle size that depends on it. */
  function setFov(fov: number) {
    if (camera.fov === fov) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    effects.setViewport(renderer.getDrawingBufferSize(drawingBuffer).y, fov);
  }
  /** Puts a fresh car at a pose, with full health (test hooks). */
  function resetCar(pose: CarPose, speed = 0) {
    session = newCarSession(pose);
    session = { ...session, car: { ...session.car, speed } };
    car = session.car;
    phases.fill(0);
    vehicle.repair();
  }
  /** REQ-058: a new vehicle in place of the old one. Returns why it cannot be changed here. */
  function changeVehicle(id: string): string | undefined {
    const next = vehicleSpec(id);
    if (next === vehicle.spec) return undefined;
    cancelCall();
    if (custody?.busy) return "Not now: the police hold you. Choose again when they have gone.";
    // On foot the player steps aside for a bigger vehicle, but not from a picnic or the pogo stick.
    const free = (x: number, z: number) =>
      picnic.phase === IDLE_PICNIC.phase && !pogo && canStand(x, z);
    const walking = currentMode(mode) === "walk" && !chute;
    const aside = walking ? stepAside(walker, car, next, RADIUS, free) : walker;
    const problem = swapProblem(car, next, {
      wrecked: session.wreck !== undefined,
      // What the tank stands on breaks under its weight (breakUnder in src/car/breakThrough.ts).
      blocked: (spec) =>
        isBlocked(breakables.grid, car, spec, spec.crushes ? breakables.gives : undefined),
      others: bodiesNow({ without: ["vehicle", "parked", "people", "walker"] }),
      walkerFits: () => aside !== undefined,
    });
    if (problem) return problem;
    vehicleChoice?.set(id);
    garage.remove(vehicle.root);
    vehicle = showVehicle(next);
    const { damage } = session;
    resetCar(car);
    if (patrol?.flashing) session = keepDamage(session, damage);
    applySession(settle(session, breakables.grid, next, breaking.breaks));
    placeCar(0);
    if (aside && aside !== walker) placeWalker(aside, walker.heading);
    chase = undefined;
    return undefined;
  }

  let mode = START_MODE;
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
          orbit = { ...orbit, yaw: heading, pitch: 0.18 };
          showControls("walk");
        },
        left: leaveHouse,
        now: () => performance.now(),
        warn: (error) => guard.missing(`A house has a problem: ${messageOf(error)}`),
      });
  const porchView = porch && createPorchView(document.body);
  /** Out of the door to the place in front of it, or beside a car or a person that stands there. */
  function leaveHouse({ heading }: { readonly heading: number }) {
    placeWalker(stepOut(walker, bodiesNow, canStand), heading + Math.PI);
    orbit = { ...orbit, yaw: heading + Math.PI, pitch: 0.35 };
    showControls("walk");
  }
  // REQ-070: the crows of the sports ground. Their code and sounds load within 250 m of it. Scene
  // mode has none, so its reference pictures stay the same.
  const pitches = readPitches(streetObjects.goals);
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
          solids: planeWorld.solids,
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
  let shadow: NonNullable<Window["__game"]>["shadow"];
  let staticShadowUpdates = 0;
  let startRender: NonNullable<Window["__game"]>["startRender"];
  // The scene-test build fills this in; it stays undefined in the production build.
  let sceneHook:
    Pick<NonNullable<Window["__game"]>, "runScene" | "graphics" | "capture"> | undefined;
  Object.defineProperty(window, "__game", {
    value: Object.freeze({
      get mode() {
        return currentMode(mode);
      },
      get player() {
        return { x: walker.x, z: walker.z };
      },
      get inside() {
        if (!porch) return undefined;
        const { phase, side, stats, house } = porch;
        return { phase, side, stats, ...(house && { house: house.state() }) };
      },
      get cats() {
        return cats.state();
      },
      get crows() {
        if (!yard?.crows) return undefined;
        const { flock, group } = yard.crows;
        return {
          ...{ shown: group.visible, feeds: yard.feeds, throws: yard.throws, ...flock.stats },
          ...{ trust: flock.trust, followers: flock.followers, peanuts: flock.peanuts.length },
          birds: flock.crows.map(({ x, y, z, mode, act }) => ({ x, y, z, mode, act })),
          calls: audio.stats.crowCalls,
          level: audio.stats.crowLevel,
        };
      },
      get picnic() {
        return {
          state: picnic.phase,
          walkerSeated: picnic.phase === "sitting",
          blanket: propPosition(picnicModel.blanket),
          basket: propPosition(picnicModel.basket),
          teapot: propPosition(picnicModel.teapot),
          cups: picnicModel.cups.flatMap((cup) => {
            const position = propPosition(cup);
            return position ? [position] : [];
          }),
          cats: cats.picnicState(),
        };
      },
      get pogo() {
        return (
          pogo && {
            airborne: pogo.airborne,
            height: pogo.y - world.heightAt(pogo.x, pogo.z),
            charge: pogo.charge,
            bounces: pogo.bounces,
            lastJump: pogo.lastJump,
            spring: springCompression(pogo),
          }
        );
      },
      get chute() {
        if (!chute) return undefined;
        const { x, y, z } = chute;
        return { x, y, z, groundY: world.heightAt(x, z) };
      },
      get plane() {
        if (!flight) return undefined;
        const { x, y, z, heading, pitch, bank, vx, vy, vz } = flight.plane;
        return {
          ...{ x, y, z, heading, pitch, bank },
          speed: Math.hypot(vx, vy, vz),
          groundY: world.heightAt(x, z),
          visible: planeModel.group.visible,
          level: audio.stats.propellerLevel,
        };
      },
      get fps() {
        return fps;
      },
      get figure() {
        return {
          // Above the smoothed ground of the gait (REQ-043), so a kerb does not count.
          pelvis: character.rig.pelvis.position.y - figureRaise,
          elbow: -character.rig.arms[0].fore.rotation.x,
          planted: [walker.stride.feet[0].planted, walker.stride.feet[1].planted] as const,
        };
      },
      get render() {
        const { calls, triangles } = renderer.info.render;
        return { calls, triangles };
      },
      get memory() {
        const { geometries, textures } = renderer.info.memory;
        return { geometries, textures, programs: renderer.info.programs?.length ?? 0 };
      },
      get shaderPrograms() {
        return renderer.info.programs?.length ?? 0;
      },
      get startRender() {
        return startRender;
      },
      get shadow() {
        return shadow;
      },
      get staticShadowUpdates() {
        return staticShadowUpdates;
      },
      get car() {
        return {
          x: car.x,
          z: car.z,
          heading: car.heading,
          speed: car.speed,
          ...(manual && {
            slipAngle: car.tyres?.slipAngle ?? 0,
            bodyPitch: vehicle.motion.body.pitch,
          }),
          vehicle: vehicle.spec.id,
          driver: vehicle.root.getObjectByName("driver")?.visible,
          gear: gearLabel(car),
          rpm: car.drive?.rpm ?? 0,
          health: session.damage.health,
          ...conditionOf(session.damage),
          panelDebris: panelDebris.count,
          glassShards: panelDebris.shards,
          dentedParts: vehicle.wear.originals.size,
          debris: panelDebris.pieces,
          sparks: scrape.sparks,
          scrapeMarks: scrape.marks,
          wreck: session.wreck !== undefined,
          explosions,
          respawns,
          surface: world.roads?.surfaceAt(car.x, car.z),
          colour: vehicle.wear.looks[0]?.material.color.getHex(),
        };
      },
      get jumps() {
        return {
          ramps,
          longest: jumpNotice.longest,
          flight: car.flight,
          tyreMarks: stunts?.marks ?? 0,
          tracks: stunts?.tracks ?? 0,
          softGround: softGround && car.flight === undefined ? softAt(car.x, car.z) : undefined,
          squeal: audio.stats.squealLevel,
        };
      },
      get missions() {
        return missions?.state;
      },
      get options() {
        return gameOptions.current;
      },
      get police() {
        if (!patrol) return undefined;
        const cars = policeDrawn.map(({ x, z, heading }) => ({ x, z, heading }));
        const { act, seconds } = arrest;
        return {
          phase: patrol.phase,
          hits: patrol.hits,
          car: cars[0],
          cars,
          arrest: act &&
            arrested && {
              act,
              seconds,
              figure: { x: arrested.x, y: arrested.y, z: arrested.z, shown: arrested.shown },
              officers: arrest.officers.map(({ x, z, shown }) => ({ x, z, shown })),
            },
          siren: audio.stats.sirenLevel,
          gap: patrol.gap,
        };
      },
      get ticks() {
        return frame.now.ticks;
      },
      get drawn() {
        return { ...frame.drawn };
      },
      get orbit() {
        return { ...orbit };
      },
      get touch() {
        return {
          shown: document.body.classList.contains("touch-active"),
          stick: { ...touch.stick },
          held: [...touch.held].sort(),
        };
      },
      get npc() {
        return npc?.stats;
      },
      get profile() {
        if (!profile) return undefined;
        return {
          sections: profile.summary(),
          counts: profile.counts(),
          reset() {
            profile.reset();
            submitted = undefined;
          },
          prepare: prepareProfile,
          resume: runAnimation,
          row: () => profile.row(),
          memory: renderer.info.memory,
          settle: settleStart,
          frames: frame.loop,
          /** What tests/perf/layerCount.ts needs to count the work of each layer. */
          view: {
            ...{ renderer, scene, camera, sun: sun.shadow.camera },
            layerOf: layerNames(layerGroups(), STATIC_SHADOW_LAYER),
            target: (width: number, height: number) =>
              new WebGLRenderTarget(width, height, { stencilBuffer: true }),
          },
          /** Puts the car on its way without a new car: the drives of tests/perf follow a path. */
          place(pose: CarPose & { speed: number }) {
            car = { ...car, ...pose };
            session = { ...session, car };
          },
        };
      },
      get audio() {
        return { muted: audio.muted, started: audio.started, ...audio.stats, probe: audio.probe() };
      },
      get streetLife() {
        return streetLife && { aspect: streetLife.aspect };
      },
      get posts() {
        return {
          ...posts.counts(),
          knocked: posts.knocked().map((index) => {
            const { kind, ref, x, z } = posts.posts[index] as Post;
            const { stage, tilt, landed } = posts.state(index);
            const obstacle = breakables.hasPost(x, z);
            return { kind, ref, x, z, stage, tilt, landed, obstacle };
          }),
        };
      },
      get broken() {
        return {
          pieces: pieces.count,
          trees: breakables.hurtTrees,
          things: breakables.breaks.map(
            ({ kind, point: [x, z], speed, barrier, fallen, parked }) => ({
              kind,
              x,
              z,
              kmh: speed * 3.6,
              ...(barrier && { from: barrier.from, to: barrier.to }),
              ...(fallen && { tilt: fallen.state.tilt, landed: fallen.state.landed }),
              ...(fallen?.shift && {
                foot: [fallen.x + fallen.shift[0], fallen.z + fallen.shift[1]] as const,
                toward: fallen.state.toward,
              }),
              ...(parked !== undefined && { car: breakables.parkedCars()[parked] }),
            }),
          ),
          parked: breakables.shoved().map((one) => {
            const { x, z } = one.body;
            return { id: one.id, x, z, height: wreckHeight(one) };
          }),
        };
      },
      get hull() {
        const { root } = vehicle;
        const body = root.getObjectByName("body");
        return { y: root.position.y + (body?.position.y ?? 0), pitch: 0 - (body?.rotation.x ?? 0) };
      },
      get effects() {
        return { particles: effects.particleCount, glow: effects.glowCount };
      },
      get camera() {
        // The field of view of the projection drawn, not only the camera's setting.
        const focal = camera.projectionMatrix.elements[5];
        return {
          fov: (360 / Math.PI) * Math.atan(1 / focal),
          projection: camera.projectionMatrix.toArray(),
          height: renderer.getDrawingBufferSize(drawingBuffer).y,
          pointScale: effects.pointScale,
        };
      },
      get runScene() {
        return sceneHook?.runScene;
      },
      get graphics() {
        return sceneHook?.graphics;
      },
      get capture() {
        return sceneHook?.capture;
      },
    }),
  });

  // Test hook (REQ-016 e2e), only with ?teleport in the URL: puts the walker (facing heading,
  // the camera behind it) or the car at x, z, as if it had walked or driven there. The car
  // may start rolling at `speed` m/s (REQ-028 e2e).
  if (new URLSearchParams(window.location.search).has("teleport")) {
    Object.defineProperty(window, "__teleport", {
      value(who: "walker" | "car", x: number, z: number, heading: number, speed = 0) {
        if (custody?.busy) custody.breakOff();
        if (who === "car") resetCar({ x, z, heading }, speed);
        else if (porch?.house) {
          // In a house: its own frame (src/inside/facts.ts), and the storey in place of the speed.
          porch.house.place(x, z, heading, speed === 1 ? 1 : 0);
          orbit = { ...orbit, yaw: heading + porch.house.facts.heading };
        } else {
          picnic = IDLE_PICNIC;
          leavePogo();
          placeWalker({ x, z }, heading);
          orbit = { ...orbit, yaw: heading };
        }
      },
    });
  }

  const lookAt = new Vector3();
  /** Points the camera of the fly mode without a plane; it stays there. */
  function placeCamera({ eye, target }: SceneCamera) {
    camera.position.set(eye.x, eye.y, eye.z);
    lookAt.set(target.x, target.y, target.z);
    camera.lookAt(lookAt);
  }

  const keys = new Set<string>();
  // Touch controls (REQ-015): the stick walks and steers, a drag on the right looks, a pinch
  // zooms. `touch` keeps the latest stick vector and the held buttons.
  const touch: { stick: TouchInput["stick"]; held: Set<string> } = {
    stick: { x: 0, y: 0 },
    held: new Set(),
  };
  // REQ-071: S twice on foot, or the touch button, calls the car. Scene mode has no call.
  const callHint = createCallHint(document.body);
  const callTap = createDoubleTap("KeyS");
  /** The walker before the first tap, so that the double tap makes no step back. */
  let beforeTap: WalkerState | undefined;
  const callPart = guard.part("car call", {
    off() {
      cancelCall();
      caller = undefined;
    },
  });
  let caller =
    lanes && !manual
      ? createCarCaller({
          graph: lanes,
          spec: () => vehicle.spec,
          grid: () => breakables.grid,
          contains: world.area.contains,
          inHouse: world.collider.insideFootprint,
          seen: (x, z) => sight.canSee(x, z),
          bodies: () => bodiesNow({ without: ["vehicle"] }),
        })
      : undefined;
  caller &&= callPart.wrap(caller, {
    call: () => undefined,
    search: () => undefined,
    step: () => undefined,
  });
  /** Puts the car where its drive has it; the damage comes along. */
  function moveCalled({ pose, speed, arrived }: Arrival) {
    const moved = newCarSession(pose);
    session = { ...moved, car: { ...moved.car, speed }, damage: session.damage };
    car = session.car;
    vehicle.ride?.(car, world.heightAt);
    if (arrived) audio.honk(honkGain(earDistance(car.x, car.z)));
  }
  /** The car that was on its way stays where it is. */
  function cancelCall() {
    if (!caller?.coming) return;
    const { searching } = caller;
    caller.cancel();
    if (searching) return;
    session = { ...session, car: { ...car, speed: 0 } };
    car = session.car;
  }
  function callCar() {
    if (!caller) return;
    const problem = callProblem({
      police: [custody?.busy, patrol?.held].includes(true),
      indoors: porch?.house !== undefined,
      // No vehicle tows yet.
      towing: false,
      airborne: flight !== undefined || chute !== undefined,
      wreck: session.wreck !== undefined,
      coming: caller.coming,
      distance: distanceToCar(walker, car, vehicle.spec),
    });
    if (problem) {
      callHint.show(CALL_HINTS[problem]);
      return;
    }
    answerCall(caller.call(walker));
  }
  /** What the search for the car found; undefined while it goes on in the next picture. */
  function answerCall(answer: CallAnswer | undefined) {
    if (!answer) return;
    if (answer === "nowhere") {
      callHint.show(CALL_HINTS.nowhere);
      return;
    }
    // It leaves its old place at once.
    moveCalled(answer);
    placeCar(0);
    chase = undefined;
  }
  /** Whether the touch button to call the car shows. */
  const callOffered = () =>
    caller !== undefined &&
    currentMode(mode) === "walk" &&
    !chute &&
    porch?.house === undefined &&
    session.wreck === undefined &&
    distanceToCar(walker, car, vehicle.spec) > CALL.near;
  const touchControls: TouchControls = mountTouchControls(
    document.body,
    {
      move(vector) {
        touch.stick = vector;
        if (vector.x !== 0 || vector.y !== 0) picnic = endPicnic(picnic);
      },
      look({ yaw, pitch }) {
        const view = currentMode(mode);
        if (view === "walk") orbit = orbitTurn(orbit, yaw, pitch);
        else if (flight) turnPlaneCamera(flight.view, yaw, pitch);
      },
      zoom(delta) {
        const view = currentMode(mode);
        if (view === "walk") orbit = orbitZoom(orbit, delta);
        else if (flight) zoomPlaneCamera(flight.view, delta);
      },
      button(action, pressed) {
        if (
          action === "fly" ||
          action === "enterCar" ||
          action === "exitCar" ||
          action === "picnic" ||
          action === "pogo" ||
          action === "errand" ||
          action === "door" ||
          action === "feed" ||
          action === "paint" ||
          action === "callCar"
        ) {
          if (!pressed) return;
          if (action === "fly") toggleFlight();
          else if (action === "picnic") togglePicnic();
          else if (action === "pogo") togglePogo();
          else if (action === "errand") pressErrand();
          else if (action === "door") porch?.press();
          else if (action === "feed") yard?.press(false);
          else if (action === "paint") openPaint();
          else if (action === "callCar") callCar();
          else useCar();
        } else if (pressed) touch.held.add(action);
        else touch.held.delete(action);
      },
      hasCar: () => session.wreck === undefined,
      sound(on) {
        if (soundToggles(on, audio.muted)) audio.toggleMute();
        audio.unlock();
      },
      help: openHelp,
      options: openOptions,
      vehicles: openVehicles,
    },
    {
      // In the top corner of a low screen the FPS box is in the way of the buttons (fpsBox.css).
      hud: () => {
        const corner = document.querySelector("#fps");
        return corner && getComputedStyle(corner).getPropertyValue("--fps-corner")
          ? [hudHeader, hudFooter, corner]
          : [hudHeader, hudFooter];
      },
      dial: () => document.querySelector("#speedometer"),
    },
  );
  muteViews.add((muted) => touchControls.setMuted(muted));
  /** Shows the touch buttons and the key help of the mode, and of the pogo stick on foot. */
  function showControls(view: Mode) {
    const indoors = porch?.phase === "inside";
    touchControls.setMode(indoors ? "inside" : touchView(view, pogo !== undefined));
    showControlsLine(indoors ? INSIDE_CONTROLS : controlsText(view, pogo !== undefined));
  }
  function setMode(next: typeof mode) {
    showControls(currentMode(next));
    if (next === mode) return;
    mode = next;
    const view = currentMode(mode);
    if (view !== "walk") picnic = endPicnic(picnic);
    if (view !== "fly") flight = undefined;
    audio.setMode(soundMode(playerNow()));
    planeModel.group.visible = flight !== undefined;
    // The player sits in the plane.
    character.group.visible = mode.ground === "walk" && !flight;
    chase = undefined;
  }
  /** E or the touch Errand button (REQ-050). In the arrest scene no such button does anything. */
  function pressErrand() {
    if (!custody?.busy) errandPart.run(() => missions?.press(), undefined);
  }
  /** V or the touch Fly button (REQ-057): the airplane takes off here, or the player leaves it. */
  function toggleFlight() {
    if (custody?.busy || chute) return;
    if (porch?.refuse()) return;
    const next = pressFly(mode);
    if (next.flying) {
      const driving = mode.ground === "car";
      const from = driving ? planeStart(car, vehicle.spec) : (pogo ?? walker);
      flight = takeOff(from, driving ? car.heading : orbit.yaw);
    } else if (flight) {
      leaveFlight(flight);
    }
    setMode(next);
  }
  /** What a figure in the air must not come down on, and what it must not glide through. */
  function exitWorld(): ChuteWorld {
    const fits = figureFits(bodiesNow);
    return {
      groundAt: world.heightAt,
      touches: (x, y, z, radius) => planeWorld.solids.touch(x, y, z, radius) > 0,
      canStand: (x, z) => canStand(x, z) && fits(x, z),
    };
  }
  /** REQ-071: out of the airplane, on foot; the vehicle stays where it was left. */
  function leaveFlight({ plane }: NonNullable<typeof flight>) {
    pogoInBag = pogo !== undefined;
    leavePogo();
    planeWorld.solids.prepare(plane.x, plane.z);
    const { x, z } = world.area.clampFlyTarget(plane.x, plane.z, 0);
    const exit = exitPlane({ x, y: plane.y, z, heading: plane.heading }, exitWorld());
    if (!exit.chute) {
      standAt(exit.spot ?? { x: spawnX, z: spawnZ }, plane.heading);
      return;
    }
    chute = exit.chute;
    hang(chute);
    orbit = { ...orbit, yaw: plane.heading };
  }
  /** The figure on its own feet at a place, looking ahead. */
  function standAt(spot: { x: number; z: number }, heading: number) {
    placeWalker(spot, heading);
    orbit = { ...orbit, yaw: heading };
    if (!pogoInBag) return;
    pogoInBag = false;
    pogo = mountPogo(walker, walkerWorld);
    previousPogo = pogo;
    showControls(currentMode(mode));
  }
  /** The walker keeps its place under the parachute, so that everything sees the player there. */
  function hang({ x, y, z, heading }: Chute) {
    placeWalker({ x, z }, heading, y);
    chuteModel.group.position.set(x, y, z);
    chuteModel.group.rotation.y = heading;
    chuteModel.group.visible = true;
  }
  /** Fixed steps under the parachute: it sinks and drifts, steered a little (REQ-071). */
  function glide(steps: number, input: MoveInput) {
    const bodies = exitWorld();
    for (let step = 0; step < steps && chute; step++) {
      planeWorld.solids.prepare(chute.x, chute.z);
      const wish = desiredVelocity({ ...input, run: false }, orbit.yaw);
      const next = stepChute(chute, { x: wish.x / WALK_SPEED, z: wish.z / WALK_SPEED }, bodies);
      chute = next.chute;
      hang(chute);
      stepMissions();
      if (!next.landed) continue;
      const { x, z, heading } = chute;
      const yaw = orbit.yaw;
      chute = undefined;
      chuteModel.group.visible = false;
      standAt({ x, z }, heading);
      orbit = { ...orbit, yaw };
    }
  }
  /** Off the pogo stick: the walker stands where the stick is (REQ-047). */
  function dismount() {
    if (!pogo) return;
    placeWalker(pogo, pogo.heading);
    leavePogo();
    showControls(currentMode(mode));
  }
  /** J or the touch Pogo button: on or off the pogo stick on foot (REQ-047). */
  function togglePogo() {
    if (custody?.busy || chute) return;
    if (porch?.refuse()) return;
    const on = pressPogo(pogo !== undefined, currentMode(mode), picnic.phase === "idle");
    if (!on) {
      dismount();
      return;
    }
    if (pogo) return;
    pogo = mountPogo(walker, walkerWorld);
    previousPogo = pogo;
    showControls(currentMode(mode));
  }
  function togglePicnic() {
    if (custody?.busy || chute) return;
    if (porch?.refuse()) return;
    if (picnic.phase !== "idle") {
      picnic = endPicnic(picnic);
      return;
    }
    // P on the pogo stick gets off and lays out the picnic (REQ-047).
    if (currentMode(mode) === "walk") dismount();
    picnic = beginPicnic(picnic, currentMode(mode), () =>
      picnicSite(walker, world.heightAt, world.collider),
    );
    if (picnic.phase !== "idle") {
      // The gesture that started the picnic also releases the current movement request.
      for (const key of keys) {
        if (isMoveKey(key)) keys.delete(key);
      }
      touch.stick = { x: 0, y: 0 };
      placeWalker(walker, picnic.site.yaw);
    }
  }

  showControls(currentMode(mode));
  // ?view=x,y,z,tx,ty,tz starts in fly mode at a fixed camera (screenshots, src/look/view.ts).
  const fixedView = parseView(location.search);
  if (fixedView) {
    setMode(pressFly(mode));
    const [x, y, z] = fixedView.position;
    const [tx, ty, tz] = fixedView.target;
    placeCamera({ eye: { x, y, z }, target: { x: tx, y: ty, z: tz } });
  }

  // F or Enter: get in within 3 m of the car; get out beside the driver door. A moving car
  // then brakes to a stop by itself (see the walk branch of the frame loop).
  function useCar() {
    if (custody?.busy || chute) return;
    if (porch?.refuse()) return;
    if (mode.ground === "walk") {
      // A wreck cannot be driven. Getting in leaves the pogo stick behind (REQ-047).
      const next = pressUse(
        mode,
        canEnterCar(walker, car, vehicle.spec) && session.wreck === undefined,
        false,
      );
      if (next !== mode) leavePogo();
      setMode(next);
      return;
    }
    const spot = car.flight ? undefined : exitPlacement(car, RADIUS, canStand, vehicle.spec);
    const next = pressUse(mode, false, spot !== undefined);
    if (spot && next !== mode) {
      placeWalker(spot, car.heading);
      orbit = { ...orbit, yaw: car.heading };
    }
    setMode(next);
  }

  // Crash, explosion and respawn: dents, the wreck, the ejected player and the new car. Each
  // event is also sent as a "car-event" on window, for the engine sound.
  function onCarEvents(events: readonly CarEvent[]) {
    for (const event of events) {
      if (event.type === "crash") {
        tearHit = { ...event.crash, car: beforeCrash ?? car };
        audio.impact("crash", event.crash.impactSpeed);
        placeCar(0);
        // With car damage off a crash costs nothing and leaves no dent (REQ-052).
        if (event.crash.cost > 0) vehicle.dent(car, event.crash);
        vehicle.showDamage(session.damage, 0, separation);
        if (event.crash.kind === "post") knockPostByCar(event.crash);
        // Parked cars are walls of the car grid, so the crash point tells which one it was.
        const parked =
          event.crash.kind === "building"
            ? parkedCarAt(breakables.parkedCars(), event.crash.point)
            : undefined;
        if (parked !== undefined) countHit("parked", parked);
      } else if (event.type === "crush") {
        crushThing(event);
      } else if (event.type === "roof") {
        landOnCar(event);
      } else if (event.type === "land") {
        audio.wheelThump(stunts?.land(car, vehicle.spec, event.speed) ?? 0);
        jumpNotice.land(event, streetNow);
      } else if (event.type === "explode") {
        explosions += 1;
        vehicle.burn();
        effects.explode({ x: car.x, y: world.heightAt(car.x, car.z), z: car.z }, world.heightAt);
        blastQueued = true;
        if (mode.ground === "car") {
          // The blast ends the arrest scene; the player is thrown out as in any explosion.
          if (custody?.busy) custody.breakOff();
          const free = (x: number, z: number) =>
            canStand(x, z) && distanceToCar({ x, z }, car, vehicle.spec) > RADIUS;
          const spot =
            ejectSpot(car, free, vehicle.spec) ??
            (free(walker.x, walker.z) ? walker : { x: spawnX, z: spawnZ });
          placeWalker(spot, car.heading);
          orbit = {
            ...orbit,
            yaw: Math.atan2(car.x - walker.x, car.z - walker.z) + Math.PI / 6,
          };
          setMode(START_MODE);
        }
      } else {
        respawns += 1;
        vehicle.repair();
        phases.fill(0);
        effects.clear();
        blastQueued = false;
      }
      // The car button shows only while a car can be driven.
      showControls(currentMode(mode));
      window.dispatchEvent(new CustomEvent("car-event", { detail: event }));
    }
  }

  /** REQ-051: a hit of the player's car; the fourth one within 30 s starts a police chase. */
  function countHit(kind: HitKind, id: number) {
    patrol?.hit(kind, id, playerNow().state === "car");
  }

  // REQ-041: a crash into a post bends or breaks it; a broken post leaves the car grid.
  const postPose = new Matrix4();
  function showPost(index: number) {
    const post = posts.posts[index] as Post;
    const state = posts.state(index);
    postMatrix(post, state, world.heightAt, postPose);
    if (post.kind === "streetName") streets.setPostPose(post.ref, postPose);
    else streetLife?.setPostPose(post.kind, post.ref, postPose, state.stage !== "upright");
  }
  /**
   * A hit of `push` m/s at `point` by the player's car or a thrown traffic car (A-38). `normal`
   * points towards the hitter and `travel` is its direction. Returns what became of the post.
   */
  function knockPost(point: PointXZ, normal: PointXZ, push: number, travel: PointXZ) {
    const struck = posts.strike(point, normal, push, travel);
    if (!struck || struck.outcome === "none") return "none";
    const { index, outcome } = struck;
    // A sign or lamp on the same pole bends and falls with it.
    for (const member of posts.pole(index)) {
      const { kind, ref, x, z } = posts.posts[member] as Post;
      if (outcome === "broken") breakables.dropPost(x, z);
      if (kind === "signal") junctions?.darken(ref);
      showPost(member);
    }
    const [x, z] = point;
    // Metal on metal: sparks fly from the bumper along the hit.
    scrape.burst({ x, y: world.heightAt(x, z) + 0.45, z }, Math.round(12 + push * 3), [
      travel[0] * push,
      travel[1] * push,
    ]);
    return outcome;
  }
  function knockPostByCar(crash: CrashContact) {
    const index = posts.find(crash.point);
    const travel = travelOf(beforeCrash ?? car);
    const outcome = knockPost(crash.point, crash.normal, crash.impactSpeed, travel);
    if (index === undefined || outcome === "none") return;
    // Every post of a pole counts as the same object.
    countHit((posts.posts[index] as Post).kind, posts.pole(index)[0] as number);
  }
  /** One fixed step of the bending and falling posts: their poses, sparks and dust. */
  function stepPosts() {
    const { moved, bounces } = posts.step(STEP);
    for (const index of moved) showPost(index);
    for (const { index, rate } of bounces) {
      const post = posts.posts[index] as Post;
      const state = posts.state(index);
      const [x, z] = postTip(post, state);
      const tip = rate * post.height;
      const ground = world.heightAt(x, z);
      scrape.burst({ x, y: ground + 0.05, z }, Math.min(90, Math.round(tip * 6)), [
        state.toward[0] * tip * 0.3,
        state.toward[1] * tip * 0.3,
      ]);
      const dust = Math.min(24, Math.round(3 + tip * 2));
      effects.dust({ x, y: ground, z }, dust);
      const mx = (x + post.x) / 2;
      const mz = (z + post.z) / 2;
      effects.dust({ x: mx, y: world.heightAt(mx, mz), z: mz }, Math.round(dust / 2));
    }
  }

  // REQ-058: a post or a parked car under the tank leaves the car grid, so it is crushed once.
  function crushThing(event: Extract<CarEvent, { type: "crush" }>) {
    const { kind, x, z, speed, obstacle } = event;
    const travel = travelOf(car);
    const impactSpeed = crushPush(kind, speed);
    const index = breakables.drop(obstacle);
    effects.bump(crashStrength(speed) / 2);
    if (kind === "post") {
      const post = posts.posts.find((one) => Math.hypot(one.x - x, one.z - z) < 0.01);
      if (!post) return;
      const point = [x - travel[0] * post.radius, z - travel[1] * post.radius] as const;
      knockPostByCar({ kind, point, normal: [-travel[0], -travel[1]], impactSpeed });
      return;
    }
    effects.dust({ x, y: world.heightAt(x, z), z }, 14);
    audio.impact("crash", impactSpeed);
    if (index === undefined) return;
    streetLife?.showShoved(breakables.shoved(), otherShapes());
    countHit("parked", index);
  }

  /** REQ-067: the car came down on another one; its own share of the hit is a crash event. */
  function landOnCar({ roof: { kind, id }, point, speed }: Extract<CarEvent, { type: "roof" }>) {
    effects.bump(crashStrength(speed));
    if (kind === "police") return;
    if (kind === "parked") breaking.press(id, point, speed, vehicle.spec.mass);
    else npc?.landOn(id, point, speed, vehicle.spec);
    countHit(kind, id);
  }

  function applySession(step: ReturnType<typeof stepCarSession>) {
    session = step.session;
    car = session.car;
    onCarEvents(step.events);
  }

  window.addEventListener("traffic-crash", ({ detail }) => {
    // REQ-039: a strong hit shakes the camera, briefly and a little.
    effects.bump(crashStrength(detail.impactSpeed));
    if (detail.id !== undefined) countHit("traffic", detail.id);
    beforeCrash = car;
    applySession(reportCarCrash(session, detail, gameOptions.current.carDamage, vehicle.spec));
  });

  // Help (REQ-048): H or the touch ? button opens it, H or Esc closes it. About (REQ-053):
  // I or the About button in the help opens it, I or Esc closes it. Options (REQ-052): the same
  // with O, the Options button in the help and Game options in the touch settings. What's new
  // (REQ-055): the same with L and its button in the help. Sources (REQ-009): the HUD button opens
  // every dataset and code credit. Only one is open at a time: the help closes first for the others.
  // The game keeps running behind them; the keys and touch controls held are let go. All of them
  // load after the start (REQ-073).
  const menus = createLater({
    load: async () => {
      const { createDialogs } = await import("./ui/dialogs");
      return createDialogs({
        containers: { help: helpContainer, sources: sourcesContainer },
        version: version.trim(),
        open: {
          onSources: openSources,
          onAbout: openAbout,
          onOptions: openOptions,
          onChangelog: openChangelog,
          onVehicles: openVehicles,
          onMap: openMap,
        },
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
        },
        vehicles: VEHICLES,
        chosen: { vehicle: vehicle.spec.id, colour: carPaint?.current.id ?? "" },
        colours: CAR_COLOURS,
        onVehicle: changeVehicle,
        onColour(id) {
          if (!carPaint) return;
          carPaint.set(id);
          vehicle.paint(carPaint.current.hex);
        },
        attribution: world.attribution,
      });
    },
    failed(error, asked) {
      guard.missing(`The menus did not load: ${messageOf(error)}`);
      if (asked) callHint.show(notLoaded("The menu"));
    },
  });
  sourcesButton.addEventListener("click", openSources);
  sourcesButton.hidden = false;
  const sourcesOpen = () => menus.now?.sources.open === true;
  const openName = (): OpenOverlay =>
    maps?.dialog.open
      ? "map"
      : (["help", "about", "options", "changelog", "paint", "vehicles"] as const).find(
          (name) => menus.now?.[name].open,
        );
  function openOverlay(dialog: HTMLDialogElement) {
    keys.clear();
    callTap.reset();
    touchControls.release();
    dialog.showModal();
  }
  /**
   * Opens a dialog in place of the help, now or when it has loaded, unless another one is open. The
   * player may be elsewhere by then, so `may` is asked at that moment.
   */
  function openMenu(name: keyof Dialogs, may = () => true) {
    menus.use((dialogs) => {
      if (!may()) return;
      dialogs.help.close();
      if (openName() || sourcesOpen()) return;
      // showModal remembers this focus and restores it when the dialog closes.
      if (name === "sources") sourcesButton.focus();
      openOverlay(dialogs[name]);
    });
  }
  function openSources() {
    openMenu("sources");
  }
  function openHelp() {
    openMenu("help");
  }
  function openAbout() {
    openMenu("about");
  }
  function openOptions() {
    openMenu("options");
  }
  function openChangelog() {
    openMenu("changelog");
  }
  function openVehicles() {
    openMenu("vehicles", () => !porch?.refuse());
  }
  /** M, the Map button in the help or a tap on the minimap (REQ-063). */
  function openMap() {
    if (!maps) return;
    menus.now?.help.close();
    openOverlay(maps.dialog);
  }
  /** C or the touch Paint button: only while the car stands at a car repair shop (REQ-050). */
  function openPaint() {
    const atWorkshop = () => missions?.state.workshop !== undefined;
    if (atWorkshop()) openMenu("paint", atWorkshop);
  }

  // The minimap (REQ-054): N or the touch Map button shows and hides it. Scene mode of the
  // test build has none, so the reference pictures show the 3D view alone.
  const mapPart = guard.part("maps", {
    off() {
      maps?.dialog.close();
      for (const id of ["map", "minimap", "minimap-button"])
        document.querySelector(`#${id}`)?.remove();
      minimap = maps = undefined;
    },
  });
  let minimap =
    world.roads && lanes && !manual
      ? createMinimap({
          roads: world.roads,
          container: hudHeader,
          anchor: sourcesButton,
          lights: lightJunctions(streetData?.signals ?? [], junctions?.junctionOfSignal ?? []),
          pixelRatio: window.devicePixelRatio,
          textScale: () => textScale.factor,
          shown: minimapDefault(location.search, matchMedia("(any-pointer: fine)").matches),
          onOpen: openMap,
        })
      : undefined;
  Object.defineProperty(window, "__minimap", { get: () => minimap?.state });
  // The big map (REQ-063) and the route to the goal, which the minimap shows too.
  const mapContainer = document.createElement("div");
  mapContainer.id = "map";
  helpContainer.after(mapContainer);
  let maps =
    minimap && world.roads && lanes
      ? createMaps({
          minimap,
          container: mapContainer,
          bounds: world.area.bounds,
          clamp: (x, z) => world.area.clampFlyTarget(x, z, 0),
          inHouse: world.collider.insideFootprint,
          roads: world.roads,
          houses: world.outlines,
          graph: lanes,
          streets: streets.lines,
          places,
          lights: lightJunctions(streetData?.signals ?? [], junctions?.junctionOfSignal ?? []),
          pixelRatio: window.devicePixelRatio,
          textScale: () => textScale.factor,
          now: () => performance.now(),
        })
      : undefined;
  Object.defineProperty(window, "__map", { get: () => maps?.state });
  /** REQ-062: on foot the view is up, as on the screen; the walker turns with every step. */
  const mapUp = () =>
    flight?.pose.heading ?? (playerNow().state === "car" ? car.heading : orbit.yaw);
  // The speedometer (REQ-064). As the minimap, it is not in the reference pictures of the scenes
  // and not in the profiling run.
  const dialPart = guard.part("speedometer", {
    off() {
      document.querySelector("#speedometer")?.remove();
      document.body.classList.remove("speedometer-shown");
      speedometer = undefined;
    },
  });
  let speedometer =
    manual || profile
      ? undefined
      : createSpeedometer(
          document,
          () => window.localStorage,
          () => textScale.factor,
        );
  Object.defineProperty(window, "__speedometer", { get: () => speedometer?.state });
  /** What the speedometer has not seen yet: simulated seconds and driven metres. */
  const undialed = { seconds: 0, driven: 0 };

  // Enter and Space press a focused button only after Tab; any other game key ends that.
  let navigating = false;
  const onControl = (event: KeyboardEvent) =>
    event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement;
  window.addEventListener("keydown", (event) => {
    if (sourcesOpen()) return;
    const open = openName();
    const step = overlayStep(open, event);
    // Other keys reach the open dialog (Tab, Enter, Space press its buttons), not the game.
    if (step === "dialog") return;
    if (step !== "game") {
      event.preventDefault();
      if (step === "close") (open === "map" ? maps?.dialog : open && menus.now?.[open])?.close();
      else if (step === "open-help") openHelp();
      else if (step === "open-options") openOptions();
      else if (step === "open-changelog") openChangelog();
      else if (step === "open-vehicles") openVehicles();
      else if (step === "open-map") openMap();
      else openAbout();
      return;
    }
    // Esc closes the result of an errand while no dialog is open (REQ-050).
    if (event.code === "Escape" && errandPart.run(() => missions?.closeResult(), false)) return;
    if (isMinimapToggle(event)) {
      mapPart.run(() => minimap?.toggle(), undefined);
      return;
    }
    const route = routeKey(navigating, event.code, onControl(event));
    navigating = route.navigating;
    if (route.toPage) return;
    if (!isGameKey(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (
      event.code === FLY_KEY ||
      event.code === PICNIC_KEY ||
      event.code === POGO_KEY ||
      event.code === ERRAND_KEY ||
      // C sinks while flying (REQ-057).
      (event.code === PAINT_KEY && !mode.flying) ||
      isUseKey(event.code)
    ) {
      if (event.repeat) return;
      if (event.code === FLY_KEY) toggleFlight();
      else if (event.code === PICNIC_KEY) togglePicnic();
      else if (event.code === POGO_KEY) togglePogo();
      else if (event.code === ERRAND_KEY) {
        // At a door E is the door, on the sports ground it feeds the crows, everywhere else it is
        // the errand (REQ-065, REQ-070, src/inside/doorKey.ts).
        if (!porch?.press() && !yard?.press(errandWaits(missions?.state))) pressErrand();
      } else if (event.code === PAINT_KEY) openPaint();
      else useCar();
      return;
    }
    if (isMoveKey(event.code) && picnic.phase !== "idle") {
      if (event.repeat) return;
      picnic = endPicnic(picnic);
    }
    // REQ-071: S tapped twice on foot calls the car.
    if (!caller || currentMode(mode) !== "walk" || pogo || chute || typing(event.target)) {
      callTap.reset();
    } else {
      const tap = callTap.down(event.code, event.repeat, event.timeStamp);
      if (tap === "first") beforeTap = walker.speed === 0 ? walker : undefined;
      if (tap === "second") {
        // The first tap may have begun a step back: the figure is where it was.
        if (beforeTap) {
          walker = beforeTap;
          previousWalker = beforeTap;
        }
        callCar();
      }
      if (tap === "second" || tap === "held") return;
    }
    keys.add(event.code);
  });
  window.addEventListener("keyup", (event) => {
    keys.delete(event.code);
    // A button can also be pressed by the Space keyup; keep it for the handbrake.
    if (
      !sourcesOpen() &&
      !openName() &&
      !navigating &&
      event.code === "Space" &&
      onControl(event)
    ) {
      event.preventDefault();
    }
  });
  window.addEventListener("blur", () => {
    keys.clear();
    callTap.reset();
  });

  // On foot and in the airplane: drag to look around, wheel to zoom.
  let drag: { id: number; x: number; y: number } | undefined;
  const canvas = renderer.domElement;
  canvas.addEventListener("pointerdown", (event) => {
    if ((currentMode(mode) !== "walk" && !flight) || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (flight) turnPlaneCamera(flight.view, -dx * DRAG_RATE, dy * DRAG_RATE);
    else orbit = orbitDrag(orbit, dx, dy);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  const endDrag = () => {
    drag = undefined;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (currentMode(mode) !== "walk" && !flight) return;
      event.preventDefault();
      if (flight) zoomPlaneCamera(flight.view, event.deltaY);
      else orbit = orbitZoom(orbit, event.deltaY);
    },
    { passive: false },
  );

  // A slow GPU (software WebGL in CI) shows fewer frames instead of falling seconds behind the
  // input.
  const inFlight = createFramesInFlight(gl);

  let effectSeconds = 0;
  function playWheelThumps() {
    const travel = (car.speed * STEP) / (2 * Math.PI * vehicle.spec.wheelRadius);
    WHEEL_NAMES.forEach((name, index) => {
      const bent = session.damage.wear?.wheels[name] ?? 0;
      const locked = name.startsWith("rear") && car.tyres?.rearLocked;
      const { phase, turns } = wheelRotation(phases[index] ?? 0, locked ? 0 : travel);
      phases[index] = phase;
      for (let turn = 0; turn < turns && bent > 0; turn++) audio.wheelThump(bent);
    });
  }

  /** One fixed step of the sparks and road marks of the loose bumpers (REQ-038). */
  function stepScrape() {
    scraping =
      session.wreck === undefined && vehicle.panelsComeOff && !car.flight
        ? scrapeSources(session.damage, car, world.roads?.surfaceAt ?? (() => "carriageway"))
        : [];
    scrape.step(STEP, scraping);
  }

  /** One fixed step of the police chase (REQ-051), after the step of the player's car. */
  const stepPolice = () => policePart.run(() => patrol && runPatrol(patrol), undefined);
  function runPatrol(patrol: Patrol) {
    const player = playerNow();
    const driving = player.state === "car";
    const { canSee } = sight;
    patrol.step({
      driving,
      player,
      longer: driving ? longerBy(vehicle.spec) : 0,
      afoot: onFoot(player),
      hidden: player.state === "inside",
      blanket: blanketOf(picnic),
      // The car grid has the parked cars; the people and the blanket come on their own.
      boxes: () => bodiesNow({ without: ["parked", "police", "people", "walker", "picnic"] }),
      people: peopleNear,
      traffic: trafficCars,
      canSee,
      scene: custody?.scene,
    });
    // The police cars knock posts over by the rules of the player's car (REQ-041).
    for (const pose of patrol.poses) {
      if (!pose.post) continue;
      knockPost(pose.post.point, pose.post.normal, pose.post.impactSpeed, travelOf(pose));
    }
    stepArrest(patrol);
  }

  const room = arrestRoom(
    (x, z, radius) => world.area.contains(x, z) && isStandable(world.collider, x, z, radius),
    () => bodiesNow({ without: ["people", "walker", "picnic"] }),
  );
  /** Everybody stands: the scene may begin (REQ-061). */
  const allStand = (police: Patrol) =>
    Math.abs(playerNow().speed) < 0.2 && Math.abs(police.pose?.speed ?? 0) < 0.2;

  /** The place of the scene; on foot the player leaves the pogo stick and the picnic. */
  function arrestPlace(police: Patrol) {
    const driving = mode.ground === "car";
    if (!driving) {
      dismount();
      picnic = endPicnic(picnic);
    }
    room.refresh();
    const setting = arrestSetting({
      walker,
      vehicle: driving ? { car, spec: vehicle.spec } : undefined,
      cars: police.nearestTo(driving ? car : walker),
      free: room.free,
    });
    if (!setting) return undefined;
    const view = viewOf(setting.figure, police);
    // From high above, nobody can walk through the picture.
    const low = view.eye.y < view.target.y + 3;
    return { ...setting, view, viewer: low ? view.eye : undefined };
  }

  function playCue(cue: ArrestCue) {
    const { x, z } = cue;
    const level = honkGain(earDistance(x, z));
    if (cue.kind === "dust") effects.dust({ x, y: world.heightAt(x, z), z }, 8);
    else if (cue.kind === "thump") audio.crash("baton", level);
    else if (cue.kind === "whistle") audio.crash("whistle", level);
    else audio.shout(0.6 * level);
  }

  /** One fixed step of the arrest scene (REQ-061), after the step of the chase. */
  function stepArrest(police: Patrol) {
    // The part can end in the middle of this step (REQ-080).
    const now = custody;
    if (!now) return;
    const before = arrest.running;
    if (before) room.refresh();
    const cues = now.step({
      phase: police.phase,
      standing: () => allStand(police),
      setting: () => {
        const place = arrestPlace(police);
        arrestView = place?.view;
        return place;
      },
    });
    if (custody !== now) {
      // The scene can have begun after the part went off.
      arrest.stop();
      arrestView = undefined;
      return;
    }
    cues.forEach(playCue);
    // The engine stops and the door opens.
    if (!before && now.place && mode.ground === "car") audio.setMode("walk");
    if (!arrest.running && !now.busy && !now.released) arrestView = undefined;
    // People nearby stop and watch (REQ-028).
    const { place } = now;
    if (place && Math.round(arrest.seconds / STEP) % 120 === 1) {
      peoplePart.run(() => npc?.simulation.alarm(place.x, place.z), undefined);
    }
    if (now.released) endArrest(now.released);
  }

  /** The best view of a figure at a place, clear of walls, trees and vehicles. */
  function viewOf({ x, z }: { x: number; z: number }, police: Patrol) {
    planeWorld.solids.prepare(x, z);
    return pickView({
      figure: { x, y: world.heightAt(x, z), z },
      police: police.nearestTo({ x, z })[0] ?? { x, z },
      camera: camera.position,
      vehicles: [
        // Cars have a height of their own; a railing and a tree on the ground count as this high.
        ...bodiesNow({ without: ["vehicle", "people", "walker", "picnic"] }).map((box) => ({
          ...box,
          height: box.height ?? 1.6,
        })),
        {
          ...{ x: car.x, z: car.z, heading: car.heading, height: vehicle.spec.height },
          ...{ halfLength: vehicle.spec.length / 2, halfWidth: vehicle.spec.width / 2 },
        },
      ],
      solid: (px, py, pz) => planeWorld.solids.touch(px, py, pz, 0.3) > 0,
    });
  }

  /** The player is free beside the vehicle, with the camera on the side where it was. */
  function endArrest({ x, z, heading }: NonNullable<Custody["released"]>) {
    placeWalker({ x, z }, heading);
    if (arrestView) {
      orbit = { ...orbit, yaw: Math.atan2(x - arrestView.eye.x, z - arrestView.eye.z) };
    }
    if (mode.ground === "car") setMode(START_MODE);
  }

  /** The police cars, their banner and the siren, once per frame. */
  function drawPolice(patrol: Patrol, ticks: number) {
    policeDrawn = patrol.nearestTo(playerNow());
    policeModel?.update(patrol.places, camera.position, patrol.flashing, ticks * STEP);
    policeBanner?.show(patrol.phase);
    audio.siren(patrol.distance(playerEar(playerNow())));
  }

  /** One fixed step of the missions (REQ-050), with the pose of the player in that step. */
  const stepMissions = () => errandPart.run(() => missions && playMissions(missions), undefined);
  function playMissions(missions: MissionGame) {
    const { state, x, z, speed } = playerNow();
    // Under the parachute nobody reaches a checkpoint.
    const at = state === "chute" ? "fly" : currentMode(mode);
    const place = porch?.house
      ? errandPlace(porch.house.facts.place, missions.state.target, { x, z })
      : { mode: at, x, z };
    missions.step({ ...place, pogo: state === "pogo", speed });
  }

  /** REQ-081: the police cars, and hit cars on their wheels, leave tracks on soft ground too. */
  function followOthers() {
    if (!stunts) return;
    patrol?.places.forEach((pose, i) => pose && stunts.follow(i, pose));
    for (const { id, body } of ofPeople((people) => people.simulation.wrecks)) {
      const rolls = body.face === "wheels" && Math.hypot(body.vx, body.vz) > ROLLING;
      if (!rolls || bottomHeight(body, world.heightAt) > ON_WHEELS) continue;
      stunts.follow(id < 0 ? id : MOST_POLICE + id, {
        x: body.x,
        z: body.z,
        heading: bodyHeading(body),
      });
    }
  }

  // Fixed steps of the car with its damage. A car left while moving brakes to a stop by
  // itself, the handbrake on; a wreck burns out and a new car appears at the spawn.
  function moveCar(steps: number, view: Mode) {
    const driving = view === "car";
    // On foot the steps of the walker, which come after these, step the missions.
    const stepOthers = () => {
      const { length, width, crushes } = vehicle.spec;
      profile?.begin("breakables");
      const hull = { ...car, length, width, crushes };
      breaking.step(STEP, hull);
      if (driving) readSoftGround();
      followOthers();
      stunts?.step(STEP, car, vehicle.spec);
      profile?.end("breakables");
      profile?.begin("police");
      stepPolice();
      profile?.end("police");
      if (view !== "walk") stepMissions();
    };
    profile?.begin("car");
    // REQ-071: the called car drives by itself; anything else that happens to the player ends that.
    const waiting = view === "walk" && !chute && !custody?.busy && !patrol?.held;
    if (!waiting || session.wreck !== undefined) cancelCall();
    // Until a place is found, the car stays in its own steps. One part of the search per picture.
    if (caller?.searching) answerCall(caller.search());
    if (caller?.coming && !caller.searching) {
      for (let step = 0; step < steps; step++) {
        const next = caller.step(walker);
        if (next) moveCalled(next);
        panelDebris.step(STEP);
        stepScrape();
        stepOthers();
      }
    } else if (driving || car.speed !== 0 || car.flight || session.wreck !== undefined) {
      for (let step = 0; step < steps; step++) {
        const start = car;
        const previousCar = driving && session.wreck === undefined ? car : undefined;
        // The end of an arrest puts the player on foot in the middle of a frame (REQ-061).
        const atWheel = driving && mode.ground === "car" && !patrol?.held;
        const input = atWheel ? carInput(keys, car.speed, touch) : DRIVERLESS;
        beforeCrash = car;
        applySession(
          stepCarSession(session, input, breakables.grid, {
            breaks: breaking.breaks,
            spawn: carSpawn,
            // The new car appears only when the player does not stand on its spot.
            canRespawn: distanceToCar(walker, carSpawn, vehicle.spec) > RADIUS,
            observe: recordCar,
            // Half the drive force off the asphalt carriageway (REQ-027).
            surfaceAt: world.roads?.surfaceAt,
            road: world.roads,
            contains: world.area.contains,
            damage: gameOptions.current.carDamage,
            spec: vehicle.spec,
            roofs: () => [
              ...breakables.roofs(),
              ...ofPeople((people) => people.simulation.roofs()),
              ...(patrol?.boxes ?? []).map((box, id) => ({ ...box, kind: "police" as const, id })),
            ],
          }),
        );
        if (session.wreck === undefined && car.speed !== 0 && !vehicle.spec.tracks && !car.flight)
          playWheelThumps();
        panelDebris.step(STEP);
        stepScrape();
        if (previousCar && session.wreck === undefined) {
          const hit = streetLife?.observeCar(
            previousCar,
            car,
            previousCar.speed,
            streetNow,
            car.speed,
          );
          if (hit) speedOverlay?.show(hit.message, streetNow);
        }
        // Traffic cars are solid; a crash into one goes to the "traffic-crash" listener. In the air
        // the car passes over those that are lower (REQ-067).
        if (npc && session.wreck === undefined) {
          if (vehicle.spec.crushes) npc.overrun(patrol?.rollOver(car, vehicle.spec) ?? []);
          const freed = limitCar(car, npc.collideCar(car, vehicle.spec), world.area.contains);
          if (freed !== car) {
            session = { ...session, car: freed };
            car = freed;
          }
        }
        // The police cars are solid too; the way out of them never leads into a wall.
        const stopped =
          session.wreck === undefined ? patrol?.stopCar(car, vehicle.spec) : undefined;
        for (const knock of patrol?.takeKnocks() ?? []) {
          const loose = policeModel?.dent(knock.index, knock);
          if (loose) npc?.scatter(loose);
        }
        if (stopped) {
          const { car: clear } = collideCar(
            breakables.grid,
            start,
            stopped,
            undefined,
            0,
            vehicle.spec,
          );
          car = limitCar(start, clear, world.area.contains);
          session = { ...session, car };
        }
        vehicle.ride?.(car, world.heightAt);
        stepOthers();
      }
    } else {
      for (let step = 0; step < steps; step++) {
        panelDebris.step(STEP);
        stepScrape();
        stepOthers();
      }
      if (session.damage.contacts.size > 0) {
        session = {
          ...session,
          damage: stepDamage(session.damage, undefined, steps * STEP).state,
        };
      }
    }
    if (steps > 0) placeCar(steps * STEP);
    vehicle.showDamage(session.damage, steps * STEP, separation);
    const out = arrest.running && arrest.seconds > SCENE.figureOut;
    vehicle.seat(playerNow().state === "car" && session.wreck === undefined && !out);
    profile?.end("car");
  }

  /**
   * Fixed steps on the pogo stick (REQ-047): a boing at each takeoff. The walker keeps the
   * stick's place, heading and ground speed, so the car, the cats, the traffic and the streets
   * see the player there; it walks on from there after getting off.
   */
  function bounce({ steps, rest }: Moment, input: PogoInput) {
    if (!pogo) return;
    for (let step = 0; step < steps; step++) {
      previousPogo = pogo;
      pogo = stepPogo(pogo, input, orbit.yaw, walkerWorld);
      if (pogo.bounces > previousPogo.bounces) audio.boing(pogo.lastJump);
      stepMissions();
    }
    const { x, z, vx, vz, heading } = pogo;
    walker = {
      ...walker,
      x,
      y: world.heightAt(x, z),
      z,
      heading,
      vx,
      vz,
      speed: Math.hypot(vx, vz),
    };
    previousWalker = walker;
    blendPogo(previousPogo ?? pogo, pogo, rest / STEP, pogoFrame);
    walkerFrame.x = pogoFrame.x;
    walkerFrame.z = pogoFrame.z;
    walkerFrame.heading = pogoFrame.heading;
  }

  /** Puts the stick under the figure and the figure on its pegs; hidden off the stick. */
  function placeStick() {
    stick.group.visible = pogo !== undefined && mode.ground === "walk" && !flight;
    if (!pogo) return;
    character.group.position.y = pogoFrame.y + soleHeight(pogoFrame.spring);
    stick.group.position.set(pogoFrame.x, pogoFrame.y, pogoFrame.z);
    stick.group.rotation.y = pogoFrame.heading;
    stick.update(pogoFrame.spring);
  }

  /** Fixed steps of the airplane, its model, sound and camera (REQ-057). */
  function flyPlane({ seconds, steps, rest }: Moment, now: NonNullable<typeof flight>) {
    const { plane, pose, view } = now;
    const { forward, strafe, run } = moveInput(keys, touch);
    const input: PlaneInput = { forward, turn: strafe, rise: flyRise(keys, touch), fast: run };
    for (let step = 0; step < steps; step++) {
      stepPlane(plane, input, planeWorld);
      effects.bump(bumpStrength(plane.bump));
    }
    blendPlane(plane, rest / STEP, pose);
    planeModel.update(pose, plane.power, seconds);
    const steering = forward !== 0 || strafe !== 0 || input.rise !== 0;
    updatePlaneCamera(view, pose, seconds, steering, planeWorld.solids);
    planeModel.group.visible = showsPlane(view);
    placeCamera(view);
  }

  /**
   * Places the officers and the player's figure of the arrest scene (REQ-061), and gives the figure
   * back to the walker after it. Returns the bodies for which traffic and people make way.
   */
  function showArrest({ rest, ticks }: Moment) {
    const before = arrested;
    const share = rest / STEP;
    arrested = arrest.figure(share);
    const officers = arrested ? arrest.drawOfficers(share) : [];
    if (arrested) {
      character.group.visible = arrested.shown;
      character.group.position.set(arrested.x, arrested.y, arrested.z);
      character.group.rotation.y = arrested.heading;
    } else if (before) {
      character.group.visible = mode.ground === "walk" && !flight;
    }
    if (arrested ?? before) arrestStage?.update(officers, arrested, ticks * STEP);
    const people = arrested ? [...officers, arrested] : [];
    return people
      .filter(({ shown }) => shown)
      .map(({ x, z, heading }) => {
        return { x, z, heading, speed: 0, halfLength: HALF_BODY, halfWidth: HALF_BODY };
      });
  }

  /** The player walks in a house (REQ-065). */
  function walkInside(
    house: NonNullable<NonNullable<typeof porch>["house"]>,
    { seconds, steps, rest }: Moment,
  ) {
    const yaw = orbit.yaw - house.facts.heading;
    for (let step = 0; step < steps; step++) {
      stepMissions();
      house.step(wish, yaw);
    }
    house.update({ ...orbit, yaw }, rest / STEP, seconds);
  }

  /** The crows (REQ-070), once per frame, after everybody they look at. */
  function playCrows({ steps, rest }: Moment) {
    const crows = yard;
    if (!crows) return;
    crows.look(focus, strolls ? walker : undefined);
    const player = playerNow();
    if (crows.distance !== undefined) {
      const around = {
        player,
        cars: bodiesNow({ without: ["parked", "people", "walker", "picnic"] }),
        plane: flight?.plane,
        people: walkers(),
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
  let tea = picnicMotion(picnic);
  /** The steps of this picture that the picnic took from the walker. */
  let picnicSteps = 0;
  let driving = false;
  let repairing = false;
  /** Whom the traffic and the people see in the arrest scene. */
  let cast: ReturnType<typeof showArrest> = [];
  /** The place that the sun, the crows and the people follow. */
  let focus: { x: number; z: number } = walker;
  let errands: ReturnType<MissionGame["frame"]> | undefined;
  let shake: ReturnType<typeof effects.shake> | undefined;

  function stepTea({ steps }: Moment) {
    if (wish.forward !== 0 || wish.strafe !== 0) picnic = endPicnic(picnic);
    picnicSteps = 0;
    for (let step = 0; step < steps && picnic.phase !== "idle"; step++) {
      const next = stepPicnic(picnic);
      picnic = next.state;
      if (next.sound) audio.picnic(next.sound);
      picnicSteps++;
    }
    tea = picnicMotion(picnic);
    picnicModel.group.visible = picnic.phase !== "idle" && tea.deploy > 0;
    if (picnic.phase !== "idle") picnicModel.update(picnic.site, tea.deploy, tea.pour);
  }

  /** The chase view widens with speed; the walk and fly views use the base view. */
  function chaseCar(seconds: number) {
    chase = updateChaseCamera(car, vehicle.root.position.y, seconds, chase, vehicle.spec);
    setFov(chase.fov);
    camera.position.set(chase.position.x, chase.position.y, chase.position.z);
    lookAt.set(chase.lookAt.x, chase.lookAt.y, chase.lookAt.z);
    camera.lookAt(lookAt);
  }

  /** The player on foot, on the pogo stick or under the parachute, with the camera around them. */
  function walk(now: Moment) {
    const { steps, rest } = now;
    setFov(CHASE_BASE_FOV);
    if (chute) {
      glide(steps, wish);
    } else if (pogo) {
      bounce(now, { ...wish, jump: jumpHeld(keys, touch) });
    } else {
      for (let step = 0; step < steps; step++) {
        stepMissions();
        if (step < picnicSteps) continue;
        previousWalker = walker;
        walker = stepWalker(walker, wish, orbit.yaw, walkerWorld);
        for (const foot of landings(previousWalker.stride, walker.stride, walker)) {
          audio.footstep(
            groundSurface(world.roads?.surfaceAt(foot.x, foot.z)),
            stepIntensity(walker.speed, WALK_SPEED, RUN_SPEED),
          );
        }
      }
      blendWalker(previousWalker, walker, rest / STEP, walkerFrame);
    }
    // Sample at the drawn position so interpolation does not float across a kerb. Under the
    // parachute the figure hangs at its own height.
    walkerFrame.y = chute?.y ?? world.heightAt(walkerFrame.x, walkerFrame.z);
    // The gait stands the figure on its own smoothed ground (REQ-043); the feet keep to it.
    figureRaise = pogo || chute ? 0 : walkerFrame.figureY - walkerFrame.y;
    raisePose(walkerFrame.pose, figureRaise);
    // On the pogo stick the view rises half as high as the jump, so it does not bob hard.
    const jump = pogo ? (pogoFrame.y - walkerFrame.y) / 2 : 0;
    lookAt.set(walkerFrame.x, walkerFrame.y + EYE_HEIGHT + jump, walkerFrame.z);
    const picnicOrbit = { ...orbit };
    if (picnic.phase !== "idle") {
      lookAt.x += (picnic.site.x - walkerFrame.x) * tea.posture;
      lookAt.z += (picnic.site.z - walkerFrame.z) * tea.posture;
      lookAt.y -= 1.03 * tea.posture;
      picnicOrbit.pitch += (0.18 * tea.posture * (1.35 - orbit.pitch)) / 1.35;
      picnicOrbit.distance *= 1 - 0.3 * tea.posture;
    }
    const eye = cameraPosition(picnicOrbit, lookAt, world.heightAt);
    camera.position.set(eye.x, eye.y, eye.z);
    camera.lookAt(lookAt);
  }

  function watchArrest() {
    if (!arrestView) return;
    setFov(CHASE_BASE_FOV);
    const { eye, target } = arrestView;
    camera.position.set(eye.x, eye.y, eye.z);
    lookAt.set(target.x, target.y, target.z);
    camera.lookAt(lookAt);
    // The frame in which the scene ends still shows it; the next one has the normal view.
    if (!custody?.busy) arrestView = undefined;
  }

  /**
   * The engine, brakes, tyres and wind follow the car only on frames that stepped it, and the
   * tracks too. In the airplane the vehicle is off (REQ-057).
   */
  function soundCar({ steps, view }: Moment) {
    driving = playerNow().state === "car";
    if (driving && steps > 0) {
      const input = view === "car" && !patrol?.held ? carInput(keys, car.speed, touch) : DRIVERLESS;
      const surface = world.roads?.surfaceAt(car.x, car.z);
      const telemetry = carTelemetry(car, input, vehicle.spec, surface);
      audio.update({ ...telemetry, handbrake: input.handbrake }, steps * STEP);
    }
    // REQ-038: the scrape sounds while a loose bumper drags; repair or tear-off ends it.
    if (steps > 0) {
      const [dragging] = scraping;
      audio.scrape(scrapeVoice(dragging ? car.speed : 0, dragging?.surface ?? "other"));
    }
    audio.propeller(flight?.plane.power);
    if (steps > 0) audio.tracks(driving ? trackSpeed(vehicle.spec, car) : undefined);
    if (steps > 0) audio.squeal(driving ? stunts?.slide : undefined);
  }

  /** REQ-030: hold R in the car or within 3 m of it to repair, 10 % per second. */
  function repair({ seconds, view }: Moment) {
    repairing =
      repairPressed(keys, touch) &&
      !custody?.busy &&
      !chute &&
      canRepair(view, distanceToCar(walker, car, vehicle.spec), session.wreck !== undefined);
    const done = stepRepair(session.damage, repairCarry, seconds, repairing);
    repairCarry = done.carry;
    if (done.fraction > 0) {
      session = { ...session, damage: done.damage };
      // The next picture shows the rest of the damage with it.
      vehicle.restore(done.fraction);
    }
  }

  /** The line of the page with the mode, the health of the car, and what the speedometer missed. */
  function showLine({ steps, view }: Moment) {
    const hud =
      hudText(view, car.speed, pogo !== undefined, vehicle.spec.id) +
      (repairing ? " · Repairing" : "");
    showMode(modeLabel, hud);
    undialed.seconds += steps * STEP;
    if (driving) undialed.driven += Math.abs(car.speed) * steps * STEP;
    healthBar.set(session.damage.health, view === "car" || repairing);
  }

  function stepCats({ seconds, view }: Moment) {
    const seats =
      picnic.phase === "sitting" || (picnic.phase === "settingUp" && tea.deploy > 0)
        ? picnicSeats(picnic.site)
        : undefined;
    // REQ-047: the cats bound after the pogo stick.
    cats.update(seconds, pogo ? { ...walkerFrame, bounding: true } : walkerFrame, view, seats);
  }

  function stepStreets() {
    streets.update(camera.position, mode.ground, walker, car, flight?.plane, performance.now());
    streetLife?.update(streetSeconds, streetNow);
    speedOverlay?.update(streetLife?.flashOpacity(streetNow) ?? 0, streetNow);
    jumpNotice.update(streetNow);
  }

  function stepPeople({ seconds }: Moment) {
    if (!npc) return;
    camera.updateMatrixWorld();
    const obstacle =
      picnic.phase === "idle"
        ? undefined
        : {
            x: picnic.site.x,
            z: picnic.site.z,
            yaw: picnic.site.yaw,
            halfSize: PICNIC_HALF_SIZE,
          };
    npc.update(
      seconds,
      {
        x: focus.x,
        z: focus.z,
        walker: onFoot(playerNow()) ? walker : undefined,
        car,
        vehicle: vehicle.spec,
        police: patrol && [...patrol.boxes, ...cast],
        dentedPolice: policeModel?.ownShapes,
        lying: breakables.lying(),
        picnic: obstacle,
      },
      camera,
    );
  }

  function ready() {
    progress.done();
    guard.started();
    performance.mark("world-ready");
    window.__ready = true;
  }

  function showButtons() {
    touchControls.setMissions(errands && errandButton(errands), errands?.workshop !== undefined);
    touchControls.setDoor(porch?.side !== undefined);
    touchControls.setFeed(yard?.feeds === true);
    touchControls.setCallCar(callOffered());
  }

  function showDoorHint() {
    if (!porch) return;
    const crows = yard?.feeds === true;
    const waits = errands?.phase === "offered" || errands?.confirming === true;
    const feeds = useKey({ door: undefined, crows, errand: errandWaits(errands) }) === "crows";
    porchView?.show(porch.text(waits, housePart.run(touchShown, false), feeds), porch.dark);
  }

  function showMaps() {
    maps?.frame({
      ...{ player: playerDrawn(), car, police: policeDrawn, mission: errands },
      errand: missions?.map,
      travel: mode.ground === "car" ? ("car" as const) : ("foot" as const),
      up: gameOptions.current.mapTurns ? mapUp() : undefined,
    });
  }

  function showDial() {
    speedometer?.update({
      ...undialed,
      // In the arrest scene (REQ-061) the player's figure is out of the vehicle, and nothing may
      // cover the picture of the scene.
      gauge: readGauge(arrested ? "foot" : playerNow().state, car, vehicle.spec, flight?.plane),
      on: gameOptions.current.speedometer,
    });
    undialed.seconds = undialed.driven = 0;
  }

  /**
   * REQ-073: the first picture, which belongs to loading, draws every kind of car once deep below the
   * ground. So no later picture waits for a shader, a texture or a buffer. Scene mode does not.
   */
  function withEveryCar(work: () => void) {
    if (manual || !frame.now.first) {
      work();
      return;
    }
    const undo = [streetLife?.rehearse(), npc?.rehearse(), policeModel?.rehearse()];
    try {
      work();
    } finally {
      for (const step of undo) step?.();
    }
  }

  function drawEffects() {
    const { engineAt } = vehicle.spec;
    const engineX = car.x + engineAt.ahead * Math.sin(car.heading);
    const engineZ = car.z + engineAt.ahead * Math.cos(car.heading);
    // Keep the flash alive for the first drawn frame, even when the GPU skips frames.
    effects.update(blastQueued ? 0 : effectSeconds, {
      x: engineX,
      y: world.heightAt(engineX, engineZ) + engineAt.height,
      z: engineZ,
      health: session.damage.health,
      wreck: session.wreck !== undefined,
    });
    blastQueued = false;
    effectSeconds = 0;
  }

  function poseFigure(view: Mode) {
    if (arrested) {
      poseCharacter(character, arrested.pose);
    } else if (view === "walk" && picnic.phase !== "idle") {
      const { posture, pour } = picnicMotion(picnic);
      const knees = picnicPose(walkerFrame.pose, posture, pour, seatedPose);
      poseCharacter(character, seatedPose, knees);
    } else if (pogo) {
      poseCharacter(character, pogoPose(pogoFrame.spring, riderPose));
    } else {
      poseCharacter(character, yard?.pose(walkerFrame.pose) ?? walkerFrame.pose);
    }
  }

  const render = () => {
    look.render(world, frame.now.ticks * STEP, profile);
  };
  function drawWorld({ first }: Moment) {
    const updateStatic = sun.shadow.needsUpdate;
    world.layers.terrain.updateVisibility?.(camera);
    withEveryCar(render);
    // It is long, also after a new graphics context, and says nothing about the speed (REQ-072).
    if (first) fpsMeter.pause(performance.now());
    if (updateStatic && !sun.shadow.needsUpdate) staticShadowUpdates += 1;
  }

  const frame = createFrame({
    scenes: manual,
    profile,
    view: () => currentMode(mode),
    indoors: () => porch?.house !== undefined,
    step: {
      clock: {
        run({ seconds, ticks }) {
          streetSeconds += seconds;
          streetNow = manual ? ticks * STEP * 1000 : performance.now();
          effectSeconds += seconds;
        },
      },
      sight: { run: () => sight.refresh() },
      posts: {
        run({ steps }) {
          for (let step = 0; step < steps; step++) stepPosts();
        },
      },
      door: {
        run({ seconds }) {
          if ([custody?.busy, patrol?.held].includes(true)) porch?.stay();
          porch?.tick(seconds);
        },
      },
      input: {
        run() {
          wish = [custody?.busy, porch?.busy].includes(true) ? NO_MOVE : moveInput(keys, touch);
        },
      },
      nearDoor: {
        run({ view }) {
          const free = !pogo && !chute && !custody?.busy && picnic.phase === "idle";
          strolls = view === "walk" && free;
          porch?.look(strolls ? walker : undefined);
        },
      },
      picnic: { run: stepTea },
      plane: {
        run(now) {
          setFov(CHASE_BASE_FOV);
          if (flight) flyPlane(now, flight);
        },
      },
      solids: {
        // The houses and trees around are ready when V starts the airplane (REQ-057).
        run({ view }) {
          if (view === "fly") return;
          const player = view === "car" ? car : walker;
          planeWorld.solids.warmUp(player.x, player.z);
        },
      },
      car: { run: ({ steps, view }) => moveCar(steps, view) },
      rooms: { run: (now) => porch?.house && walkInside(porch.house, now) },
      chase: { run: ({ seconds }) => chaseCar(seconds) },
      walker: { run: walk },
      arrestView: { run: watchArrest },
      sounds: { run: soundCar },
      police: { guard: policePart, run: ({ ticks }) => patrol && drawPolice(patrol, ticks) },
      repair: { run: repair },
      line: { run: showLine },
      figure: {
        run() {
          character.group.position.set(walkerFrame.x, walkerFrame.y, walkerFrame.z);
          character.group.rotation.y = walkerFrame.heading;
          placeStick();
        },
      },
      arrest: {
        guard: policePart,
        run: (now) => (cast = showArrest(now)),
        instead: () => (cast = []),
      },
      cats: { run: stepCats },
      streets: { run: stepStreets },
      sun: {
        run({ view }) {
          focus = view === "fly" && !flight ? camera.position : playerDrawn();
          sunShadows.follow(focus.x, world.heightAt(focus.x, focus.z), focus.z);
        },
      },
      crows: { guard: crowPart, run: playCrows },
      crowsRest: {
        run() {
          audio.crows(undefined);
          // Nobody feeds the crows in a house, also not in one beside the sports ground (REQ-070).
          yard?.look(walker, undefined);
        },
      },
      people: { run: stepPeople },
      lineInside: {
        run() {
          healthBar.set(session.damage.health, false);
          if (modeLabel.textContent !== "Inside") modeLabel.textContent = "Inside";
        },
      },
      mix: { run: () => audio.flush() },
    },
    picture: {
      effects: { run: drawEffects },
      arrival: { run: () => porch?.drawn() },
      shake: {
        // The fly camera without a plane keeps its place; the others are set anew each frame.
        run({ view }) {
          shake = view === "fly" && !flight ? undefined : effects.shake();
          if (shake) camera.position.add(shake);
        },
      },
      trees: { run: () => world.updateTreeLod(camera.position, camera) },
      streetView: { run: () => streetLife?.updateView(camera, otherShapes()) },
      roads: { run: () => void world.roads?.update(camera.position.x, camera.position.z) },
      pose: { run: ({ view }) => poseFigure(view) },
      errands: {
        guard: errandPart,
        run: () => (errands = missions?.frame(porch?.side !== undefined)),
        instead: () => (errands = undefined),
      },
      buttons: { run: showButtons },
      doorHint: { run: showDoorHint },
      maps: { guard: mapPart, run: showMaps },
      dial: { guard: dialPart, run: showDial },
      house: { run: () => porch?.house?.draw(renderer, camera.aspect) },
      world: { run: drawWorld },
      counts: {
        run() {
          const { calls, triangles } = renderer.info.render;
          // Counts per drawn frame, kept with the times so the summary gives their mean and peak.
          profile?.add("calls", calls);
          profile?.add("triangles", triangles);
          // The mover map is redrawn in every frame.
          const { x, z, heading } = car;
          shadow = { x, z, heading, walkerVisible: character.group.visible };
        },
      },
      steady: { run: () => shake && camera.position.sub(shake) },
    },
    loop: {
      most: MAX_FRAME,
      // A phone can turn or settle its viewport without a resize event (REQ-015).
      begin: resize,
      wind: (time) => updateTrees(time / 1000),
      full: (time) => inFlight.full(time),
      drawn: pictureDone,
    },
  });
  // A new graphics context has lost all of it (REQ-080).
  remakes.push(() => frame.renew());

  /** Loads the ground tiles around the camera, so a capture shows the same ground each run. */
  async function groundTiles() {
    world.look?.update(camera.position.x, camera.position.z);
    await world.look?.settled();
  }

  /** The layers of the profiling runs. */
  const layerGroups = () => ({
    terrain: [world.layers.terrain],
    buildings: [world.layers.buildings],
    trees: world.layers.trees,
    roads: world.roads ? [world.roads.group] : [],
    street: streetLife ? [streetLife.group] : [],
    signs: [streets.object3d],
    npc: npc ? [npc.object3d] : [],
    vehicle: [garage],
    movers: [character.group, cats.group, stick.group],
    effects: [effects.group],
  });

  /**
   * Profiling run only: the cost of the current view with one layer changed at a time, and
   * the meshes and triangles each layer holds. Blocks the page for a few frames.
   */
  function measureLayers() {
    const hide =
      (...parts: Object3D[]): Variant =>
      () => {
        const shown = parts.filter((part) => part.visible);
        for (const part of shown) part.visible = false;
        return () => shown.forEach((part) => (part.visible = true));
      };
    const groups = layerGroups();
    const variants: Record<string, Variant> = Object.fromEntries(
      Object.entries(groups).map(([name, parts]) => [`no ${name}`, hide(...parts)]),
    );
    variants["static shadow redraw"] = () => {
      sun.shadow.needsUpdate = true;
      return () => (sun.shadow.needsUpdate = false);
    };
    variants["no mover shadow"] = () => {
      sunShadows.movers.castShadow = false;
      return () => (sunShadows.movers.castShadow = true);
    };
    const layers = measureVariants(variants, () => {
      // The look counts every pass of a frame, so the counters are reset by hand.
      renderer.info.reset();
      renderer.render(scene, camera);
      const { calls, triangles } = renderer.info.render;
      return { calls, triangles };
    });
    const contents = Object.fromEntries(
      Object.entries(groups).map(([name, parts]) => [name, inventory(parts)]),
    );
    return { layers, contents };
  }

  /** Render a reproducible view before starting the live profiling window. */
  async function prepareProfile(pose: "start" | "drive" | "junction" | "fly") {
    let warmupTicks = 60;
    if (pose === "drive") {
      setMode({ ground: "car", flying: false });
      resetCar(carSpawn, 50 / 3.6);
      keys.add("KeyW");
    } else if (pose === "junction") {
      leavePogo();
      placeWalker({ x: 6, z: -360 }, -Math.PI * 0.75);
      orbit = { ...orbit, yaw: walker.heading };
      warmupTicks = 360;
    } else if (pose === "fly") {
      setMode({ ground: "walk", flying: true });
      const target = { x: walker.x, y: walker.y + EYE_HEIGHT, z: walker.z };
      placeCamera({ eye: { x: target.x + 220, y: target.y + 240, z: target.z + 300 }, target });
    }

    for (let tick = 0; tick < warmupTicks; tick++) frame.step(STEP, 1, 0);
    keys.clear();
    updateTrees(frame.now.ticks * STEP);
    await world.roads?.update(camera.position.x, camera.position.z);
    await groundTiles();
    frame.draw();
    const costs = measureLayers();
    frame.draw();
    ready();

    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererName: unknown = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    return {
      eye: camera.position.toArray(),
      target: lookAt.toArray(),
      fov: camera.fov,
      renderer: String(rendererName),
      ticks: frame.now.ticks,
      ...costs,
    };
  }

  let submitted: number | undefined;
  // The page is ready once the GPU has finished the first frame.
  let pictures = 0;
  // The scenes of the tests press a key and read the page in the same step.
  if (manual || profile) await menus.ahead();
  if (testBuild) {
    const errors: number[] = [];
    async function present() {
      await world.roads?.update(camera.position.x, camera.position.z);
      await groundTiles();
      frame.draw();
      gl.finish();
      for (let error = gl.getError(); error !== gl.NO_ERROR; error = gl.getError()) {
        errors.push(error);
      }
      await new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      );
    }

    function snapshot(tick: number): SceneState {
      return {
        tick,
        mode: currentMode(mode),
        player: {
          x: walker.x,
          y: walker.y,
          z: walker.z,
          heading: walker.heading,
          speed: walker.speed,
          groundY: world.heightAt(walker.x, walker.z),
        },
        car: {
          x: car.x,
          y: vehicle.root.position.y,
          z: car.z,
          heading: car.heading,
          speed: car.speed,
          groundY: world.heightAt(car.x, car.z),
        },
        drawnPlayer: {
          x: character.group.position.x,
          y: character.group.position.y,
          z: character.group.position.z,
        },
        camera: {
          eye: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
          target: { x: lookAt.x, y: lookAt.y, z: lookAt.z },
        },
        contacts,
      };
    }

    const pressed = new Set<string>();
    function press(keyEvents: readonly SceneKey[]) {
      for (const { type, code } of keyEvents) {
        const repeat = type === "down" && pressed.has(code);
        if (type === "down") pressed.add(code);
        else pressed.delete(code);
        window.dispatchEvent(new KeyboardEvent(`key${type}`, { code, repeat, cancelable: true }));
      }
    }

    let ran = false;
    let tick = 0;
    /** How far each picture is behind the last step (s). */
    let rest = 0;
    async function runScene(spec: SceneSpec): Promise<readonly SceneState[]> {
      if (ran) throw new Error("Open a fresh scene page for each spec.");
      await pieces.load();
      // The spec arrives from the browser test at run time, so check the declared values.
      if (
        (spec.hz as number) !== 60 ||
        !Number.isInteger(spec.ticks) ||
        spec.ticks < 1 ||
        spec.ticks > 300
      ) {
        throw new RangeError("A scene needs 1–300 ticks at 60 Hz.");
      }
      if (!Number.isSafeInteger(spec.seed)) throw new RangeError("A scene needs an integer seed.");
      const frameRest = spec.frameRest ?? 0;
      if (!(frameRest >= 0 && frameRest < 1)) throw new RangeError("frameRest is 0 to below 1.");
      const events: SceneInput[][] = Array.from({ length: spec.ticks }, () => []);
      for (const event of spec.inputs) {
        const bucket = events[event.atTick];
        if (!bucket) throw new RangeError("Scene input is outside the tick range.");
        bucket.push(event);
      }
      ran = true;
      keys.clear();
      picnic = IDLE_PICNIC;
      leavePogo();
      const player = spec.player ?? { x: spawnX, z: spawnZ, heading };
      placeWalker(player, player.heading);
      const parked = spec.car ?? carSpawn;
      resetCar(parked, 0);
      if (spec.vehicle) changeVehicle(spec.vehicle);
      resetCar(parked, spec.car?.speedMps ?? 0);
      placeCar(0);
      orbit = { yaw: player.heading, pitch: spec.walkPitch ?? 0.35, distance: 6 };
      setMode(
        spec.mode === "fly"
          ? { ground: spec.returnTo, flying: true }
          : { ground: spec.mode, flying: false },
      );
      if (spec.mode === "fly") placeCamera(spec.camera);
      rest = frameRest * STEP;
      frame.step(0, 0, rest);
      contacts = [];
      const states = [snapshot(0)];
      for (const [atTick, tickEvents] of events.entries()) {
        contacts = [];
        press(tickEvents);
        frame.step(STEP, 1, rest);
        states.push(snapshot(atTick + 1));
      }
      if (spec.screenshotCamera) placeCamera(spec.screenshotCamera);
      await present();
      ready();
      tick = spec.ticks;
      return states;
    }

    // Frame capture for the teaser clips (tools/capture_clip.ts): after runScene, it plays
    // the scene on one tick at a time and draws a frame from any camera pose.
    const capture: SceneCapture = {
      tick(keyEvents) {
        if (!ran) throw new Error("Run a scene before stepping it.");
        contacts = [];
        press(keyEvents);
        frame.step(STEP, 1, rest);
        tick += 1;
        return snapshot(tick);
      },
      async frame(view) {
        if (view.camera) placeCamera(view.camera);
        fog.density = view.fogDensity ?? fogDensity;
        camera.far = view.far ?? far;
        camera.updateProjectionMatrix();
        await present();
      },
    };

    if (manual) {
      updateTrees(0);
      sceneHook = {
        runScene,
        capture,
        get graphics() {
          const debug = gl.getExtension("WEBGL_debug_renderer_info");
          const rendererName: unknown = gl.getParameter(
            debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER,
          );
          return { errors: [...errors], renderer: String(rendererName) };
        },
      };
      return;
    }
  }

  if (profile) {
    letGoOfLight();
    return;
  }
  await settleStart();
  running = true;
  if (!graphics.lost) runAnimation();

  async function settleStart() {
    progress.say("Preparing the first picture…");
    const startEye = cameraPosition(
      orbit,
      { x: walker.x, y: walker.y + EYE_HEIGHT, z: walker.z },
      world.heightAt,
    );
    // Without the view of the roads the photo of the ground shows them (REQ-080).
    await optional(
      "The view of the roads",
      () => world.roads?.update(startEye.x, startEye.z),
      undefined,
      guard.missing,
    );
    // Compile the shaders and convert the car's reflection map now, not in the first frame. The
    // look counts every pass of a frame by hand, so the setup renders are dropped from the count.
    let shaders: Promise<unknown> | undefined;
    withEveryCar(() => {
      shaders = renderer.compileAsync(scene, camera);
    });
    letGoOfLight();
    // The graphics card builds the shaders beside the page, and takes the textures in turns.
    await shaders;
    await shadersReady(renderer);
    const pictures = [...(world.look?.pictures ?? [])];
    world.roads?.warmUp((texture) => pictures.push(texture));
    const upload = (texture: Texture) => renderer.initTexture(texture);
    await inTurns(uploadSteps(scene, pictures, upload), () => caughtUp(gl));
    renderer.info.reset();
  }

  function runAnimation() {
    renderer.setAnimationLoop(frame.loop(performance.now()));
  }

  /** What follows a picture that began at the time `now` (ms). */
  function pictureDone(now: number) {
    // REQ-029: count only the frames that are drawn, not the skipped animation callbacks.
    // The first picture belongs to loading (REQ-072).
    const reading = pictures > 1 ? fpsMeter.frame(now) : undefined;
    if (reading) {
      fps = reading;
      fpsBox?.show(reading, fpsMeter.history());
    }
    if (profile) {
      if (submitted !== undefined) profile.add("interval", now - submitted);
      submitted = now;
    }
    inFlight.sent(now);
    guard.drawn();
    if (pictures === 1) {
      const { calls, triangles } = renderer.info.render;
      startRender = { calls, triangles };
      ready();
      fpsMeter.pause(performance.now());
      if (patrol) sirenRecording.load();
      if (!manual) carRecordings.load();
      void pieces.load();
      whenIdle(window, () => void menus.ahead());
    }
    pictures += 1;
    if (pictures % STEP_AHEAD === 0) vehicleModels.step();
  }
}

void start().catch((error: unknown) => {
  progress.done();
  guard.failed(error);
  console.error(error);
});
