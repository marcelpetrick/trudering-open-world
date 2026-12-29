// SPDX-License-Identifier: GPL-3.0-or-later
// The marks of the big map (REQ-063) and of the minimap (REQ-054). Each has a light and a dark edge, so
// one of the two stands out on streets, houses and green, and each role has a form of its own, not only
// a colour.
import type { PlaceKind } from "../missions/places";
import { CAR, ERRAND, OUTLINE, PLAYER, TEXT } from "../ui/mapInk";
import { GARAGE_LETTER, PLACE_LETTERS, STOP_LETTER } from "./mapText";

export const POLICE = "#1a43c4";
/** The goal that the player chose, and the way to it. */
export const OWN_GOAL = "#18c79f";
/** The start lines and the gates of the races (REQ-099), as in src/race/gates.ts. */
export const RACE = "#ff7a00";
/** The colour of the way to a goal. */
export function routeColour({ own, race }: { readonly own?: boolean; readonly race?: boolean }) {
  if (race) return RACE;
  return own ? OWN_GOAL : ERRAND;
}
export const PLACE = TEXT;
export const STOP = "#004d25";
/** The tank garage (REQ-105), in the colour of the board on its roof. */
export const GARAGE_MARK = "#24404f";
/** The lamps of the traffic light mark, from the top. */
const LAMPS = ["#ff4a3d", "#ffc23d", "#4be38a"] as const;

/** Width of the light and of the dark line; the inner half of both lies below the fill. */
export const EDGE_WIDTH = 5.5;
const DARK_WIDTH = 3;
/** Marks smaller than their base size have a thinner edge; larger ones keep it. */
const edgeShare = (factor: number) => Math.min(factor, 1);
/** The side of the plate of a place, and the width of a bus stop, without the edge. */
const PLATE = 16;
const STOP_WIDTH = 14;

/** The outer size of a plate and of a bus stop at a factor, in CSS pixels. */
export const plateSize = (factor: number) => PLATE * factor + EDGE_WIDTH * edgeShare(factor);
export const stopSize = (factor: number) => STOP_WIDTH * factor + EDGE_WIDTH * edgeShare(factor);

export type MarkPen = ReturnType<typeof createMarkPen>;

/**
 * Draws marks at places in canvas pixels; sizes are CSS pixels, and `factor` changes them. `edge` is
 * the width of the light and of the dark line.
 */
