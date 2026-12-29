// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: who is at home: a figure like the player's in other clothes, who sits or stands, turns
 * to the player and says something in a speech bubble.
 */
import {
  type BufferAttribute,
  CanvasTexture,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { createCharacter, poseCharacter } from "../character";
import { PALETTE } from "../character/cloth";
import { gaitPose, spawnGait } from "../character/gait";
import { createFigurePose } from "../character/pose";
import type { BubbleCanvas } from "../npc/bubbles";
import { createRng, mixSeed } from "../rng";
import type { Painter } from "../street/signFaces";
import { worldText } from "../ui/worldText";
import { linear } from "./brush";
import type { Stay } from "./furnish";
import { LINES, PRESENCE } from "./lines";
import { type Plan, type Room, STOREY } from "./plan";

type Rgb = readonly [number, number, number];
const SKIN = [0xe3b293, 0xc98d68, 0x9a6242, 0xf0c8ac] as const;
const HAIR = [0x3b2619, 0x171311, 0x8a5a2b, 0xc9a45c, 0xa8a39c, 0x7a2f1c] as const;
const TOP = [0xb23b33, 0x2f5f8a, 0xe0a83a, 0x6b8f5a, 0x8a5a86, 0xe8e4da, 0x35454f] as const;
const LEGS = [0x39404d, 0x6b5a45, 0x7d7f82, 0x2f3b30, 0x8a4b3c] as const;

/** Paints the clothes, skin and hair of a figure in other colours, with their folds. */
export function recolour(
  colours: BufferAttribute,
  to: { skin: number; hair: number; top: number; legs: number },
): void {
  const pairs: readonly (readonly [Rgb, number])[] = [
    [PALETTE.jacket, to.top],
    [PALETTE.rib, to.top],
    [PALETTE.denim, to.legs],
    [PALETTE.denimLight, to.legs],
    [PALETTE.skin, to.skin],
    [PALETTE.skinDeep, to.skin],
    [PALETTE.hair, to.hair],
    [PALETTE.brow, to.hair],
  ];
  for (let i = 0; i < colours.count; i++) {
    const c: Rgb = [colours.getX(i), colours.getY(i), colours.getZ(i)];
    let best = { off: 0.012, k: 0, colour: -1 };
    for (const [p, colour] of pairs) {
      // The colour as a brighter or darker shade of one of the palette.
      const k = (c[0] * p[0] + c[1] * p[1] + c[2] * p[2]) / (p[0] ** 2 + p[1] ** 2 + p[2] ** 2);
      const off =
        Math.hypot(c[0] - k * p[0], c[1] - k * p[1], c[2] - k * p[2]) + 0.01 * Math.abs(k - 1);
      if (off < best.off) best = { off, k, colour };
    }
    if (best.colour < 0) continue;
    const [r, g, b] = linear(best.colour);
    colours.setXYZ(i, r * best.k, g * best.k, b * best.k);
  }
  colours.needsUpdate = true;
}

/** Pixels of a speech bubble, and metres for each of them. */
const BUBBLE = { height: 128, pad: 8, corner: 34, tail: 20, font: "bold 44px sans-serif" } as const;
const METRES = 0.0034;

/** Draws one line in a bubble that is as wide as the line. */
export function drawSpeech(
  canvas: BubbleCanvas,
  context: Painter & { measureText(text: string): { width: number } },
  line: string,
): void {
  const { height, pad, corner, tail, font } = BUBBLE;
  context.font = font;
  canvas.width = Math.ceil(context.measureText(line).width) + 2 * (pad + corner);
  canvas.height = height;
  const [left, right, top, bottom, middle] = [
    pad,
    canvas.width - pad,
    pad,
    height - pad - tail,
    canvas.width / 2,
  ];
  context.beginPath();
  context.moveTo(left + corner, top);
  context.lineTo(right - corner, top);
  context.arc(right - corner, top + corner, corner, -Math.PI / 2, 0);
  context.arc(right - corner, bottom - corner, corner, 0, Math.PI / 2);
  context.lineTo(middle + tail, bottom);
  context.lineTo(middle, bottom + tail);
  context.lineTo(middle - tail, bottom);
  context.arc(left + corner, bottom - corner, corner, Math.PI / 2, Math.PI);
  context.arc(left + corner, top + corner, corner, Math.PI, 1.5 * Math.PI);
  context.closePath();
  context.fillStyle = "#fffdf6";
  context.fill();
  context.strokeStyle = "#20242c";
  context.lineWidth = 5;
  context.stroke();
  context.fillStyle = "#20242c";
  // A new width has reset the canvas.
  context.font = font;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(line, middle, (top + bottom) / 2);
}

/** Seconds that a line stays, the pause before the next one, and how near the player must be (m). */
export const SPEAK = { shown: 4, pause: 7, first: 0.9, near: 6 } as const;

/** Where somebody sits or stands in this house; undefined when nobody is at home. */
export function whoIsHome({ facts }: Plan, stays: readonly Stay[]): Stay | undefined {
  const rng = createRng(mixSeed(facts.seed, 4));
  if (rng.next() >= PRESENCE[facts.kind]) return undefined;
  const good =
    facts.kind === "shop"
      ? stays.slice(0, 1)
      : stays.filter(({ room }) => room.level === 0 && room.kind !== "bedroom");
  // Half of them sit when there is a seat.
  const seats = good.filter(({ seat }) => seat > 0);
  const from = seats.length > 0 && rng.next() < 0.5 ? seats : good;
  return from[rng.int(from.length)];
}

const turned = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function createPerson({ facts }: Plan, stay: Stay, createCanvas: () => BubbleCanvas) {
  const rng = createRng(mixSeed(facts.seed, 5));
  const pick = <T>(list: readonly T[]) => list[rng.int(list.length)] as T;
  const figure = createCharacter();
  const { mesh } = figure.rig;
  recolour(mesh.geometry.getAttribute("color") as BufferAttribute, {
    skin: pick(SKIN),
    hair: pick(HAIR),
    top: pick(TOP),
    legs: pick(LEGS),
  });
  const size = rng.range(0.92, 1.04);
  figure.group.scale.setScalar(size);
  const floor = stay.room.level * STOREY;
  figure.group.position.set(stay.x, floor, stay.z);
  figure.group.rotation.y = stay.heading;

  const pose = createFigurePose();
  const seated = stay.seat > 0;
  if (seated) {
    const hips = stay.seat / size + 0.1;
    pose.pelvis.y = hips;
    pose.pelvis.pitch = -0.1;
    pose.spine.pitch = 0.08;
    for (const [i, side] of [1, -1].entries()) {
      Object.assign(pose.arms[i] as object, { pitch: 0.42, roll: 0.14, elbow: 0.85 });
      Object.assign(pose.feet[i] as object, {
        x: side * 0.12,
        y: 0.085,
        z: 0.42,
        yaw: side * 0.12,
      });
    }
  } else gaitPose(spawnGait(), 0, pose);

  const lines = LINES[facts.kind === "shop" ? (facts.goods ?? "supermarket") : facts.kind];
  let line = rng.int(lines.length);
  const canvas = createCanvas();
  const context = canvas.getContext("2d") as Parameters<typeof drawSpeech>[1] | null;
  const map = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
  map.colorSpace = SRGBColorSpace;
  const material = new MeshBasicMaterial({
    ...{ map, toneMapped: false, depthTest: false, transparent: true },
  });
  // A plain face that the house turns to the camera.
  const bubble = new Mesh(new PlaneGeometry(1, 1), material);
  bubble.renderOrder = 9;
  bubble.visible = false;
  const above = floor + (seated ? 1.62 : 2.02) * size + 0.18;
  bubble.position.set(stay.x, above, stay.z);

  let clock = 0;
  /** Seconds until the bubble comes or goes. */
  let wait: number = SPEAK.first;
  let look = 0;
  return {
    figure: figure.group,
    bubble,
    /** What the bubble says now. */
    get says() {
      return bubble.visible ? (lines[line] as string) : undefined;
    },
    update(seconds: number, player: { x: number; z: number; room: Room | undefined }) {
      clock += seconds;
      const [dx, dz] = [player.x - stay.x, player.z - stay.z];
      const near = player.room === stay.room && Math.hypot(dx, dz) < SPEAK.near;
      const wish = near ? turned(figure.group.rotation.y, Math.atan2(dx, dz)) : 0;
      if (!seated && Math.abs(wish) > 0.5)
        figure.group.rotation.y += Math.sign(wish) * Math.min(2.4 * seconds, Math.abs(wish) - 0.5);
      const most = seated ? 1.15 : 0.7;
      look += (Math.min(most, Math.max(-most, wish)) - look) * Math.min(1, 6 * seconds);
      pose.head.yaw = look * 0.75;
      pose.chest.yaw = look * 0.25;
      pose.chest.pitch = 0.015 * Math.sin(clock * 1.7);
      // Hands that talk along with the words.
      const talk = bubble.visible ? Math.sin(clock * 5) * 0.12 + 0.3 : 0;
      const arm = pose.arms[0];
      arm.pitch += ((seated ? 0.42 : 0) + talk - arm.pitch) * Math.min(1, 7 * seconds);
      arm.elbow += ((seated ? 0.85 : 0.2) + 2.6 * talk - arm.elbow) * Math.min(1, 7 * seconds);
      poseCharacter(figure, pose);
      if (!near && !bubble.visible) return;
      wait -= seconds;
      // Nobody talks through a wall.
      if (near ? wait > 0 : player.room === stay.room && wait > 0) return;
      if (bubble.visible) {
        bubble.visible = false;
        wait = SPEAK.pause;
        line = (line + 1) % lines.length;
        return;
      }
      if (!context) return;
      drawSpeech(canvas, context, lines[line] as string);
      // The size of a texture on the graphics card is fixed, so a new line gets a new one.
      map.dispose();
      map.needsUpdate = true;
      // REQ-072: the text size option. A larger bubble grows upwards, away from the head.
      const metres = METRES * worldText.value;
      bubble.scale.set(canvas.width * metres, canvas.height * metres, 1);
      bubble.position.y = above + (canvas.height * (metres - METRES)) / 2;
      bubble.visible = true;
      wait = SPEAK.shown;
    },
    dispose() {
      mesh.geometry.dispose();
      mesh.skeleton.dispose();
      (mesh.material as { dispose(): void }).dispose();
      map.dispose();
      bubble.geometry.dispose();
      material.dispose();
    },
  };
}
