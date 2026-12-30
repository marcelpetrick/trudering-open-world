// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Shadows of the sun in maps (tech.md B18 item 5):
 * - what stands still (buildings, low-detail tree stand-ins) is drawn into cached maps, which are
 *   drawn again only when the focus has moved on. High has a sharp one near the player and a coarse
 *   one for the rest; low has one;
 * - what moves (the car and the walker) has a map of its own, drawn for every picture. On high the
 *   traffic and the people are in it too, and fences and hedges in the sharp one (look/sunCasters.ts).
 * three.js has one map for each light, so the maps after the first belong to lights without
 * brightness. The shader of the sun reads all of them and works out the light only once.
 *
 * REQ-104: each view has maps of its own, round its own player. The lights are the same for all views,
 * as more lights would need shaders of their own: `use` gives them the maps and the places of a view.
 */
import {
  BufferGeometry,
  DirectionalLight,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  ShaderChunk,
  Vector3,
  type Object3D,
  type Vector3Like,
} from "three";
import { EXTRAS, type Extras } from "./look/extras";
import { light } from "./look/light";
import { cellKey, worldPositions } from "./worldPositions";

/** Layer of the car and the walker: seen by the camera, drawn only into the mover map. */
export const MOVER_LAYER = 1;
/** Layer of shadow-only stand-ins (low-detail trees): drawn only into the static maps. */
export const STATIC_SHADOW_LAYER = 2;
/** Layer of shadow-only stand-ins of what moves: drawn only into the mover map of high. */
export const MOVER_SHADOW_LAYER = 3;
/** Layer of what is too fine for the far map: drawn only into the near map of high. */
export const NEAR_SHADOW_LAYER = 4;

/** The strength of the sun by day, until the quality sets its own. */
const STRENGTH = 2.1;

/**
 * Which cached maps are drawn again: `near` is the one round the player, which has the finest pixels.
 * `thin` is for fences and hedges, which only the near map of high has. Low does nothing for both.
 * Without a word: all.
 */
export type Renewal = "near" | "thin";

/** What a map covers. */
interface Cover {
  /** Half the edge of its square (m). */
  readonly half: number;
  /** Pixels along an edge. */
  readonly pixels: number;
  /** It is drawn again when the focus has moved more than this (m). */
  readonly refresh: number;
  /** A place is looked up so far (m) outside its surface, more for larger pixels. */
  readonly lift: number;
}
const ONLY: Cover = { half: 100, pixels: 1024, refresh: 12, lift: 0.3 };
const NEAR: Cover = { half: 40, pixels: 2048, refresh: 10, lift: 0.06 };
/** Trees cast shadows only within 160 m of the camera (src/trees/lod.ts). */
const FAR = { half: 160, refresh: 24, lift: 0.3 } as const;
const MOVERS = { half: 40, refresh: 10, lift: 0.1 } as const;

/** How far (m) the maps see from the light by day. */
const DEPTH = 350;
/** From the middle of the widest map to its corner (m), with room for lower ground there. */
const CORNER = FAR.half * Math.SQRT2 + 20;
/** REQ-075: so far for this light. A low one looks along the ground, so its maps are deeper. */
const depthFor = ({ x, y, z }: Vector3) =>
  Math.max(DEPTH, Math.hypot(x, y, z) + (CORNER * Math.hypot(x, z)) / Math.hypot(x, y, z));

const LOOP = `directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )`;
const LIT =
  "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";

/**
 * With more than one map the first light is the sun with all of them, and the other lights are left
 * out: they are dark. A scene with one map, as a room, stays as three.js has it.
 */
export function patchLightLoop(chunk: string): string {
  const [before, after = "", ...more] = chunk.split(LOOP);
  const end = after.indexOf(LIT);
  if (before === undefined || end < 0 || more.length > 0) {
    throw new Error("lights_fragment_begin has changed: update the shadow patch");
  }
  return `${before}#if ( NUM_DIR_LIGHT_SHADOWS < 2 ) || ( UNROLLED_LOOP_INDEX == 0 )
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )
		directLight.color *= ( receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) ? sunlit() : 1.0;
		#elif defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )${after.slice(0, end)}${LIT}
		#endif${after.slice(end + LIT.length)}`;
}

/** Looks at the far map at half a pixel of it to all sides: together they round off its steps. */
const FAR_PLACES = {
  1: ["0.0, 0.0"],
  4: ["-0.5, -0.5", "0.5, -0.5", "-0.5, 0.5", "0.5, 0.5"],
} as const;

