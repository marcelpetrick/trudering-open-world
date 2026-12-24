// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The streets and the houses below the big map (REQ-063, docs/tech.md B44). They are drawn into two
 * pictures: a coarse one of the whole world, and a sharp one of the window and its surroundings.
 * Each frame draws a small part of a new picture and copies the ready ones to the page.
 */
import type { WorldBounds } from "../game/worldArea";
import { context2d, fillStreets } from "../ui/mapInk";
import type { StreetTile } from "../ui/minimap";
import { createBudget } from "./budget";
import type { Spot } from "./network";
import type { Size, View } from "./view";

/** The colour of the ground, and of the houses on it. */
const LAND = "#1b272b";
const HOUSE = "#3c4f55";
/** Time per frame for a new picture (ms); a slow frame gives more. */
const BUDGET = 4;
/** The sharp picture is wider than the window by this share on each side. */
const MARGIN = 0.25;
/** The longer side of the picture of the whole world, in pixels. */
const WHOLE = 1400;
/** Side of a block of houses (m). */
const BLOCK = 200;

type Ring = readonly Spot[];

interface Block extends WorldBounds {
  readonly rings: Ring[];
}

/** A part of the world that is drawn in one go. */
interface Part extends WorldBounds {
  draw(ink: CanvasRenderingContext2D, scale: number): void;
}

interface Sheet {
  readonly canvas: HTMLCanvasElement;
  readonly ink: CanvasRenderingContext2D;
  /** The place of its upper left corner, and its pixels per metre. */
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  readonly parts: readonly Part[];
  /** The parts drawn so far. */
  next: number;
}

/** Groups the outlines of the houses by the square of their first corner. */
export function houseBlocks(rings: readonly Ring[]): Block[] {
  const blocks = new Map<string, Block>();
  for (const ring of rings) {
    const [first] = ring as [Spot];
    const key = `${Math.floor(first.x / BLOCK)} ${Math.floor(first.z / BLOCK)}`;
    const block = blocks.get(key) ?? {
      ...{ xMin: Infinity, zMin: Infinity, xMax: -Infinity, zMax: -Infinity },
      rings: [],
    };
    for (const { x, z } of ring) {
      block.xMin = Math.min(block.xMin, x);
      block.zMin = Math.min(block.zMin, z);
      block.xMax = Math.max(block.xMax, x);
      block.zMax = Math.max(block.zMax, z);
    }
    block.rings.push(ring);
    blocks.set(key, block);
  }
  return [...blocks.values()];
}

export interface BackdropOptions {
  readonly bounds: WorldBounds;
  /** The outlines of the houses; a courtyard runs the other way round. */
  readonly houses: readonly Ring[];
  readonly streets: readonly StreetTile[];
  /** Side of a street tile (m). */
  readonly tileSize: number;
  readonly canvas: () => HTMLCanvasElement;
  /** Milliseconds. */
  readonly now: () => number;
}

export function createBackdrop({
  bounds,
  houses,
  streets,
  tileSize,
  canvas,
  now,
}: BackdropOptions) {
  const parts: Part[] = [
    ...houseBlocks(houses).map((block) => ({
      ...block,
      draw(ink: CanvasRenderingContext2D) {
        ink.beginPath();
        for (const ring of block.rings) {
          ring.forEach(({ x, z }, k) => {
            if (k === 0) ink.moveTo(x, z);
            else ink.lineTo(x, z);
          });
          ink.closePath();
        }
        ink.fillStyle = HOUSE;
        ink.fill();
      },
    })),
    ...streets.map(({ x, z, triangles }) => ({
      ...{ xMin: x, zMin: z, xMax: x + tileSize, zMax: z + tileSize },
      draw(ink: CanvasRenderingContext2D, scale: number) {
        ink.translate(x, z);
        fillStreets(ink, triangles, scale);
      },
    })),
  ];

  function createSheet(area: WorldBounds, scale: number, reuse = canvas()): Sheet {
    reuse.width = Math.ceil((area.xMax - area.xMin) * scale);
    reuse.height = Math.ceil((area.zMax - area.zMin) * scale);
    const ink = context2d(reuse);
    ink.setTransform(1, 0, 0, 1, 0, 0);
    ink.fillStyle = LAND;
    ink.fillRect(0, 0, reuse.width, reuse.height);
    const near = ({ xMin, xMax, zMin, zMax }: Part) =>
      xMin < area.xMax && xMax > area.xMin && zMin < area.zMax && zMax > area.zMin;
    return {
      ...{ canvas: reuse, ink, x: area.xMin, z: area.zMin, scale },
      ...{ parts: parts.filter(near), next: 0 },
    };
  }

  /** Draws at least one part, and more until the time is up; true when the picture is ready. */
  function work(sheet: Sheet, until: number): boolean {
    const { ink, x, z, scale, parts: all } = sheet;
    while (sheet.next < all.length) {
      ink.setTransform(scale, 0, 0, scale, -x * scale, -z * scale);
      all[sheet.next]?.draw(ink, scale);
      sheet.next += 1;
      if (now() > until) break;
    }
    return sheet.next === all.length;
  }

  const whole = createSheet(
    bounds,
    WHOLE / Math.max(bounds.xMax - bounds.xMin, bounds.zMax - bounds.zMin),
  );
  const budget = createBudget(now, BUDGET);
  /** The sharp picture on the page, the next one, and a canvas that is free. */
  let current: Sheet | undefined;
  let next: Sheet | undefined;
  let spare: HTMLCanvasElement | undefined;

  return {
    /** Draws the view into a canvas of the page; true when the picture there is sharp. */
    draw(page: CanvasRenderingContext2D, view: View, size: Size, ratio: number): boolean {
      const scale = view.scale * ratio;
      const halfX = size.width / 2 / view.scale;
      const halfZ = size.height / 2 / view.scale;
      const around = (share: number): WorldBounds => ({
        xMin: Math.max(bounds.xMin, view.x - halfX * share),
        xMax: Math.min(bounds.xMax, view.x + halfX * share),
        zMin: Math.max(bounds.zMin, view.z - halfZ * share),
        zMax: Math.min(bounds.zMax, view.z + halfZ * share),
      });
      const seen = around(1);
      /** One pixel of tolerance, because a sheet starts at a whole pixel. */
      const covers = (sheet: Sheet | undefined) =>
        sheet?.scale === scale &&
        sheet.x <= seen.xMin + 1 / scale &&
        sheet.z <= seen.zMin + 1 / scale &&
        sheet.x + sheet.canvas.width / scale >= seen.xMax - 1 / scale &&
        sheet.z + sheet.canvas.height / scale >= seen.zMax - 1 / scale;

      const until = budget();
      if (work(whole, until) && !covers(current)) {
        if (!next || !covers(next)) {
          next = createSheet(around(1 + 2 * MARGIN), scale, next?.canvas ?? spare);
        }
        if (work(next, until)) {
          spare = current?.canvas;
          current = next;
          next = undefined;
        }
      }

      page.setTransform(1, 0, 0, 1, 0, 0);
      page.fillStyle = LAND;
      page.fillRect(0, 0, size.width * ratio, size.height * ratio);
      for (const sheet of current ? [whole, current] : [whole]) {
        const grow = scale / sheet.scale;
        page.setTransform(
          ...[grow, 0, 0, grow],
          Math.round((size.width / 2) * ratio + (sheet.x - view.x) * scale),
          Math.round((size.height / 2) * ratio + (sheet.z - view.z) * scale),
        );
        page.drawImage(sheet.canvas, 0, 0);
      }
      return covers(current);
    },
  };
}
