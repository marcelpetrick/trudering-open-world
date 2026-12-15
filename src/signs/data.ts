// SPDX-License-Identifier: GPL-3.0-or-later
import type { StreetSignRecord } from "./instances";
import type { StreetLine } from "./streetLookup";

/** The contents of signs.json: the sign posts and the named road lines, in the local frame. */
export interface SignsData {
  signs: StreetSignRecord[];
  streets: StreetLine[];
}

const MAX_PLATES = 2;

function fail(what: string): never {
  throw new Error(`signs.json is malformed: ${what}.`);
}

function object(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(what);
  return value as Record<string, unknown>;
}

function list(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) fail(what);
  return value;
}

function number(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(what);
  return value;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "") fail(what);
  return value;
}

/** Checks the parsed JSON of signs.json and returns it typed. */
export function parseSigns(document: unknown): SignsData {
  const root = object(document, "the document is not an object");
  const signs = list(root["signs"], "signs is not a list").map((item) => {
    const sign = object(item, "a sign is not an object");
    const plates = list(sign["plates"], "a sign has no plates list").map((entry) => {
      const plate = object(entry, "a plate is not an object");
      return {
        name: text(plate["name"], "a plate has no name"),
        heading: number(plate["heading"], "a plate heading is not a number"),
      };
    });
    if (plates.length < 1 || plates.length > MAX_PLATES) fail("a sign needs one or two plates");
    return {
      x: number(sign["x"], "a post position is not a number"),
      z: number(sign["z"], "a post position is not a number"),
      plates,
    };
  });
  const streets = list(root["streets"], "streets is not a list").map((item) => {
    const street = object(item, "a street is not an object");
    const points = list(street["points"], "a street has no points list").map((entry) => {
      const point = list(entry, "a street point is not a pair");
      if (point.length !== 2) fail("a street point is not a pair");
      return [
        number(point[0], "a street point is not a number"),
        number(point[1], "a street point is not a number"),
      ] as const;
    });
    if (points.length === 0) fail("a street has no points");
    return { name: text(street["name"], "a street has no name"), points };
  });
  return { signs, streets };
}

/** The URL of signs.json next to the manifest, or null when the manifest names no such file. */
export function signsUrl(files: Readonly<Record<string, unknown>>, manifestUrl: URL): URL | null {
  const name = files["signs"];
  return typeof name === "string" && name !== "" ? new URL(name, manifestUrl) : null;
}

/** Runs load; when it fails, warns and returns no signs, so the game starts without them. */
export async function signsOrNone(
  load: () => Promise<SignsData>,
  warn: (text: string) => void,
): Promise<SignsData> {
  try {
    return await load();
  } catch (error) {
    warn(`Street signs are off: ${error instanceof Error ? error.message : String(error)}`);
    return { signs: [], streets: [] };
  }
}
