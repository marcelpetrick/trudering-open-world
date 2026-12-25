// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-081: reads the map of the soft ground from two pictures, a strip at a time, into one bit for
 * each square metre. The map of the land classes knows grass, forest and paved land, but most
 * gardens, yards and fields have no class; there the aerial photo decides.
 */

/** Rows of the map (m) that are read at once, so that no frame has to wait long. */
export const STRIP_ROWS = 16;
/** The land classes of the pipeline (landclass.py); 3 is paved land and 4 is water. */
const NO_CLASS = 0;
const GRASS = 1;
const FOREST = 2;
/** Redder than this it is a running track or a court. */
const RED = 28;

/** Up to this green a leaf or a lawn lies in deep shade; there its colour differs only a little. */
const DARK = 80;

const isRed = (r: number, g: number) => r - g > RED;

/** True for the colours of plants, dry grass and soil in the aerial photo (sRGB, 0 to 255). */
export function isPlantOrSoil(r: number, g: number, b: number): boolean {
  const shadedGreen = g < DARK && g - Math.max(r, b) > 4;
  return shadedGreen || (!isRed(r, g) && g - b > 4 + 0.08 * g);
}

/** A picture, scaled to one pixel for each square metre of the world, row 0 in the north. */
interface Picture {
  /** The pixels of some rows, four bytes each. */
  rows(top: number, count: number): ArrayLike<number>;
  close(): void;
}

export interface SoftGroundTools {
  readonly open: (url: string, width: number, height: number) => Promise<Picture>;
  /** Lets the game go on between two strips. */
  readonly pause: () => Promise<void>;
}

/** Decodes the pictures and copies the strips on a small canvas, in a worker or on the page. */
export const browserTools: SoftGroundTools = {
  async open(url, width, height) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status}).`);
    const bitmap = await createImageBitmap(await response.blob(), {
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    });
    const canvas =
      typeof OffscreenCanvas === "undefined"
        ? Object.assign(document.createElement("canvas"), { width, height: STRIP_ROWS })
        : new OffscreenCanvas(width, STRIP_ROWS);
    const context = canvas.getContext("2d", { willReadFrequently: true }) as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context) throw new Error("The browser has no 2D canvas.");
    const scale = bitmap.height / height;
    return {
      rows(top, count) {
        context.drawImage(
          ...([bitmap, 0, top * scale, bitmap.width, count * scale] as const),
          ...([0, 0, width, count] as const),
        );
        return context.getImageData(0, 0, width, count).data;
      },
      close: () => bitmap.close(),
    };
  },
  pause: () => new Promise((resolve) => setTimeout(resolve)),
};

/** Which pictures to read, and the size of the world (m). */
export interface SoftBitsRequest {
  readonly classesUrl: string;
  readonly photoUrl: string;
  readonly width: number;
  readonly height: number;
}

/** Reads the land classes and the photo, one after the other: decoded, each takes about 60 MB. */
export async function readSoftBits(
  { classesUrl, photoUrl, width, height }: SoftBitsRequest,
  { open, pause }: SoftGroundTools,
): Promise<Uint8Array> {
  async function read(url: string, use: (cell: number, r: number, g: number, b: number) => void) {
    const picture = await open(url, width, height);
    for (let top = 0; top < height; top += STRIP_ROWS) {
      const count = Math.min(STRIP_ROWS, height - top);
      const pixels = picture.rows(top, count);
      for (let i = 0; i < width * count; i++) {
        const [r, g, b] = [4 * i, 4 * i + 1, 4 * i + 2];
        use(top * width + i, pixels[r] as number, pixels[g] as number, pixels[b] as number);
      }
      await pause();
    }
    picture.close();
  }

  const classes = new Uint8Array(width * height);
  await read(classesUrl, (cell, value) => {
    classes[cell] = value;
  });
  const bits = new Uint8Array(Math.ceil(classes.length / 8));
  await read(photoUrl, (cell, r, g, b) => {
    const kind = classes[cell];
    const soft =
      kind === FOREST ||
      (kind === GRASS && !isRed(r, g)) ||
      (kind === NO_CLASS && isPlantOrSoil(r, g, b));
    if (soft) bits[cell >> 3] = (bits[cell >> 3] as number) | (1 << (cell & 7));
  });

  return bits;
}
