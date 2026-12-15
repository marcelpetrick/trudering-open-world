// SPDX-License-Identifier: GPL-3.0-or-later
// Scene glue: renderer, lights, input events and the frame loop. The logic it calls
// (walker, car, modes, collision, cameras, input) lives in tested modules under src/game/
// and src/car/.
import {
  AgXToneMapping,
  Color,
  FogExp2,
  HemisphereLight,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import version from "../VERSION?raw";
import { updateChaseCamera, type ChaseCameraState } from "./car/camera";
import { resolveCarCollision } from "./car/collision";
import { createCarModel, updateCarModel } from "./car/model";
import { stepCar, type CarState } from "./car/physics";
import { createCharacter, poseCharacter } from "./character";
import { FLY_KEY, carInput, isGameKey, isUseKey, moveInput, routeKey } from "./game/input";
import {
  DRIVERLESS,
  START_MODE,
  canEnterCar,
  controlsText,
  currentMode,
  exitPlacement,
  hudText,
  isStandable,
  pressFly,
  pressUse,
  walkerCollision,
} from "./game/mode";
import { cameraPosition, orbitDrag, orbitZoom, type Orbit } from "./game/orbitCamera";
import {
  RADIUS,
  STEP,
  fixedSteps,
  gaitSwing,
  spawnWalker,
  stepWalker,
  type WalkerWorld,
} from "./game/walker";
import { loadWorld } from "./loadWorld";
import { MOVER_LAYER, createSun, installShadowPatch, markMovers } from "./shadows";
import { signsUrl } from "./signs/data";
import { installStreetSigns } from "./signs/wire";
import { update as updateTrees } from "./trees";
import { collectSources, renderSources } from "./ui/sources";

/** Height of the camera's look-at point above the player's feet. */
const EYE_HEIGHT = 1.5;
/** Fly camera speed in m/s (debug view). */
const FLY_SPEED = 30;
/**
 * Longest frame time that is simulated, in seconds. Walker steps are cheap, so slow
 * frames (software WebGL draws a few per second) still move the player at real speed.
 */
const MAX_FRAME = 0.5;

function requireElement(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) {
    throw new Error(`index.html must contain ${selector}`);
  }
  return element;
}

const versionLabel = requireElement("#version");
const status = requireElement("#status");
const modeLabel = requireElement("#mode");
const controlsLabel = requireElement("#controls");
const sourcesButton = requireElement("#sources-button");
const sourcesContainer = requireElement("#sources");
versionLabel.textContent = `v${version.trim()}`;

