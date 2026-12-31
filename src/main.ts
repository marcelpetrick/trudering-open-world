// SPDX-License-Identifier: GPL-3.0-or-later
// Scene glue: renderer, lights, input events and the frame loop. The logic it calls
// (walker, car, modes, collision, cameras, input) lives in tested modules under src/game/
// and src/car/.
import { FogExp2, PCFShadowMap, WebGLRenderer, type Texture } from "three";
import version from "../VERSION?raw";
import { carAudioOptions, honkGain, hornPlaces, moveHorns } from "./audio/bridge";
import { createEars } from "./audio/ears";
import { guardAudio } from "./audio/guarded";
import { crowSounds, sirenCredit, smokeCredit } from "./audio/credits";
import { createCarRecordings } from "./audio/carSounds";
import { createCrowHearing } from "./audio/crowCalls";
import type { HonkingCar } from "./audio/horn";
import { stepIntensity } from "./audio/footsteps";
import { createRecording } from "./audio/recording";
import { createSirenRecording } from "./audio/siren";
import { browserAudio } from "./audio/webAudio";
import { CHASE_BASE_FOV } from "./car/camera";
import type { CarPose } from "./car/session";
import { createVehicleChange } from "./car/change";
import { sirenSounds } from "./car/ownSiren";
import { redHatchback, vehicleSpec } from "./car/spec";
import { createTakenModel } from "./car/taken";
import { createTakenMenu } from "./car/takenMenu";
import type { GarageHost } from "./city/garage/desk";
import { lampsOf, openCrowd, openGarage, openSoftGround, openStreets } from "./city/open";
import { createCrowd } from "./city/crowd";
import { stepStreets } from "./city/step";
import { readPitches } from "./crows/pitches";
import { createYard } from "./crows/yard";
import { createBodies, stepOut, type Body } from "./game/bodies";
import { OPEN_GARAGE, STOP_ERRAND, STOP_RACE } from "./game/actionTable";
import { createDriving } from "./game/driving";
import { flyRise, isGameKey, isMoveKey, moveInput, routeKey } from "./game/input";
import { createVehicles } from "./game/vehicles";
import {
  createTestView,
  installSendCar,
  installTakeCar,
  installTeleport,
  type GameView,
} from "./game/debug";
import { dangersOf } from "./game/dangers";
import { installFeatures } from "./game/features";
import { createFrame, type Moment } from "./game/frame";
import { createJoin, createLateQueue } from "./game/late";
import { createDisplayOptions, createOptions } from "./game/options";
import { createPointer } from "./game/pointer";
import { stepAside } from "./game/vehicleChoice";
import { createAfterPress } from "./ui/afterPress";
import { createFpsMeter, type FpsReading } from "./ui/fps";
import { createFpsBox } from "./ui/fpsBox";
import "./ui/fpsBox.css";
import { createKeyLine } from "./ui/keyLine";
import { openKeys } from "./input/keyStore";
import { createGuard } from "./guard";
import { createJumpNotice } from "./ui/jumpNotice";
import { KEY_LINES } from "./ui/controls";
import { say } from "./text/language";
import { startLanguage } from "./text/choice";
import { createTextScale } from "./ui/textSize";
import { worldText } from "./ui/worldText";
import { ENTER_DISTANCE, START_MODE, currentMode, pressFly, pressUse } from "./game/mode";
import { cameraPosition } from "./game/orbitCamera";
import { RADIUS, RUN_SPEED, STEP, WALK_SPEED } from "./game/walker";
import { createFooting } from "./game/walkerPlace";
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
import { createMode } from "./modes/rules";
import type { LampSources } from "./night/lamps";
import { timeOfPage } from "./modes/twoPlayers";
import type { Computer } from "./npc/governor";
import { VIEW } from "./police/arrestView";
import { createPoliceScene } from "./police/scene";
import { createWayHome } from "./police/sendHome";
import { rampWorld } from "./street/installRamps";
import type { Ramp } from "./street/ramps";
import { createCarCall } from "./game/carCall";
import { createParking } from "./game/parking";
import type { Rider } from "./game/borrowBike";
import { createLeftCars, createTakeCar } from "./game/takeCar";
import { typing } from "./game/shortTap";
import { createSolids } from "./plane/solids";
import { createHedgeCrusher } from "./pogo/hedges";
import { IDLE_PICNIC, endPicnic } from "./picnic/state";
import { createOnFoot, EYE_HEIGHT } from "./players/onFoot";
import {
  createPerson,
  createSeats,
  isThrown,
  openFigure,
  refusalOf,
  type Person,
} from "./players/open";
import { addToys, openPastimes } from "./players/pastimes";
import { createPlayerList, nearestPlayer, type Player } from "./players/player";
import { createContacts, createSceneHooks, type SceneHooks, type Stage } from "./perf/hooks";
import { installShadowPatch } from "./shadows";
import { signsUrl } from "./signs/data";
import { installStreetSigns } from "./signs/wire";
import { parseStreetLife } from "./street";
import { takeAway } from "./takeAway";
import { update as updateTrees } from "./trees";
import { createHealthBar } from "./ui/healthBar";
import { createGauges } from "./ui/gauges";
import "./ui/gauges.css";
import { isMinimapToggle, lightJunctions } from "./ui/minimap";
import { errandButton } from "./ui/missionText";
import { LONG_NOTE_MS, createNotes } from "./ui/notes";
import { openControls, openDisplay, openMenus } from "./ui/page";
import { createMuteViews, createSoundLabel } from "./ui/soundLabel";
import { speakersOf } from "./ui/speech";
import "./ui/speedometer.css";
import { optional } from "./guard/files";
import { messageOf } from "./guard/parts";
import { createProgress } from "./guard/progress";
import { inTurns, nextTurn } from "./guard/steps";
import { createMeadowView } from "./views/meadow";
import { openFlash, openTimeOfDay, openView } from "./views/open";
import { createPicture, openContact, openMarks } from "./views/picture";
import { createSecondView } from "./perf/secondView";