/**
 * How much of the sun reaches a place. The near map fades into the far one, and that one into the
 * light. What moves is in the last map. Far away one look at the map can be enough: the card takes
 * the mean of four pixels for it. More looks have fixed places, so nothing swims with the camera.
 */
export const sunLit = (farReads: Extras["farReads"]) => `
#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )
	// 0 at the rim of a map and outside, 1 from a twentieth of its edge on.
	float sunInside( vec4 coord ) {
		vec2 rim = min( coord.xy, 1.0 - coord.xy );
		return clamp( 20.0 * min( rim.x, rim.y ), 0.0, 1.0 );
	}
	#define SUN_MAP( n ) getShadow( directionalShadowMap[ n ], directionalLightShadows[ n ].shadowMapSize, 1.0, directionalLightShadows[ n ].shadowBias, directionalLightShadows[ n ].shadowRadius, vDirectionalShadowCoord[ n ] )
	float sunlit() {
		float lit = 1.0;
		#if NUM_DIR_LIGHT_SHADOWS > 2
		float near = sunInside( vDirectionalShadowCoord[ 0 ] );
		if ( near < 1.0 ) {
			vec4 far = vDirectionalShadowCoord[ 1 ];
			float inFar = sunInside( far );
			if ( inFar > 0.0 ) {
				vec3 at = vec3( far.xy, far.z + directionalLightShadows[ 1 ].shadowBias );
				vec2 pixel = 1.0 / directionalLightShadows[ 1 ].shadowMapSize;
				float open = 0.0;
${FAR_PLACES[farReads]
  .map(
    (place) =>
      `				open += texture( directionalShadowMap[ 1 ], at + vec3( vec2( ${place} ) * pixel, 0.0 ) );`,
  )
  .join("\n")}
				lit = mix( 1.0, open * ${(1 / farReads).toFixed(2)}, inFar );
			}
		}
		if ( near > 0.0 ) lit = mix( lit, SUN_MAP( 0 ), near );
		float inMovers = sunInside( vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS - 1 ] );
		if ( lit > 0.0 && inMovers > 0.0 ) lit *= mix( 1.0, SUN_MAP( NUM_DIR_LIGHT_SHADOWS - 1 ), inMovers );
		#else
		lit = SUN_MAP( 0 );
		if ( lit > 0.0 ) lit *= SUN_MAP( NUM_DIR_LIGHT_SHADOWS - 1 );
		#endif
		return lit;
	}
#endif
`;
export const SUN_LIT = sunLit(EXTRAS.farReads);

/** From 0.188.0 on three.js mirrors the light of the hemisphere in every surface, also in shadow. */
const MIRRORED = [
  [
    "vec3 radiance = getIndirectLightRadiance( reflect( - geometryViewDir, radianceNormal ), radianceNormal, material.roughness );",
    "vec3 radiance = vec3( 0.0 );",
  ],
  [
    "clearcoatRadiance += getIndirectLightRadiance( reflect( - geometryViewDir, geometryClearcoatNormal ), geometryClearcoatNormal, material.clearcoatRoughness );",
    "",
  ],
] as const;

/**
 * The light of the hemisphere without its mirror image, as in 0.187.0: with it dark windows turn grey
 * and shadows pale. High has the light of the sky and the cars their own reflections for that.
 */
export function patchSkyMirror(chunk: string): string {
  return MIRRORED.reduce((source, [mirrored, plain]) => {
    const [before, after, ...more] = source.split(mirrored);
    if (after === undefined || more.length > 0) {
      throw new Error("lights_fragment_begin has changed: update the patch of the sky light");
    }
    return `${before}${plain}${after}`;
  }, chunk);
}

/** Patches three.js' shader source once; call it before the first material compiles. */
export function installShadowPatch(): void {
  if (ShaderChunk.shadowmap_pars_fragment.includes(SUN_LIT)) return;
  ShaderChunk.lights_fragment_begin = patchSkyMirror(
    patchLightLoop(ShaderChunk.lights_fragment_begin),
  );
  ShaderChunk.shadowmap_pars_fragment += SUN_LIT;
}

function setHalf({ shadow: { camera } }: DirectionalLight, half: number): void {
  if (camera.right === half) return;
  Object.assign(camera, { left: -half, right: half, top: half, bottom: -half });
  camera.updateProjectionMatrix();
}

function setCover(lamp: DirectionalLight, { half, pixels, lift }: Cover): void {
  setHalf(lamp, half);
  lamp.shadow.mapSize.set(pixels, pixels);
  lamp.shadow.normalBias = lift;
}

