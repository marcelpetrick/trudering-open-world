// SPDX-License-Identifier: GPL-3.0-or-later
// Three.js scene glue. It needs a GPU (WebGL), so the end-to-end test covers it (D-007).
import * as THREE from "three";
import { choosePixelRatio, viewportSize } from "./viewport";

const SKY = 0x9ec9ef;

export interface TestScene {
  start(onFirstFrame: () => void): void;
}

function addBoxes(scene: THREE.Scene): void {
  const colours = [0xc8553d, 0xe8d8b0, 0x6a8caf, 0x8f9c5b, 0xb5b5b5];
  colours.forEach((colour, i) => {
    const height = 2 + i * 1.5;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(4, height, 4),
      new THREE.MeshStandardMaterial({ color: colour, roughness: 0.8 }),
    );
    const angle = (i / colours.length) * Math.PI * 2;
    box.position.set(Math.cos(angle) * 12, height / 2, Math.sin(angle) * 12);
    box.castShadow = true;
    box.receiveShadow = true;
    scene.add(box);
  });
}

function addLights(scene: THREE.Scene): void {
  scene.add(new THREE.HemisphereLight(SKY, 0x5b6b3a, 1.2));
  const sun = new THREE.DirectionalLight(0xfff2dd, 3);
  sun.position.set(30, 50, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30;
  sun.shadow.camera.bottom = -30;
  scene.add(sun);
}

function addGround(scene: THREE.Scene): void {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.MeshStandardMaterial({ color: 0x6f8f4e, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
}

export function createTestScene(canvas: HTMLCanvasElement): TestScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 40, 180);
  addGround(scene);
  addBoxes(scene);
  addLights(scene);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
  camera.position.set(26, 16, 30);
  camera.lookAt(0, 2, 0);

  const resize = (): void => {
    const size = viewportSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(choosePixelRatio(window.devicePixelRatio));
    renderer.setSize(size.width, size.height);
    camera.aspect = size.aspect;
    camera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);
  resize();

  return {
    start(onFirstFrame) {
      let first = true;
      renderer.setAnimationLoop(() => {
        renderer.render(scene, camera);
        if (first) {
          first = false;
          onFirstFrame();
        }
      });
    },
  };
}
