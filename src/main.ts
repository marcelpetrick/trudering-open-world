// SPDX-License-Identifier: GPL-3.0-or-later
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
import { loadWorld } from "./world";

declare global {
  interface Window {
    __ready?: boolean;
  }
}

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

  const camera = new PerspectiveCamera(55, 1, 0.5, 1400);
  let needsRender = true;
  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    needsRender = true;
  }
  window.addEventListener("resize", resize);
  resize();

  const world = await loadWorld();
  scene.add(world.group);
  const [x, y, z, heading] = world.spawn;
  camera.position.set(x, y + 42, z);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.addEventListener("change", () => {
    needsRender = true;
  });
  controls.enableDamping = true;
  controls.minDistance = 2;
  controls.maxDistance = 500;
  controls.target.set(0, world.schoolY + 5, 0);
  if (Math.hypot(x, z) < 1) {
    controls.target.set(x + 40 * Math.sin(heading), y + 5, z + 40 * Math.cos(heading));
  }
  controls.update();

  const keys = new Set<string>();
  const flyKeys = ["KeyW", "KeyA", "KeyS", "KeyD"];
  window.addEventListener("keydown", (event) => {
    if (flyKeys.includes(event.code) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      keys.add(event.code);
    }
  });
  window.addEventListener("keyup", (event) => keys.delete(event.code));
  window.addEventListener("blur", () => keys.clear());

  const forward = new Vector3();
  const right = new Vector3();
  const movement = new Vector3();
  const shadowCenter = new Vector3(Infinity, y, Infinity);
  const sunOffset = new Vector3(-85, 145, -55);
  let previous = performance.now();
  let firstFrame = true;
  renderer.setAnimationLoop((now) => {
    const seconds = Math.min((now - previous) / 1000, 0.1);
    previous = now;
    const advance = Number(keys.has("KeyW")) - Number(keys.has("KeyS"));
    const strafe = Number(keys.has("KeyD")) - Number(keys.has("KeyA"));
    const flying = advance !== 0 || strafe !== 0;
    if (flying) {
      camera.getWorldDirection(forward);
      right.crossVectors(forward, camera.up).normalize();
      movement.copy(forward).multiplyScalar(advance).addScaledVector(right, strafe);
      movement.normalize().multiplyScalar(30 * seconds);
      camera.position.add(movement);
      controls.target.add(movement);
    }

    controls.update();
    const shadowDistance = Math.hypot(
      camera.position.x - shadowCenter.x,
      camera.position.z - shadowCenter.z,
    );
    if (shadowDistance >= 12) {
      shadowCenter.set(camera.position.x, y, camera.position.z);
      sun.target.position.copy(shadowCenter);
      sun.position.copy(shadowCenter).add(sunOffset);
      sun.shadow.needsUpdate = true;
    }
    if (needsRender || flying) {
      renderer.render(scene, camera);
      needsRender = false;
    }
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