function sunLight(...layers: number[]): DirectionalLight {
  const lamp = new DirectionalLight();
  lamp.castShadow = true;
  Object.assign(lamp.shadow.camera, { near: 1, far: DEPTH });
  lamp.shadow.camera.layers.disableAll();
  for (const layer of layers) lamp.shadow.camera.layers.enable(layer);
  lamp.shadow.bias = -0.00015;
  setCover(lamp, ONLY);
  return lamp;
}

/**
 * The place nearest to `focus` from which a map has its pixels where they were: a whole number of
 * them away, seen from the light. Else the edge of each shadow jumps a little with each redraw.
 */
export function onPixels(focus: Vector3, toLight: Vector3Like, pixel: number): Vector3 {
  const ahead = new Vector3().copy(toLight).normalize();
  const right = new Vector3(0, 1, 0).cross(ahead).normalize();
  const place = focus.clone();
  for (const axis of [right, ahead.cross(right)]) {
    const at = focus.dot(axis);
    place.addScaledVector(axis, Math.round(at / pixel) * pixel - at);
  }
  return place;
}

/** The sun with its maps; add `objects` to the scene in this order. */
export function createSun() {
  const sun = sunLight(0, STATIC_SHADOW_LAYER);
  const far = sunLight(0, STATIC_SHADOW_LAYER);
  const movers = sunLight(MOVER_LAYER);
  const lamps = [sun, far, movers];
  /** An old map shows something that has fallen since. */
  const none = { old: false, x: Infinity, z: Infinity };
  /** For each light its map, and its places while the light has those of another view. */
  const mapsOf = (shadows: readonly DirectionalLight["shadow"][]) =>
    shadows.map((shadow) => ({
      shadow,
      ...{ target: new Vector3(Infinity, 0, Infinity), position: new Vector3() },
    }));
  const first = {
    maps: mapsOf(lamps.map(({ shadow }) => shadow)),
    /** The cached maps that are in use. `x` and `z`: where the focus was when a map was drawn. */
    cached: [{ lamp: sun, cover: ONLY, ...none }],
    /** The light that its maps show. */
    version: -1,
  };
  const views = [first];
  let now = first;
  let widest = ONLY.half;
  /** On high the maps keep their pixels in place; low stays as it is. */
  let steady = false;
  for (const { shadow } of [sun, far]) shadow.autoUpdate = false;
  for (const { target } of lamps) target.position.set(Infinity, 0, Infinity);
  far.visible = false;

  let strength = STRENGTH;
  const toLight = new Vector3();
  function shine() {
    now.version = light.version;
    const depth = depthFor(toLight.copy(light.now.toSun));
    for (const { color, shadow } of lamps) {
      color.setHex(light.now.sunColour);
      if (shadow.camera.far === depth) continue;
      shadow.camera.far = depth;
      shadow.camera.updateProjectionMatrix();
    }
    sun.intensity = strength * light.now.sun;
    far.intensity = movers.intensity = 0;
  }
  shine();
  /** The lights go to the maps and the places of a view. */
  function turnTo(next: typeof first) {
    now.maps.forEach(({ target, position }, i) => {
      target.copy((lamps[i] as DirectionalLight).target.position);
      position.copy((lamps[i] as DirectionalLight).position);
    });
    now = next;
    now.maps.forEach(({ shadow, target, position }, i) => {
      const lamp = lamps[i] as DirectionalLight;
      lamp.target.position.copy(target);
      lamp.position.copy(position);
      lamp.shadow = shadow;
    });
  }
  function centre(lamp: DirectionalLight, place: Vector3) {
    lamp.target.position.copy(place);
    lamp.position.copy(place).add(light.now.toSun);
  }
  const focus = new Vector3();

  return {
    sun,
    far,
    movers,
    objects: lamps.flatMap((lamp) => [lamp, lamp.target]),
    /** For high: a sharp map near the player and a coarse one for the rest, in place of one. */
    split: ({ farPixels, moverPixels }: Extras = EXTRAS) => {
      now.cached = [
        { lamp: sun, cover: NEAR, ...none },
        { lamp: far, cover: { ...FAR, pixels: farPixels }, ...none },
      ];
      for (const { lamp, cover } of now.cached) setCover(lamp, cover);
      setCover(movers, { ...MOVERS, pixels: moverPixels });
      sun.shadow.camera.layers.enable(NEAR_SHADOW_LAYER);
      movers.shadow.camera.layers.enable(MOVER_SHADOW_LAYER);
      widest = MOVERS.half;
      far.visible = steady = true;
    },
    /**
     * Something fell or broke: `follow` has the cached maps drawn again, one in each picture. However
     * often it is called between two pictures, each map is drawn once.
     */
    renew: (what?: Renewal) => {
      // Low has one map, with nothing thin in it. It waits until a tree lies: phones have no time for more.
      if (what && !steady) return;
      for (const { cached } of views)
        for (const map of what ? cached.slice(0, 1) : cached) map.old = true;
    },
    /** Draws all cached maps again with the next picture: the card has lost them. */
    refresh: () => {
      // The first lights have the cached maps.
      for (const { cached, maps } of views)
        for (const { shadow } of maps.slice(0, cached.length)) shadow.needsUpdate = true;
    },
    /** The next picture of this view draws a cached map again. */
    pending: () => now.cached.some(({ lamp }) => lamp.shadow.needsUpdate),
    /**
     * REQ-104: from here on the lights are those of this view, up to the next `use`: call it before
     * `follow` and before the picture. A new view gets maps like those of the first one.
     */
    use: (view: number) => {
      let next = views[view];
      if (!next) {
        next = {
          maps: mapsOf(first.maps.map(({ shadow }) => shadow.clone())),
          cached: first.cached.map(({ lamp, cover }) => ({ lamp, cover, ...none })),
          version: first.version,
        };
        views[view] = next;
      }
      if (next !== now) turnTo(next);
    },
    /** So many views are left. The maps of the others leave the card. */
    keep: (count: number) => {
      turnTo(first);
      for (const { maps } of views.splice(count)) for (const { shadow } of maps) shadow.dispose();
    },
    /** The strength of the sun by day at the quality that is drawn. */
    setStrength: (day: number) => {
      strength = day;
      shine();
    },
    /**
     * Moves the maps along with the focus on the ground, and turns them when the light has changed;
     * true if a cached one is drawn again. Only a jump and a change of the light draw two of them in
     * one picture. At the start the far one waits, and the distance is in the light until then.
     * What moves may be so far (m) `above` the focus: the shadow of the airplane falls beside it.
     */
    follow: (x: number, y: number, z: number, above = 0): boolean => {
      const { cached } = now;
      const changed = light.version !== now.version;
      if (changed) shine();
      // The lower the light stands, the farther beside it: the moon stands lower than the sun.
      const { toSun } = light.now;
      const aside = Math.max(
        0.6,
        Math.hypot(toSun.x, toSun.z) / Math.hypot(toSun.x, toSun.y, toSun.z),
      );
      setHalf(movers, Math.max(widest, 20 * Math.ceil((aside * above + 10) / 20)));
      focus.set(x, y, z);
      const start = sun.target.position.x === Infinity;
      let drawn = false;
      for (const map of cached) {
        const { lamp, cover } = map;
        const way = Math.hypot(x - map.x, z - map.z);
        const atOnce = changed || (!start && way > 2 * cover.refresh);
        const due = map.old || way > cover.refresh;
        if (!atOnce && (drawn || !due)) continue;
        const pixel = (2 * cover.half) / cover.pixels;
        const place = steady ? onPixels(focus, toSun, pixel) : focus;
        centre(lamp, place);
        if (lamp === sun) centre(movers, place);
        Object.assign(map, { x, z, old: false });
        lamp.shadow.needsUpdate = drawn = true;
      }
      return drawn;
    },
  };
}