async function start() {
  installShadowPatch();
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.domElement.style.touchAction = "none";
  document.body.prepend(renderer.domElement);

  const scene = new Scene();
  const sky = new Color(0xadc9df);
  scene.background = sky;
  scene.fog = new FogExp2(sky, 0.00165);
  scene.add(new HemisphereLight(0xdce9ff, 0xa39a81, 1.65));

  // Buildings and trees shadow into a cached map, the car and the walker into one per frame.
  const sunShadows = createSun();
  const { sun } = sunShadows;
  scene.add(...sunShadows.objects);

  const camera = new PerspectiveCamera(55, 1, 0.2, 1400);
  camera.layers.enable(MOVER_LAYER);
  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);
  resize();

  const world = await loadWorld();
  scene.add(world.group);
  const streets = await installStreetSigns({
    scene,
    camera,
    heightAt: world.heightAt,
    anchor: requireElement(".details"),
    url: signsUrl(world.files, world.manifestUrl),
    anisotropy: renderer.capabilities.getMaxAnisotropy(),
  });
  // The red car waits at its spawn; it keeps its pose while the player walks.
  const [carX, , carZ, carHeading] = world.carSpawn;
  let car: CarState = { x: carX, z: carZ, heading: carHeading, speed: 0, steerAngle: 0 };
  const walkerWorld: WalkerWorld = {
    resolve: walkerCollision(world.collider, car, RADIUS),
    heightAt: world.heightAt,
  };
  const [spawnX, , spawnZ, heading] = world.spawn;
  let walker = spawnWalker(spawnX, spawnZ, heading, walkerWorld);
  let orbit: Orbit = { yaw: heading, pitch: 0.35, distance: 6 };
  const character = createCharacter();
  markMovers(character.group);
  scene.add(character.group);

  const carModel = createCarModel();
  markMovers(carModel.root);
  scene.add(carModel.root);
  function placeCar(seconds: number) {
    updateCarModel(carModel, car, seconds);
    carModel.root.position.y = world.heightAt(car.x, car.z);
  }
  placeCar(0);
  let chase: ChaseCameraState | undefined;

  let mode = START_MODE;
  let shadow: NonNullable<Window["__game"]>["shadow"];
  let staticShadowUpdates = 0;
  Object.defineProperty(window, "__game", {
    value: Object.freeze({
      get mode() {
        return currentMode(mode);
      },
      get player() {
        return { x: walker.x, z: walker.z };
      },
      get render() {
        const { calls, triangles } = renderer.info.render;
        return { calls, triangles };
      },
      get shadow() {
        return shadow;
      },
      get staticShadowUpdates() {
        return staticShadowUpdates;
      },
      get car() {
        return { x: car.x, z: car.z, heading: car.heading, speed: car.speed };
      },
    }),
  });

  // Test hook (REQ-016 e2e), only with ?teleport in the URL: puts the walker (facing heading,
  // the camera behind it) or the car at x, z, as if it had walked or driven there.
  if (new URLSearchParams(window.location.search).has("teleport")) {
    Object.defineProperty(window, "__teleport", {
      value(who: "walker" | "car", x: number, z: number, heading: number) {
        if (who === "car") car = { ...car, x, z, heading, speed: 0, steerAngle: 0 };
        else {
          walker = spawnWalker(x, z, heading, walkerWorld);
          orbit = { ...orbit, yaw: heading };
        }
      },
    });
  }

  // Fly mode (V): the free camera of the preview, for looking around the slice.
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 2;
  controls.maxDistance = 500;
  controls.enabled = false;

  const keys = new Set<string>();
  function setMode(next: typeof mode) {
    if (next === mode) return;
    mode = next;
    const view = currentMode(mode);
    controls.enabled = view === "fly";
    if (view === "fly") {
      const focus = mode.ground === "car" ? car : walker;
      controls.target.set(focus.x, world.heightAt(focus.x, focus.z) + EYE_HEIGHT, focus.z);
    }
    character.group.visible = mode.ground === "walk";
    chase = undefined;
    controlsLabel.textContent = controlsText(view);
  }
  controlsLabel.textContent = controlsText(currentMode(mode));

  // F or Enter: get in within 3 m of the car; get out beside the driver door. A moving car
  // then brakes to a stop by itself (see the walk branch of the frame loop).
  function useCar() {
    if (mode.ground === "walk") {
      setMode(pressUse(mode, canEnterCar(walker, car), false));
      return;
    }
    const spot = exitPlacement(car, RADIUS, (x, z) => isStandable(world.collider, x, z, RADIUS));
    const next = pressUse(mode, false, spot !== undefined);
    if (spot && next !== mode) {
      walkerWorld.resolve = walkerCollision(world.collider, car, RADIUS);
      walker = spawnWalker(spot.x, spot.z, car.heading, walkerWorld);
      orbit = { ...orbit, yaw: car.heading };
    }
    setMode(next);
  }

  // Sources: the HUD button opens the dialog with every dataset and code credit (REQ-009).
  const sources = renderSources(sourcesContainer, collectSources(world));
  sourcesButton.addEventListener("click", () => {
    keys.clear();
    // showModal remembers this focus and restores it when the dialog closes.
    sourcesButton.focus();
    sources.showModal();
  });
  sourcesButton.hidden = false;

  // Enter and Space press a focused button only after Tab; any other game key ends that.
  let navigating = false;
  const onControl = (event: KeyboardEvent) =>
    event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement;
  window.addEventListener("keydown", (event) => {
    if (sources.open) return;
    const route = routeKey(navigating, event.code, onControl(event));
    navigating = route.navigating;
    if (route.toPage) return;
    if (!isGameKey(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.code === FLY_KEY || isUseKey(event.code)) {
      if (event.repeat) return;
      if (event.code === FLY_KEY) setMode(pressFly(mode));
      else useCar();
      return;
    }
    keys.add(event.code);
  });
  window.addEventListener("keyup", (event) => {
    keys.delete(event.code);
    // A button can also be pressed by the Space keyup; keep it for the handbrake.
    if (!sources.open && !navigating && event.code === "Space" && onControl(event)) {
      event.preventDefault();
    }
  });
  window.addEventListener("blur", () => keys.clear());

  // Walk mode: drag to look around the player, wheel to zoom.
  let drag: { id: number; x: number; y: number } | undefined;
  const canvas = renderer.domElement;
  canvas.addEventListener("pointerdown", (event) => {
    if (currentMode(mode) !== "walk" || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    orbit = orbitDrag(orbit, event.clientX - drag.x, event.clientY - drag.y);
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
      if (currentMode(mode) !== "walk") return;
      event.preventDefault();
      orbit = orbitZoom(orbit, event.deltaY);
    },
    { passive: false },
  );

  // Queue a new frame only after the GPU has finished the last one. A slow GPU (software
  // WebGL in CI) then shows fewer frames instead of falling seconds behind the input.
  const gl = renderer.getContext() as WebGL2RenderingContext;
  let fence: WebGLSync | null = null;
  function gpuBusy() {
    if (fence && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) return true;
    if (fence) gl.deleteSync(fence);
    fence = null;
    return false;
  }

  const forward = new Vector3();
  const right = new Vector3();
  const movement = new Vector3();
  const lookAt = new Vector3();
  let rest = 0;
  let previous = performance.now();
  // Frames drawn so far, counted up to 2. The page is ready once the GPU has finished
  // the first frame: software WebGL can take seconds for it, and the tests start then.
  let drawn = 0;
  renderer.setAnimationLoop((now) => {
    const seconds = Math.min((now - previous) / 1000, MAX_FRAME);
    previous = now;
    // The trees sway in the wind, so every frame is drawn (when the GPU is free).
    updateTrees(now / 1000);
    const view = currentMode(mode);
    if (view === "fly") {
      const input = moveInput(keys);
      if (input.forward !== 0 || input.strafe !== 0) {
        camera.getWorldDirection(forward);
        right.crossVectors(forward, camera.up).normalize();
        movement.copy(forward).multiplyScalar(input.forward).addScaledVector(right, input.strafe);
        movement.normalize().multiplyScalar(FLY_SPEED * seconds);
        camera.position.add(movement);
        controls.target.add(movement);
      }
      controls.update();
    } else {
      const frame = fixedSteps(rest, seconds, MAX_FRAME / STEP);
      rest = frame.rest;
      if (view === "car") {
        for (let step = 0; step < frame.steps; step++) {
          car = resolveCarCollision(world.carGrid, car, stepCar(car, carInput(keys, car.speed)));
        }
        placeCar(frame.steps * STEP);
        chase = updateChaseCamera(car, carModel.root.position.y, seconds, chase);
        camera.position.set(chase.position.x, chase.position.y, chase.position.z);
        camera.lookAt(chase.lookAt.x, chase.lookAt.y, chase.lookAt.z);
      } else {
        if (car.speed !== 0) {
          // A car left while moving brakes to a stop by itself, the handbrake on.
          for (let step = 0; step < frame.steps; step++) {
            car = resolveCarCollision(world.carGrid, car, stepCar(car, DRIVERLESS));
          }
          placeCar(frame.steps * STEP);
          walkerWorld.resolve = walkerCollision(world.collider, car, RADIUS);
        }
        const input = moveInput(keys);
        for (let step = 0; step < frame.steps; step++) {
          walker = stepWalker(walker, input, orbit.yaw, walkerWorld);
        }
        lookAt.set(walker.x, walker.y + EYE_HEIGHT, walker.z);
        const eye = cameraPosition(orbit, lookAt, world.heightAt);
        camera.position.set(eye.x, eye.y, eye.z);
        camera.lookAt(lookAt);
      }
    }
    const hud = hudText(view, car.speed);
    if (modeLabel.textContent !== hud) modeLabel.textContent = hud;
    character.group.position.set(walker.x, walker.y, walker.z);
    character.group.rotation.y = walker.heading;
    poseCharacter(character, gaitSwing(walker.stride, walker.speed));

    streets.update(camera.position, mode.ground, walker, car, now);

    const focus =
      view === "fly"
        ? camera.position
        : mode.ground === "car"
          ? carModel.root.position
          : character.group.position;
    sunShadows.follow(focus.x, world.heightAt(focus.x, focus.z), focus.z);
    if (gpuBusy()) return;
    if (drawn === 1) {
      status.hidden = true;
      performance.mark("world-ready");
      window.__ready = true;
    }
    world.updateTreeLod(camera.position);
    const updateStatic = sun.shadow.needsUpdate;
    renderer.render(scene, camera);
    if (updateStatic && !sun.shadow.needsUpdate) staticShadowUpdates += 1;
    // The mover map is redrawn in every frame.
    shadow = { x: car.x, z: car.z, heading: car.heading, walkerVisible: character.group.visible };
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    drawn = Math.min(drawn + 1, 2);
  });
}

void start().catch((error: unknown) => {
  status.textContent = "Could not load Turnerschule. Reload to try again.";
  console.error(error);
});