/**
 * Longest frame time that is simulated, in seconds. Walker steps are cheap, so slow
 * frames (software WebGL draws a few per second) still move the player at real speed.
 */
const MAX_FRAME = 0.5;
/** Frames between two steps of the vehicles that are built ahead (src/car/buildAhead.ts). */
const STEP_AHEAD = 15;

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
const guardSounds = () => guardAudio(soundPart, sounds);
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
    ? (await import("./perf/frameProfile")).createFrameProfile(() => performance.now())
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

  const shown = openView({ page: window, renderer, gl, guard });
  const { scene, sunShadows, camera, views, look, fx, effects } = shown;
  const { resize, lookAt, fit, setFov, placeCamera, compile } = shown;
  // The picture can also go while the world loads.
  remakes.push(look.restore);
  // REQ-067: the ramps are placed once the streets, the trees and the paths are known.
  const ramps: Ramp[] = [];
  let lampSources: LampSources | undefined = undefined;
  const time = timeOfPage(window, displayOptions.current.time);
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
    eyes: () => views.cameras.map(({ position }) => position),
  });
  const flash = openFlash(document, streetLife);
  // The clock of the browser, which goes on without a picture; a scene turns its own by hand.
  const notes = createNotes(notices, () => (manual ? streetNow : performance.now()));
  const jumpNotice = createJumpNotice((text) => notes.show("jump", text));
  let streetSeconds = 0;
  let streetNow = 0;
  const streets = await installStreetSigns({
    ...{ scene, camera, others: views.others, heightAt: world.heightAt },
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
  const playerNow = () => person.place();
  /** The same as drawn between two steps, for the sun, the traffic area and the map. */
  const playerDrawn = () => person.drawn();
  // REQ-104: each source is as loud as for the nearer one of the players.
  const ears = createEars(views.all);
  const earDistance = ears.distance;
  // REQ-078: the horns of the traffic, and that of the own car when it has come (REQ-071).
  const honk = (from: HonkingCar) =>
    audio.honk(honkGain(earDistance(from.x, from.z)), from, ears.all());
  const crowd = await openCrowd({
    ...{
      scenes: manual,
      page: window,
      scene,
      cameras: views.cameras,
      guard,
      world,
      streets: town,
      streetData,
    },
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
  const bodies = {
    ...{ traffic: npcs.cars, people: npcs.everybody, parked: breakables.standingCars },
    wrecks: () => npcs.of((people) => people.simulation.wreckBoxes()),
    police: () => police.boxes,
    /** The other players of this one (REQ-104); secondPlayer.ts fills it. */
    others: (() => []) as (me: Pick<Player, "play">) => readonly Body[],
  };
  const bodiesNow = createBodies({
    ...{ ...bodies, vehicle: ownVehicle, walker: () => play.walker, picnic: () => play.picnic },
    others: () => bodies.others(person),
  });
  const { collider, heightAt } = world;
  const { contains } = world.area;
  const { fencesNear, railings } = breakables;
  const ground = { collider, contains, fencesNear, heightAt };
  /** Where the player can be put on foot: never into a fence or behind one (CR-09). */
  const footing = createFooting({ collider, contains, fencesNear, railings });
  const { canStand, canReach } = footing;
  const [spawnX, , spawnZ, heading] = world.spawn;
  // A stored tank is so long, and a bicycle so short, that the player starts beside it.
  const [place, { spec: first }] = [{ x: spawnX, z: spawnZ }, garage.first];
  const start = stepAside(place, carSpawn, first, RADIUS, canReach(carSpawn), ENTER_DISTANCE);
  const gauges = createGauges(document);
  // REQ-104: the first player. The parts above read them from their first step on, which comes later.
  const person: Person = createPerson({
    ...{ id: 0, spot: { x: start?.x ?? spawnX, z: start?.z ?? spawnZ, heading }, notes, gauges },
    ...{ vehicle: garage.first, pose: carSpawn },
    places: { ...ground, bodiesNow, observe: contacts?.player },
    inside: () => porch?.house !== undefined,
    held: () => police.of(person).holds,
    called: () => call.coming,
  });
  const players = createPlayerList();
  players.join(person);
  const { play, actions, walkerFrame, pogoFrame, placeWalker } = person;
  const { pressed: keys, touched: touch } = actions;
  const fpsMeter = createFpsMeter();
  let fps: FpsReading | undefined;
  // REQ-072: as the maps, the box is not in the reference pictures of the scenes.
  const fpsBox = manual ? undefined : createFpsBox(hudLayer);
  fpsBox?.setSize(displayOptions.current.fpsBox);
  // The time that the page was hidden is no slow frame.
  document.addEventListener("visibilitychange", () => fpsMeter.pause(performance.now()));
  const figure = openFigure(person, {
    scene,
    get audio() {
      return audio;
    },
  });
  const { character } = figure;
  const toys = addToys({ scene, guard, world }, MAX_FRAME);
  const { cats, picnic: picnicModel, stick, plane: planeModel } = toys;
  // REQ-088: it crushes the hedge on which it lands, and whoever sees it complains.
  const crushHedge = createHedgeCrusher({
    ...{ street: streetObjects, grid: () => breakables.grid, breaks: breaking.breaks },
    harm: (broken) => npcs.now?.harm({ ...broken, who: host.who }),
  });
  // The vehicle stays last: three.js picks the shadow shaders by the order of the objects, and a
  // vehicle before the police car would compile one more when the police car first shows.
  scene.add(garage.group);
  const solids = createSolids({ ...world.solids, groundAt: world.heightAt });
  const mode = createMode(() => police.asks);
  // What the parts of the game with files of their own share.
  const host = {
    who: { id: person.id },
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
    ...{ dismount, placeWalker, setMode, rules: mode.rules },
    level: (x: number, z: number) => honkGain(earDistance(x, z)),
    watch(view: SceneCamera) {
      setFov(CHASE_BASE_FOV);
      placeCamera(view);
    },
  };
  // The parts share only the number of a player: what they keep must not hold a whole player.
  const wanted = Object.assign(Object.create(host) as typeof host, { who: person });
  const police = createPoliceScene(wanted, {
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
    ...{ heightAt: world.heightAt, streetLife, tankGarage, npcs, policeModel, police },
    ...{ players: players.all, follows: views.follows },
    left: () => taking.left,
  });
  const home = { x: spawnX, z: spawnZ };
  /** REQ-104: what the mode of now allows. */
  const rules = () => mode.rules;
  const refuses = refusalOf(person, { police, door: () => porch });
  const stepErrands = () => {
    stepMissions();
  };
  const pastimes = openPastimes(person, host, {
    ...{ toys, figure, rules, refuses, showControls, crushHedge, canStand, canReach, home },
    stepErrands,
  });
  const { air, leavePogo } = pastimes;
  function dismount() {
    pastimes.dismount();
  }
  // REQ-058, REQ-071: where a vehicle finds room that has none where it should stand.
  const parking = createParking(host, {
    ...{ graph: lanes, grid: () => breakables.grid, streets: streets.lines, notes },
  });
  // REQ-071: a short tap of S on foot, or the touch button, calls the car. Scene mode has no call.
  const call = createCarCall(
    { ...host, actions },
    {
      ...{ graph: manual ? undefined : lanes, police: police.of(person), honk, notes, parking },
      house: () => porch?.house !== undefined,
      place: (seconds) => {
        driving.place(seconds);
      },
    },
  );
  // Asked in each picture, so there is one list for all of them.
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  /** What the vehicles of all players stand in and act on (REQ-104). */
  const streetParts = {
    ...{ page: window, police, posts: postScene, breakables, breaking, streetLife, otherShapes },
    ...{ panelDebris, stunts, effectsPart: fx.part, policeModel, carSpawn, players: players.all },
    ...{ home, readSoftGround: soft.read, calm: () => calm.matches, now: () => streetNow },
  };
  const cancelCall = () => {
    call.cancel();
  };
  const driving = createDriving(host, {
    ...{ ...streetParts, who: person, id: person.id, jumpNotice, notes, setFov, placeCamera, call },
    canStand: (x, z) => canReach(play.car)(x, z),
    observe: contacts?.car,
    ...{ showKeys: showControls, stepErrands },
  });
  const vehicles = createVehicles(host, {
    ...{ page: window, police, breaking, panelDebris, scrape, stunts, profile },
  });
  vehicles.join(driving);
  const carEvents = driving.events;
  driving.place(0);
  /** REQ-103: a red car, a buggy or a school bus of the traffic in the hands of the player. */
  const takenMenu = createTakenMenu({
    ...{ page: window, part: guard.part },
    // The sound of now: after an error the guard makes a new one.
    sound: (sound) => {
      audio.ride(sound);
    },
  });
  const left = createLeftCars();
  // REQ-098: the cars of the street. In the scenes of the tests F only gets in as before.
  const taking = createTakeCar(host, {
    who: person,
    makeOfMenu: (car) => takenMenu.make(car),
    ...{ ...streetParts, on: !manual, group: garage.group, left },
    porch: () => porch,
    cancelCall,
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
    ...{ garage, police: police.of(person), breakables, breaking, parking, cancelCall },
    canStand: (x, z) => canReach(play.walker)(x, z),
    ...{ resetCar: driving.reset, placeCar: driving.place },
    applySession: carEvents.apply,
    changed() {
      figure.show();
      showControls();
      call.bring();
    },
  });

  // REQ-065: the houses behind the doors. Their code loads when the first door is near. Scene mode
  // has none, so its reference pictures stay the same.
  const houseWalls = world.look?.buildings ?? [];
  // Read once, as it takes long: the scenes of the tests have neither open houses nor bicycles.
  const houseDoors = manual ? [] : houseWalls.flatMap(readDoors);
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
        doors: createDoorIndex(houseDoors),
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
  const controls = openControls(person, host, {
    ...{ page: window, header: hudHeader, footer: hudFooter, keyLine: showControlsLine },
    ...{ hints: !manual, pointer, muteViews },
    indoors: () => porch?.phase === "inside",
    menus: () => menus,
  });
  function showControls() {
    controls.showControls();
  }
  const seats = createSeats(person, host, {
    ...{ figure, pastimes, taking, refuses, showControls },
  });
  function setMode(next: typeof play.mode) {
    seats.set(next);
  }
  /** E or the touch Errand button (REQ-050). In the arrest scene no such button does anything. */
  function pressErrand() {
    if (!police.of(person).busy) errandPart.run(() => missions?.press(), undefined);
  }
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

  const { letGo } = controls;
  const { menus, showMaps } = openMenus(
    person,
    { guard, police, gameOptions, displayOptions },
    {
      ...{
        page: window,
        version: version.trim(),
        attribution: world.attribution,
        fpsBox,
        textScale,
      },
      containers: { help: helpContainer, sources: sourcesContainer },
      ...{ sourcesButton, header: hudHeader, anchor: hudDetails, garage, changeVehicle, letGo },
      time: time.menu ? { now: timeOfDay.now, set: timeOfDay.choose } : undefined,
      refuses: () => isThrown(play) || porch?.refuse() === true,
      atWorkshop: () => missions?.state.workshop !== undefined,
      hint: (text) => notes.show("call", text),
      errands: () => errands,
      errandOnMap: () => missions?.map,
      map:
        world.roads && lanes && !manual
          ? {
              roads: world.roads,
              lights: lightJunctions(streetData?.signals ?? [], junctions?.junctionOfSignal ?? []),
              bounds: world.area.bounds,
              clamp: (x, z) => world.area.clampFlyTarget(x, z, 0),
              inHouse: world.collider.insideFootprint,
              houses: world.outlines,
              graph: lanes,
              streets: streets.lines,
              places,
              stops: streetData?.busStops ?? [],
            }
          : undefined,
    },
  );
  const display = openDisplay(
    person,
    { guard, police, gameOptions },
    {
      ...{ page: window, label: modeLabel, healthBar, gauges, driving },
      dial: manual || profile ? undefined : { textScale: () => textScale.factor },
    },
  );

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
    rests: () => menus.open || mode.still || late.left > 0,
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
    const at = state === "chute" || isThrown(play) ? "fly" : currentMode(play.mode);
    const place = porch?.house
      ? errandPlace(porch.house.facts.place, missions.state.target, { x, z })
      : { mode: at, x, z };
    missions.step({ ...place, pogo: state === "pogo", speed });
  }

  /** The crows (REQ-070), once per frame, after everybody they look at. */
  function playCrows({ steps, rest }: Moment) {
    const crows = yard;
    if (!crows) return;
    crows.look(players.all.map(focusOf), walking.strolls ? play.walker : undefined);
    if (crows.distance !== undefined) {
      const around = {
        players: players.all.map((one) => one.place()),
        cars: bodiesNow({ without: ["parked", "people", "walker", "picnic"] }),
        planes: players.all.flatMap((one) => one.play.flight?.plane ?? []),
        people: npcs.walkers(),
        cats: cats.state(),
      };
      for (let step = 0; step < steps; step++) crows.step(STEP, walkerFrame, around);
      crows.show(rest);
    }
    audio.crows(hearCrows(crows.takeCalls(), crows.distance, ears.all()));
  }

  // What one part of a picture leaves for a later one; the order is in src/game/frame.ts.
  /** Whom the traffic and the people see in the arrest scene. */
  let cast: ReturnType<typeof police.show> = [];
  /** The place that the sun, the crows and the people follow. */
  let focus: { x: number; z: number } = play.walker;
  const focusOf = (player: Player) => (player === person ? focus : player.place());

  const outside = {
    ...{ police, world },
    get audio() {
      return audio;
    },
  };
  const walking = createOnFoot(person, outside, {
    ...{ pastimes, porch, rules, setFov, placeCamera, stepErrands: stepMissions },
  });

  function showStreets() {
    const eye = camera.position;
    const clocks = { seconds: streetSeconds, now: streetNow, clock: performance.now() };
    stepStreets({ signs: streets, streetLife }, { players: players.all, eye, ...clocks });
    flash(streetNow, views.all, police);
  }

  function ready() {
    progress.done();
    controls.start();
    guard.started();
    guard.tellNewRelease((text) => notes.show("call", text, LONG_NOTE_MS));
    performance.mark("world-ready");
    window.__ready = true;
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

  const picture = createPicture({
    ...{ views, signs: streets },
    ...{ scenes: manual, renderer, scene, look, sunShadows, world, effects, contact, streetLife },
    ...{ policeModel, arrestStage, police, npcs, cats, taking, character, walkerFrame, pogoFrame },
    ...{ air, yard: () => yard, profile },
  });

  for (const player of players.all) views.join({ player, page: hudLayer });
  const crowdNow = createCrowd({
    ...{ npcs, players: players.all, focus: focusOf, scenes: manual },
    cameras: () => views.cameras,
    streets: () => ({
      police: [...police.boxes, ...cast],
      ...{ dentedPolice: policeModel?.ownShapes, lying: breakables.lying() },
    }),
    clear: (camera) => (police.films(camera) ? VIEW.clear : 0),
  });
  /** Whom a part of the picture follows that knows one player only (REQ-104). */
  const beside = () => nearestPlayer(players.all, camera.position);
  const layStreets = () => world.streets.update(camera.position.x, camera.position.z, views.others);
  const showMeadow = (most?: number) => {
    meadow.show(beside(), views.others.length > 0 ? undefined : camera, most);
  };
  const frame = createFrame({
    scenes: manual,
    ...{ profile, players: players.all, views: views.all },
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
          if (police.of(person).holds || play.toss?.figure) porch?.stay();
          porch?.tick(seconds);
        },
      },
      input: { run: walking.read },
      nearDoor: { run: walking.nearDoor },
      picnic: {
        run(now) {
          pastimes.stepTea(now, walking.wish);
        },
      },
      plane: {
        run(now) {
          setFov(CHASE_BASE_FOV);
          air.fly(now, moveInput(person), flyRise(person));
        },
      },
      solids: {
        run(now) {
          air.warmUp(now);
          taking.step(now.steps);
        },
      },
      car: { run: driving.move },
      vehicles: { run: vehicles.step },
      rooms: { run: (now) => porch?.house && walking.room(porch.house, now) },
      chase: { run: driving.chase },
      walker: { run: walking.walk },
      arrestView: { run: police.watch },
      sounds: { run: driving.sound },
      police: { guard: police.part, run: police.draw },
      repair: { run: driving.repair },
      line: { run: display.line },
      figure: {
        run() {
          figure.stand();
          pastimes.placeStick();
        },
      },
      arrest: {
        guard: police.part,
        run: (now) => (cast = police.show(now)),
        instead: () => (cast = []),
      },
      cats: { run: pastimes.stepCats },
      streets: { run: showStreets },
      focus: {
        run: ({ view }) =>
          (focus = view === "fly" && !play.flight ? camera.position : playerDrawn()),
      },
      sun: {
        run({ view }, seen) {
          const { play } = seen.player;
          const { x, z } =
            view === "fly" && !play.flight ? seen.camera.position : focusOf(seen.player);
          const ground = world.heightAt(x, z);
          const { vehicle, figure } = play.toss ?? {};
          const thrownUp = view === "car" ? vehicle?.height : figure && figure.y - ground;
          const above = play.flight ? play.flight.pose.y - ground : (thrownUp ?? 0);
          sunShadows.use(views.all.indexOf(seen));
          sunShadows.follow(x, ground, z, above);
        },
      },
      crows: { guard: crowPart, run: playCrows },
      crowsRest: {
        run() {
          audio.crows(undefined);
          // Nobody feeds the crows in a house, also not in one beside the sports ground (REQ-070).
          yard?.look([play.walker], undefined);
        },
      },
      people: {
        run(now) {
          crowdNow.step(now);
          moveHorns(audio, ears.all, hornPlace);
        },
      },
      lineInside: {
        run() {
          // Nobody moves the horns in a house, so they stop at the door (REQ-078).
          moveHorns(audio, ears.all, () => undefined);
          display.lineInside();
        },
      },
      mix: {
        run() {
          for (const player of players.all) {
            const { vehicle, session } = player.play;
            const driven = player.place().state === "car" && !police.of(player).busy;
            audio.of(player).ownSiren(sirenSounds(vehicle, driven && !session.wreck));
          }
          audio.flush();
        },
      },
    },
    picture: {
      effects: { run: () => picture.drawEffects(players.all) },
      arrival: { run: () => porch?.drawn() },
      shake: { run: (now, view) => picture.shake(now, view) },
      trees: {
        run({ ticks }) {
          look.begin(world, ticks * STEP, views.others, profile);
          world.updateTreeLod(camera.position, camera, views.others);
          showMeadow();
        },
      },
      people: { run: (now, view) => crowdNow.show(now, view.camera) },
      streetView: {
        run: (_, view) => streetLife?.updateView(view.camera, otherShapes(), views.cameras),
      },
      roads: { run: () => void layStreets() },
      pose: { run: (now, player) => picture.poseFigure(now, player) },
      contact: { guard: contactPart, run: (_, view) => picture.shadeContacts(view) },
      errands: {
        run() {
          const atDoor = porch?.side !== undefined;
          errands = errandPart.run(() => missions?.frame(atDoor), undefined);
        },
      },
      buttons: { run: controls.showButtons },
      doorHint: { run: showDoorHint },
      maps: { run: showMaps },
      dial: { run: display.dial },
      house: {
        run: (_, seen) => picture.port(seen, ({ aspect }) => porch?.house?.draw(renderer, aspect)),
      },
      world: {
        run(now, view) {
          picture.draw(now, view);
          // It is long, also after a new graphics context, and says nothing about the speed (REQ-072).
          if (now.first) fpsMeter.pause(performance.now());
        },
      },
      counts: { run: () => picture.count(beside()) },
      steady: { run: (_, { steady }) => steady() },
    },
    loop: {
      // REQ-100: the world stands still while the police wait for an answer.
      get most() {
        return mode.still ? 0 : MAX_FRAME;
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
      await layStreets();
      await world.streets.settled();
      world.look?.update(camera.position.x, camera.position.z, undefined, views.others);
      await world.look?.settled();
      await meadow.ready();
      showMeadow(Infinity);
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
    (await import("./perf/profileHooks")).createProfileHooks({
      ...{ ...stage, profile, renderer, scene, shadows: sunShadows, eyeHeight: EYE_HEIGHT },
      ...{ groups: layerGroups, resume: runAnimation, loop: frame.loop, settleStart },
      place(pose) {
        play.session = { ...play.session, car: { ...play.car, ...pose } };
      },
      exact: () => ({
        ...{ walker: play.walker, session: play.session, police: police.places },
        random: { ...npcs.now?.simulation.random, police: crowd.policeRandom.state },
      }),
    });

  const view = createTestView(window, {
    ...{ manual, play, frame, world, camera, renderer, effects, gameOptions, touch, porch, cats },
    ...{ picnicModel, planeModel, character, panelDebris, scrape, ramps, jumpNotice, stunts },
    ...{ arrest: police.first.arrest, profiling, streetLife, posts, pieces, breakables },
    now: () => ({
      ...{ audio, yard, npc: npcs.now, missions, fps, shadow: picture.shadow },
      ...police.values,
      staticShadowUpdates: picture.staticShadowUpdates,
      ...{ startRender, figureRaise: walking.figureRaise, sceneHook },
      ...{ explosions: carEvents.explosions, respawns: carEvents.respawns },
      ...{ softAt: soft.known ? soft.at : undefined, speedometer: display.speedometer },
    }),
  });
  installTeleport(window, window.location.search, {
    ...{ play, porch, custody: () => police.first.custody },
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
  frame.give("picture", "gauges", display.beside);
  view.add({
    get take() {
      return taking.state;
    },
    get loading() {
      return late.toCome;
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
  const riders: Rider[] = [
    {
      ...{ player: person, taking },
      strolls: () => walking.strolls && !menus.open && !porch?.busy,
      getOff() {
        placeWalker(stepOut(play.car, bodiesNow, footing), play.car.heading);
        setMode(START_MODE);
      },
    },
  ];
  installFeatures({
    ...{ letGo, wayHome },
    join: createJoin(scene, (group) => late.during(compile(group))),
    ...{ players: players.all, onPlayer: players.onPlayer, views: views.all },
    ...{ mode, rules: mode.rules, scenes: manual },
    crew: {
      ...{ host, streetParts, bodies, ground, players, views, vehicles, left },
      ...{ garage: garage.group, makeOfMenu: (car) => takenMenu.make(car) },
      first: { person, driving, setMode, taking },
      night: () => timeOfDay.now === "night",
    },
    ...{ police, computer, frame, view, guard, late, scene, compile, effects, bodiesNow },
    ...{ collider: world.collider, solids, groundAt: world.heightAt, canSee: sight.canSee },
    ...{ lanes, street: streetObjects, world, ramps },
    ...{ calm: () => matchMedia("(prefers-reduced-motion: reduce)").matches },
    ...{ posts, breaks: breakables.breaks },
    tankGarage,
    borrowing: {
      ...{ riders, breakables, places, start: home, doors: () => houseDoors },
    },
    get audio() {
      return audio;
    },
    speakers: () => speakersOf(police.arrests, porch?.house),
    ear: (from) => ears.point(from, world.heightAt),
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
      // Only its shaders count as loading: the crowd and the picture adapt during the rest.
      void late.beside("the menu's vehicles in the traffic", () =>
        openMenuTraffic({
          ...{ people: npcs, page: window },
          compile: (group) => late.during(compile(group)),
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
      ...{ changeVehicle, placeCar: driving.place, second: createSecondView(views) },
      async show({ vehicle: id, colour, decal, at }) {
        await garage.load(vehicleSpec(id));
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
      if (police.first.patrol) sirenRecording.load();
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