/** Edge of a building shadow cell in metres, as the tree batches. */
const SHADOW_CELL = 200;

/**
 * Copies the triangles of static meshes (non-indexed) into one shadow-only mesh per 200 m
 * cell, in world space. A redraw of the static map then draws only the cells near the focus,
 * while the camera still draws each source mesh in one call.
 */
export function shadowCells(meshes: readonly Mesh[]): Mesh[] {
  const cells = new Map<number, number[]>();
  for (const mesh of meshes) {
    const places = worldPositions(mesh);
    const at = (index: number) => places[index] as number;
    for (let first = 0; first < places.length; first += 9) {
      const x = Math.floor((at(first) + at(first + 3) + at(first + 6)) / 3 / SHADOW_CELL);
      const z = Math.floor((at(first + 2) + at(first + 5) + at(first + 8)) / 3 / SHADOW_CELL);
      const key = cellKey(x, z);
      let cell = cells.get(key);
      if (!cell) cells.set(key, (cell = []));
      for (let index = first; index < first + 9; index++) cell.push(at(index));
    }
  }
  const material = new MeshBasicMaterial();
  return [...cells.values()].map((values) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(values, 3));
    geometry.computeBoundingSphere();
    const cell = new Mesh(geometry, material);
    cell.layers.set(STATIC_SHADOW_LAYER);
    cell.castShadow = true;
    return cell;
  });
}

/** Puts every part of a moving model on the mover layer. */
export function markMovers(root: Object3D): void {
  root.traverse((part) => part.layers.set(MOVER_LAYER));
}
