// SPDX-License-Identifier: GPL-3.0-or-later
// Scene glue: renderer, lights, input events and the frame loop. The logic it calls
// (walker, collision, camera, input) lives in tested modules under src/game/.
import {
  AgXToneMapping,
  Color,
  DirectionalLight,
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
import { createCharacter, poseCharacter } from "./character";
import { FLY_KEY, isGameKey, moveInput } from "./game/input";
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
versionLabel.textContent = `v${version.trim()}`;

async function start() {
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

  const sun = new DirectionalLight(0xffefd7, 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -100,
    right: 100,
    top: 100,
    bottom: -100,
    near: 1,
    far: 350,
  });
  sun.shadow.normalBias = 0.3;
  sun.shadow.bias = -0.00015;
  sun.shadow.autoUpdate = false;
  scene.add(sun, sun.target);

  const camera = new PerspectiveCamera(55, 1, 0.2, 1400);
  // Draw only when something changed, so an idle page costs no GPU time.
  let needsRender = true;
  function resize() {
    needsRender = true;
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);
  resize();

  const world = await loadWorld();
  scene.add(world.group);
  const walkerWorld: WalkerWorld = {
    resolve: (px, pz, x, z) => world.collider.resolve(px, pz, x, z, RADIUS),
    heightAt: world.heightAt,
  };
  const [spawnX, , spawnZ, heading] = world.spawn;
  let walker = spawnWalker(spawnX, spawnZ, heading, walkerWorld);
  let orbit: Orbit = { yaw: heading, pitch: 0.35, distance: 6 };
  const character = createCharacter();
  scene.add(character.group);
  Object.defineProperty(window, "__game", {
    value: Object.freeze({
      get player() {
        return { x: walker.x, z: walker.z };
      },
    }),
  });

  // Fly mode (V): the free camera of the preview, for looking around the slice.
  let flying = false;
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 2;
  controls.maxDistance = 500;
  controls.enabled = false;
  controls.addEventListener("change", () => {
    needsRender = true;
  });
  function toggleFly() {
    flying = !flying;
    controls.enabled = flying;
    needsRender = true;
    if (flying) controls.target.set(walker.x, walker.y + EYE_HEIGHT, walker.z);
  }

  const keys = new Set<string>();
  window.addEventListener("keydown", (event) => {
    if (!isGameKey(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.code === FLY_KEY) {
      if (!event.repeat) toggleFly();
      return;
    }
    keys.add(event.code);
  });
  window.addEventListener("keyup", (event) => keys.delete(event.code));
  window.addEventListener("blur", () => keys.clear());

  // Walk mode: drag to look around the player, wheel to zoom.
  let drag: { id: number; x: number; y: number } | undefined;
  const canvas = renderer.domElement;
  canvas.addEventListener("pointerdown", (event) => {
    if (flying || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    orbit = orbitDrag(orbit, event.clientX - drag.x, event.clientY - drag.y);
    needsRender = true;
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
      if (flying) return;
      event.preventDefault();
      orbit = orbitZoom(orbit, event.deltaY);
      needsRender = true;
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
  const shadowCenter = new Vector3(Infinity, 0, Infinity);
  const sunOffset = new Vector3(-85, 145, -55);
  let rest = 0;
  let previous = performance.now();
  let firstFrame = true;
  renderer.setAnimationLoop((now) => {
    const seconds = Math.min((now - previous) / 1000, MAX_FRAME);
    previous = now;
    const input = moveInput(keys);
    if (flying) {
      if (input.forward !== 0 || input.strafe !== 0) {
        camera.getWorldDirection(forward);
        right.crossVectors(forward, camera.up).normalize();
        movement.copy(forward).multiplyScalar(input.forward).addScaledVector(right, input.strafe);
        movement.normalize().multiplyScalar(FLY_SPEED * seconds);
        camera.position.add(movement);
        controls.target.add(movement);
        needsRender = true;
      }
      controls.update();
    } else {
      const frame = fixedSteps(rest, seconds, MAX_FRAME / STEP);
      rest = frame.rest;
      const before = walker;
      for (let step = 0; step < frame.steps; step++) {
        walker = stepWalker(walker, input, orbit.yaw, walkerWorld);
      }
      const changed = (["x", "z", "heading", "speed"] as const).some(
        (name) => walker[name] !== before[name],
      );
      if (changed) {
        needsRender = true;
      }
      lookAt.set(walker.x, walker.y + EYE_HEIGHT, walker.z);
      const eye = cameraPosition(orbit, lookAt, world.heightAt);
      camera.position.set(eye.x, eye.y, eye.z);
      camera.lookAt(lookAt);
    }
    character.group.position.set(walker.x, walker.y, walker.z);
    character.group.rotation.y = walker.heading;
    poseCharacter(character, gaitSwing(walker.stride, walker.speed));

    const focus = flying ? camera.position : character.group.position;
    if (Math.hypot(focus.x - shadowCenter.x, focus.z - shadowCenter.z) >= 12) {
      shadowCenter.set(focus.x, walker.y, focus.z);
      sun.target.position.copy(shadowCenter);
      sun.position.copy(shadowCenter).add(sunOffset);
      sun.shadow.needsUpdate = true;
      needsRender = true;
    }
    if (!needsRender || gpuBusy()) return;
    needsRender = false;
    renderer.render(scene, camera);
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (firstFrame) {
      firstFrame = false;
      status.hidden = true;
      requestAnimationFrame(() => {
        performance.mark("world-ready");
        window.__ready = true;
      });
    }
  });
}

void start().catch((error: unknown) => {
  status.textContent = "Could not load Turnerschule. Reload to try again.";
  console.error(error);
});
