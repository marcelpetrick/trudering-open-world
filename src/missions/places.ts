// SPDX-License-Identifier: GPL-3.0-or-later
// The real shops, car repair shops and schools of shops.json (REQ-050, pipeline/shops.py), in the
// local frame: x east, z south, metres. Broken or missing data means no missions, never a stopped
// game.

export const PLACE_KINDS = ["bakery", "supermarket", "pharmacy", "car_repair", "school"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export interface Spot {
  readonly x: number;
  readonly z: number;
}

export interface Place extends Spot {
  /** The OpenStreetMap element, such as "node/123". */
  readonly id: string;
  readonly kind: PlaceKind;
  /** The name on the map, as plain text. */
  readonly name: string;
  /**
   * A spot on the wall of the building. The heading is in radians from +x toward +z, as in
   * streetlife.json, and points away from the wall.
   */
  readonly sign: Spot & { readonly heading: number };
  /**
   * A free spot at the street in front of the sign. It is a checkpoint of the errands, or the point
   * where a workshop paints the car. That point can lie on a lane, so no walker is sent there.
   */
  readonly visit: Spot;
}

const FORMAT = 1;

function fail(what: string): never {
  throw new Error(`shops.json is malformed: ${what}.`);
}

function object(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(what);
  return value as Record<string, unknown>;
}

function number(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(what);
  return value;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "") fail(what);
  return value;
}

function spot(value: Record<string, unknown>): Spot {
  const what = "a position is not a number";
  return { x: number(value.x, what), z: number(value.z, what) };
}

function parsePlace(item: unknown): Place {
  const place = object(item, "a place is not an object");
  const id = text(place.id, "a place has no id");
  const name = text(place.name, "a place has no name");
  const kind = PLACE_KINDS.find((known) => known === place.kind);
  if (!kind) fail("a place has an unknown kind");
  const sign = object(place.sign, "a sign is not an object");
  return {
    id,
    kind,
    name,
    ...spot(place),
    sign: { ...spot(sign), heading: number(sign.heading, "a sign heading is not a number") },
    visit: spot(object(place.visit, "a visit point is not an object")),
  };
}

/** Checks the parsed JSON of shops.json and returns its places. */
export function parseShops(document: unknown): Place[] {
  const root = object(document, "the document is not an object");
  if (root.format !== FORMAT) fail("unknown format");
  if (!Array.isArray(root.places)) fail("places is not a list");
  return root.places.map(parsePlace);
}

/** The URL of shops.json next to the manifest, or null when the manifest names no such file. */
export function shopsUrl(files: Readonly<Record<string, unknown>>, manifestUrl: URL): URL | null {
  const name = files.shops;
  return typeof name === "string" && name !== "" ? new URL(name, manifestUrl) : null;
}

/** Runs load and checks its JSON; when that fails, warns and returns no places. */
export async function shopsOrNone(
  load: () => Promise<unknown>,
  warn: (text: string) => void,
): Promise<Place[]> {
  try {
    return parseShops(await load());
  } catch (error) {
    warn(`Missions are off: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}
