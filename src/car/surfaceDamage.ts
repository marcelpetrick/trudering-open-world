// SPDX-License-Identifier: GPL-3.0-or-later
import {
  DataTexture,
  DoubleSide,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type MeshPhysicalMaterial,
} from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import { buildGlass } from "./cabin";
import {
  CLEAN_WEAR,
  GLASS_NAMES,
  PANEL_NAMES,
  glassState,
  panelState,
  type GlassName,
  type PanelName,
  type WearState,
} from "./damage";

const SIZE = 128;

function texture(
  draw: (
    line: (x: number, y: number, u: number, v: number, value: number, alpha: number) => void,
  ) => void,
) {
  const rgba = new Uint8Array(SIZE * SIZE * 4);
  draw((x, y, u, v, value, alpha) => {
    const steps = Math.ceil(Math.hypot(u - x, v - y)) * 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / Math.max(1, steps);
      const px = Math.round(x + (u - x) * t);
      const py = Math.round(y + (v - y) * t);
      if (px < 0 || px >= SIZE || py < 0 || py >= SIZE) continue;
      const at = (px + py * SIZE) * 4;
      rgba.set([value, value, value, alpha], at);
    }
  });
  const result = new DataTexture(rgba, SIZE, SIZE);
  result.needsUpdate = true;
  return result;
}

export function crackTexture() {
  return texture((line) => {
    const radial = (angle: number, length: number) =>
      [62 + Math.cos(angle) * length, 54 + Math.sin(angle) * length] as const;
    for (let i = 0; i < 13; i++) {
      const angle = i * 2.399963;
      const elbow = radial(angle, 19 + (i % 5) * 4);
      line(62, 54, ...elbow, 235, 230);
      line(...elbow, ...radial(angle + 0.1, 39 + (i % 7) * 9), 210, 170);
      line(...radial(angle, 12 + (i % 4) * 3), ...radial(angle + 0.42, 24 + (i % 3) * 4), 225, 175);
    }
  });
}

function scratchTexture() {
  return texture((line) => {
    for (let i = 0; i < 19; i++) {
      const x = 5 + ((i * 13) % 39);
      const y = 31 + ((i * 11) % 66);
      const end = 78 + ((i * 17) % 47);
      const slope = (i % 11) - 5;
      line(x, y, end, y + slope, 21, 183);
      line(x + 1, y + 1, end - 2, y + slope + 1, 192 + (i % 4) * 11, 225);
      line(x + 9, y + 2, end - 12, y + slope + 2, 141, 134);
    }
  });
}

export interface PanelRig {
  readonly hinge: Group;
  readonly skin: Group;
  readonly scratch: Group;
  surface?: Mesh;
}

export interface DamageRig {
  readonly panels: Record<PanelName, PanelRig>;
  readonly glass: Record<
    GlassName,
    {
      pane: Mesh<BufferGeometry, MeshPhysicalMaterial>;
      cracks: Mesh<BufferGeometry, MeshBasicMaterial>;
    }
  >;
  readonly steering: Mesh;
  readonly driver: Mesh;
  readonly scratchMaterial: MeshBasicMaterial;
  last: WearState;
}

function pivot(name: PanelName, x: number, y: number, z: number): PanelRig {
  const hinge = new Group();
  hinge.name = name;
  hinge.position.set(x, y, z);
  const skin = new Group();
  skin.position.set(-x, -y, -z);
  const scratch = new Group();
  skin.add(scratch);
  hinge.add(skin);
  return { hinge, skin, scratch };
}