export function createMarkPen(
  context: CanvasRenderingContext2D,
  ratio: number,
  factor: number,
  { light, dark } = {
    light: EDGE_WIDTH * edgeShare(factor),
    dark: DARK_WIDTH * edgeShare(factor),
  },
) {
  const full = 2 * Math.PI;

  /** Draws the path in CSS pixels, turned about its place, with its lines below its fill. */
  function shape(
    [x, y, angle]: readonly [x: number, y: number, angle: number],
    colour: string,
    path: () => void,
    edge: readonly (readonly [ink: string, width: number])[] = [
      [TEXT, light],
      [OUTLINE, dark],
    ],
  ) {
    const cos = ratio * Math.cos(angle);
    const sin = ratio * Math.sin(angle);
    context.setTransform(cos, sin, -sin, cos, x, y);
    context.beginPath();
    path();
    context.lineJoin = "round";
    for (const [ink, width] of edge) {
      context.strokeStyle = ink;
      context.lineWidth = width;
      context.stroke();
    }
    context.fillStyle = colour;
    context.fill();
  }
  /** Fills one more part of the mark that was drawn last. */
  function part(colour: string, path: () => void) {
    context.beginPath();
    path();
    context.fillStyle = colour;
    context.fill();
  }
  const box = (half: number) => {
    context.rect(-half * factor, -half * factor, 2 * half * factor, 2 * half * factor);
  };
  const disc = (radius: number, y = 0) => {
    context.arc(0, y * factor, radius * factor, 0, full);
  };
  const corners = (points: readonly (readonly [x: number, y: number])[]) => {
    points.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(x * factor, y * factor);
      else context.lineTo(x * factor, y * factor);
    });
    context.closePath();
  };
  const letter = (text: string, colour: string, size: number, y: number) => {
    context.font = `700 ${size * factor}px system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = colour;
    context.fillText(text, 0, y * factor);
  };
  const forms: Readonly<Partial<Record<PlaceKind, () => void>>> = {
    car_repair() {
      corners(
        [0, 1, 2, 3, 4, 5].map((corner) => {
          const angle = (corner / 6) * full;
          return [9 * Math.sin(angle), -9 * Math.cos(angle)] as const;
        }),
      );
    },
    school() {
      corners([
        [0, -9],
        [8, -2.5],
        [8, 7],
        [-8, 7],
        [-8, -2.5],
      ]);
    },
  };
  const square = () => {
    const half = (PLATE / 2) * factor;
    context.roundRect(-half, -half, 2 * half, 2 * half, 5 * factor);
  };

  return {
    /** REQ-021: red over amber over green. There are many, so they have the dark line alone. */
    light(x: number, y: number) {
      const path = () => {
        context.rect(-3.5 * factor, -8 * factor, 7 * factor, 16 * factor);
      };
      shape([x, y, 0], OUTLINE, path, [[OUTLINE, dark]]);
      LAMPS.forEach((colour, lamp) => {
        part(colour, () => {
          disc(2, 4.7 * (lamp - 1));
        });
      });
    },
    /** A bus stop: a disc with the letter of its sign. */
    stop(x: number, y: number) {
      shape([x, y, 0], STOP, () => {
        disc(STOP_WIDTH / 2);
      });
      letter(STOP_LETTER, TEXT, 9, 0.5);
    },
    /** REQ-105: the tank garage: a dark plate with a light letter. */
    garage(x: number, y: number) {
      shape([x, y, 0], GARAGE_MARK, square);
      letter(GARAGE_LETTER, TEXT, 11, 0.5);
    },
    /** A shop is a square, a car repair has six corners, and a school is a house. */
    plate(x: number, y: number, kind: PlaceKind) {
      shape([x, y, 0], PLACE, forms[kind] ?? square);
      const text = PLACE_LETTERS[kind];
      if (kind === "school") letter(text, OUTLINE, 9, 1.5);
      else letter(text, OUTLINE, 11, 0.5);
    },
    /** The line from the true place of a moved plate, at (x, y), to the plate. */
    leader(x: number, y: number, toX: number, toY: number) {
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.beginPath();
      context.moveTo(x / ratio, y / ratio);
      context.lineTo(toX / ratio, toY / ratio);
      for (const [ink, width] of [
        [OUTLINE, dark],
        [TEXT, 1.25],
      ] as const) {
        context.strokeStyle = ink;
        context.lineWidth = width;
        context.stroke();
      }
      context.beginPath();
      context.arc(x / ratio, y / ratio, 2.5, 0, full);
      context.strokeStyle = OUTLINE;
      context.lineWidth = 2;
      context.stroke();
      context.fillStyle = TEXT;
      context.fill();
    },
    /** A full diamond for the errand; the player's own goal has a hole. */
    goal(x: number, y: number, own: boolean, share = 1) {
      shape([x, y, Math.PI / 4], own ? OWN_GOAL : ERRAND, () => {
        box(10 * share);
        const hole = 4.5 * share * factor;
        // The other way round than the outer square, so the fill leaves it out.
        if (own) context.rect(hole, -hole, -2 * hole, 2 * hole);
      });
    },
    /** REQ-099: a flag for the start of a race and for its next gate; the foot is the place. */
    flag(x: number, y: number, share = 1) {
      shape([x, y, 0], RACE, () => {
        const size = 1.2 * share;
        corners([
          ...(
            [
              [-1.5, 0],
              [-1.5, -17],
              [10, -12.5],
              [1.5, -8],
              [1.5, 0],
            ] as const
          ).map(([right, up]) => [right * size, up * size] as const),
        ]);
      });
    },
    /** The start of an errand: a dark diamond with a small one inside. */
    start(x: number, y: number) {
      shape([x, y, Math.PI / 4], OUTLINE, () => {
        box(7.5);
      });
      part(ERRAND, () => {
        box(4);
      });
    },
    end(x: number, y: number) {
      shape([x, y, Math.PI / 4], ERRAND, () => {
        box(7.5);
      });
    },
    /** The player's vehicle; the dark windscreen is in front. */
    car(x: number, y: number, angle: number) {
      shape([x, y, angle], CAR, () => {
        context.roundRect(-5.5 * factor, -9.5 * factor, 11 * factor, 19 * factor, 2.5 * factor);
      });
      part(OUTLINE, () => {
        context.rect(-3.5 * factor, -5.5 * factor, 7 * factor, 3.5 * factor);
      });
    },
    /** The vehicle out of reach, at the edge of the minimap. */
    dot(x: number, y: number) {
      shape([x, y, 0], CAR, () => {
        disc(6);
      });
    },
    /** A disc with a white bar. */
    police(x: number, y: number, share = 1) {
      const size = share * factor;
      shape([x, y, 0], POLICE, () => {
        disc(7 * share);
      });
      part(TEXT, () => {
        context.rect(-4 * size, -1.5 * size, 8 * size, 3 * size);
      });
    },
    /** An arrow on a dark disc in a ring, so the player is found at once. */
    player(x: number, y: number, angle: number) {
      shape([x, y, angle], TEXT, () => {
        disc(14);
      });
      part(OUTLINE, () => {
        disc(11);
      });
      part(PLAYER, () => {
        corners([
          [0, -8.8],
          [5.4, 6.7],
          [0, 3.4],
          [-5.4, 6.7],
        ]);
      });
    },
    /** The player on the minimap: the arrow alone, so the streets around it stay free. */
    arrow(x: number, y: number, angle: number) {
      shape([x, y, angle], PLAYER, () => {
        corners([
          [0, -9.5],
          [6, 7.5],
          [0, 3.8],
          [-6, 7.5],
        ]);
      });
    },
    /** The letter of north on a dark disc, at the edge of the minimap. */
    north(x: number, y: number, text: string) {
      shape([x, y, 0], OUTLINE, () => disc(9), []);
      letter(text, TEXT, 12, 0.5);
    },
  };
}
