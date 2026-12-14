// SPDX-License-Identifier: GPL-3.0-or-later
// Entry point glue: wires the HUD and the scene. Covered by the end-to-end test (D-007).
import "./style.css";
import { createTestScene } from "./scene";
import { hudText } from "./version";

const canvas = document.querySelector<HTMLCanvasElement>("#scene");
const hud = document.querySelector<HTMLDivElement>("#hud");
if (!canvas || !hud) {
  throw new Error("index.html must contain #scene and #hud");
}
hud.textContent = hudText(__APP_VERSION__, false);
createTestScene(canvas).start(() => {
  hud.textContent = hudText(__APP_VERSION__, true);
  window.__ready = true;
});