export function buildDamageRig(
  glass: MeshPhysicalMaterial,
  steering: Mesh,
  driver: Mesh,
): DamageRig {
  const cracked = new MeshBasicMaterial({
    map: crackTexture(),
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const scratchMaterial = new MeshBasicMaterial({
    map: scratchTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const panes = buildGlass(glass);
  // Never drawn: with it the shader of the scratches compiles while the game loads and not in the
  // first crash (REQ-073).
  const standIn = new Mesh(panes.windshield.geometry, scratchMaterial);
  standIn.visible = false;
  panes.windshield.add(standIn);
  return {
    panels: {
      frontBumper: pivot("frontBumper", -0.75, 0.49, 1.86),
      rearBumper: pivot("rearBumper", 0.75, 0.49, -1.86),
      bonnet: pivot("bonnet", 0, 0.88, 0.79),
      boot: pivot("boot", 0, 1.35, -1.18),
      frontLeft: pivot("frontLeft", 0.82, 0.81, 0.78),
      frontRight: pivot("frontRight", -0.82, 0.81, 0.78),
      rearLeft: pivot("rearLeft", 0.82, 0.81, -0.27),
      rearRight: pivot("rearRight", -0.82, 0.81, -0.27),
      wingLeft: pivot("wingLeft", 0.78, 0.76, 0.84),
      wingRight: pivot("wingRight", -0.78, 0.76, 0.84),
      mirrorLeft: pivot("mirrorLeft", 0.77, 0.96, 0.62),
      mirrorRight: pivot("mirrorRight", -0.77, 0.96, 0.62),
    },
    glass: Object.fromEntries(
      GLASS_NAMES.map((name) => {
        const pane = panes[name];
        const cracks = new Mesh(pane.geometry, cracked);
        cracks.renderOrder = 4;
        cracks.visible = false;
        pane.add(cracks);
        return [name, { pane, cracks }] as const;
      }),
    ) as DamageRig["glass"],
    driver,
    steering,
    scratchMaterial,
    last: CLEAN_WEAR,
  };
}

export interface Separation {
  readonly detach: (name: PanelName, hinge: Group) => void;
  readonly shatter: (name: GlassName, pane: Mesh) => void;
}

function hingeAngle(name: PanelName, speed: number, turn: number, now: number) {
  const sway = Math.sin(now * (4 + Math.min(Math.abs(speed), 30) * 0.4));
  const flap = sway * Math.min(0.13, Math.abs(speed) * 0.01);
  switch (name) {
    case "bonnet":
      return [-0.62 - flap, 0.06, 0];
    case "boot":
      return [-0.46 + flap, 0, 0.08];
    // REQ-038: the low corner rests on the ground (DRAG_POINTS in scrape.ts); driving only
    // bounces it up.
    case "frontBumper":
      return [0.1, -0.06, -0.136 + Math.abs(flap) * 0.3];
    case "rearBumper":
      return [-0.1, 0.06, 0.152 - Math.abs(flap) * 0.3];
    default: {
      const left = name.endsWith("Left");
      const swing = 0.32 + flap + Math.min(0.32, Math.abs(turn * speed) * 0.06);
      return [-0.09, left ? -swing : swing, left ? -0.09 : 0.09];
    }
  }
}

function updateScratches(rig: DamageRig, wear: WearState) {
  for (const { scratch } of Object.values(rig.panels)) {
    while (scratch.children.length) {
      const mesh = scratch.children[0] as Mesh;
      mesh.geometry.dispose();
      scratch.remove(mesh);
    }
  }
  for (const { panel, at, length } of wear.scratches) {
    const piece = rig.panels[panel];
    if (!piece.surface || length < 0.012) continue;
    const bumper = panel === "frontBumper" || panel === "rearBumper";
    const sign = panel.endsWith("Right") || panel === "rearBumper" ? -1 : 1;
    const point = bumper ? new Vector3(at, 0.44, sign * 2) : new Vector3(sign * 0.84, 0.59, at);
    const localRotation = new Quaternion().setFromAxisAngle(
      new Vector3(0, 1, 0),
      bumper ? (sign > 0 ? 0 : Math.PI) : (sign * Math.PI) / 2,
    );
    piece.skin.updateWorldMatrix(true, true);
    const worldRotation = piece.skin.getWorldQuaternion(new Quaternion()).multiply(localRotation);
    const size = new Vector3(length, 0.19, 0.88);
    const decal = new DecalGeometry(
      piece.surface,
      piece.skin.localToWorld(point),
      new Euler().setFromQuaternion(worldRotation),
      size,
    );
    decal.applyMatrix4(new Matrix4().copy(piece.skin.matrixWorld).invert());
    const mesh = new Mesh(decal, rig.scratchMaterial);
    mesh.name = "scratch decal";
    mesh.renderOrder = 3;
    mesh.layers.mask = piece.surface.layers.mask;
    piece.scratch.add(mesh);
  }
}

export function showDamage(
  rig: DamageRig,
  wear: WearState,
  now: number,
  speed: number,
  turn: number,
  separation?: Separation,
): void {
  for (const name of GLASS_NAMES) {
    const { pane, cracks } = rig.glass[name];
    const state = glassState(wear.glass[name] ?? 0);
    if (state === "shattered" && glassState(rig.last.glass[name] ?? 0) !== "shattered") {
      separation?.shatter(name, pane);
    }
    pane.visible = state !== "shattered";
    cracks.visible = state === "cracked";
  }
  for (const name of PANEL_NAMES) {
    const { hinge } = rig.panels[name];
    const state = panelState(wear.panels[name]);
    if (state === "torn-off" && panelState(rig.last.panels[name]) !== "torn-off") {
      separation?.detach(name, hinge);
    }
    hinge.visible = state !== "torn-off";
    const [x = 0, y = 0, z = 0] = state === "loose" ? hingeAngle(name, speed, turn, now) : [];
    hinge.rotation.set(x, y, z);
  }
  if (
    wear.scratches !== rig.last.scratches ||
    (wear.scratches.length > 0 && wear.panels !== rig.last.panels)
  ) {
    updateScratches(rig, wear);
  }
  rig.last = wear;
}
