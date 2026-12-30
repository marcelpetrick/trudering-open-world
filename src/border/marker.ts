// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-102: the red line 5 m before the edge of the map, and the posts on it. Both are drawn only near
 * a player: one ribbon that follows the ground, and one instanced mesh, so two draw calls. Nothing
 * of it is solid. In a house there is no line, and on a street no post. All players share the two
 * meshes (REQ-104).
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Border, LinePoint } from "./shape";

/** The line shows up to this far from a player (m), and moves on after so much way (m). */
export const SHOWS = 180;
const REFRESH = 10;
/** Half of its width, and how far it lies above the ground (m). */
const HALF = 0.6;
const LIFT = 0.04;
/** One post for so many points of the line. */
const POST_EVERY = 6;
/** Points and posts that fit into the meshes: two arcs that meet near a player, for two players. */
export const MOST_POINTS = 2000;
export const MOST_POSTS = Math.ceil(MOST_POINTS / POST_EVERY);
/** A post: its size (m) and its bands from the ground up. */
const POST = { width: 0.32, thick: 0.08, band: 0.28, bands: 5 } as const;
const RED = new Color(0xd8161b);
const WHITE = new Color(0xf6f3ec);

export interface MarkerWorld {
  readonly border: Pick<Border, "line">;
  readonly groundAt: (x: number, z: number) => number;
  readonly inHouse: (x: number, z: number) => boolean;
  readonly onStreet: (x: number, z: number) => boolean;
}

function postGeometry(): BufferGeometry {
  const bands = Array.from({ length: POST.bands }, (_, i) => {
    const band = new BoxGeometry(POST.width, POST.band, POST.thick);
    band.translate(0, (i + 0.5) * POST.band, 0);
    const { count } = band.getAttribute("position");
    const colours = new Float32Array(3 * count);
    for (let k = 0; k < count; k++) (i % 2 === 0 ? RED : WHITE).toArray(colours, 3 * k);
    return band.setAttribute("color", new BufferAttribute(colours, 3));
  });
  const merged = mergeGeometries(bands);
  for (const band of bands) band.dispose();
  return merged;
}

/** A point of the line with what is known of its ground, once a player has been near. */
interface Known {
  readonly point: LinePoint;
  /** The next point of the same piece follows this one. */
  readonly joined: boolean;
  /** The place for a post. */
  readonly post: boolean;
  ground?: { readonly open: boolean; readonly inner: number; readonly outer: number };
}

export function createMarker({ border, groundAt, inHouse, onStreet }: MarkerWorld) {
  const known = border.line.flatMap((piece) =>
    piece.map((point, i): Known => ({
      point,
      joined: i + 1 < piece.length,
      post: i % POST_EVERY === 0,
    })),
  );
  const positions = new BufferAttribute(new Float32Array(MOST_POINTS * 6), 3);
  const normals = new Float32Array(MOST_POINTS * 6);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  const index = new BufferAttribute(new Uint16Array(MOST_POINTS * 6), 1);
  positions.setUsage(DynamicDrawUsage);
  index.setUsage(DynamicDrawUsage);
  const ribbon = new BufferGeometry();
  ribbon.setAttribute("position", positions);
  ribbon.setAttribute("normal", new BufferAttribute(normals, 3));
  ribbon.setIndex(index);
  ribbon.setDrawRange(0, 0);
  // A little light of its own, so that it is seen in time at night too.
  const glow = { emissive: RED, emissiveIntensity: 0.25 };
  const line = new Mesh(
    ribbon,
    new MeshLambertMaterial({
      ...{ color: RED, ...glow },
      ...{ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
    }),
  );
  line.name = "edge line";
  line.receiveShadow = true;
  const posts = new InstancedMesh(
    postGeometry(),
    new MeshLambertMaterial({ vertexColors: true, emissive: WHITE, emissiveIntensity: 0.03 }),
    MOST_POSTS,
  );
  posts.name = "edge posts";
  posts.count = 0;
  posts.instanceMatrix.setUsage(DynamicDrawUsage);
  // Both move with the players, so their bounds would be old.
  line.frustumCulled = posts.frustumCulled = false;
  const group = new Group();
  group.name = "edge of the map";
  group.visible = false;
  group.add(line, posts);

  const matrix = new Matrix4();
  /** Where each player was when the line moved on for them. */
  const around = new Map<object, { readonly x: number; readonly z: number }>();

  function groundOf(one: Known) {
    const { x, z, outX, outZ } = one.point;
    return (one.ground ??= {
      open: !inHouse(x, z),
      inner: groundAt(x - HALF * outX, z - HALF * outZ),
      outer: groundAt(x + HALF * outX, z + HALF * outZ),
    });
  }

  function fill() {
    const places = [...around.values()];
    let [points, corners, count] = [0, 0, 0];
    /** The point before is in the ribbon and leads to this one. */
    let linked = false;
    for (const one of known) {
      const { point, joined, post } = one;
      const near =
        points < MOST_POINTS &&
        places.some(({ x, z }) => Math.hypot(point.x - x, point.z - z) <= SHOWS);
      const ground = near ? groundOf(one) : undefined;
      if (!ground?.open) {
        linked = false;
        continue;
      }
      const { x: px, z: pz, outX, outZ } = point;
      const first = 2 * points;
      positions.setXYZ(first, px - HALF * outX, ground.inner + LIFT, pz - HALF * outZ);
      positions.setXYZ(first + 1, px + HALF * outX, ground.outer + LIFT, pz + HALF * outZ);
      if (linked) {
        // The line runs against the clock seen from above, so these face up.
        for (const corner of [first - 2, first - 1, first, first, first - 1, first + 1])
          index.setX(corners++, corner);
      }
      points++;
      linked = joined;
      if (!post || onStreet(px, pz)) continue;
      matrix.makeRotationY(Math.atan2(outX, outZ));
      matrix.setPosition(px, Math.min(ground.inner, ground.outer), pz);
      posts.setMatrixAt(count++, matrix);
    }
    ribbon.setDrawRange(0, corners);
    posts.count = count;
    positions.needsUpdate = index.needsUpdate = posts.instanceMatrix.needsUpdate = true;
    group.visible = corners > 0;
  }

  return {
    group,
    /** The posts that show now. */
    get posts() {
      return group.visible ? posts.count : 0;
    },
    /** Shows the line around this player too, who is here now. */
    show(x: number, z: number, player: object) {
      const last = around.get(player);
      if (last && Math.hypot(x - last.x, z - last.z) < REFRESH) return;
      around.set(player, { x, z });
      fill();
    },
  };
}
