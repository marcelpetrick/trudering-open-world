// SPDX-License-Identifier: GPL-3.0-or-later
// Sun shadows: cached maps for buildings and trees, and one per frame for the car and the walker.
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Layers,
  Matrix4,
  Mesh,
  Object3D,
  ShaderChunk,
  Vector3,
  type DirectionalLight,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DAY, light } from "../../src/look/light";
import { NIGHT, TRUDERING } from "../../src/night/directions";
import { moonOf } from "../../src/night/moon";
import { moonlight } from "../../src/night/moonlight";
import { SHADOW_DISTANCE } from "../../src/trees/lod";
import { EXTRAS } from "../../src/look/extras";
import {
  MOVER_LAYER,
  MOVER_SHADOW_LAYER,
  NEAR_SHADOW_LAYER,
  STATIC_SHADOW_LAYER,
  SUN_LIT,
  sunLit,
  onPixels,
  createSun,
  installShadowPatch,
  markMovers,
  patchLightLoop,
  patchSkyMirror,
  shadowCells,
} from "../../src/shadows";

const original = ShaderChunk.lights_fragment_begin;
const originalPars = ShaderChunk.shadowmap_pars_fragment;

/** Three.js unrolls the light loop the same way before it compiles a shader. */
function unroll(chunk: string, lights: number) {
  return chunk.replace(
    /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*NUM_DIR_LIGHTS\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/,
    (_match, _start: string, body: string) =>
      Array.from({ length: lights }, (_, i) =>
        body.replace(/\[\s*i\s*\]/g, `[ ${i} ]`).replace(/UNROLLED_LOOP_INDEX/g, String(i)),
      ).join(""),
  );
}

/** A condition of #if without a bracket that changes its order. */
function holds(condition: string, numbers: Readonly<Record<string, number>>): boolean {
  const plain = condition
    .replace(/defined\( (\w+) \)/g, (_, name: string) =>
      ["USE_SHADOWMAP", "RE_Direct"].includes(name) ? "1 > 0" : "0 > 1",
    )
    .replace(/[()]/g, "");
  return plain.split("||").some((either) =>
    either.split("&&").every((both) => {
      const [left = "", sign, right = ""] = both.trim().split(/\s+/);
      const [a, b] = [left, right].map((side) => numbers[side] ?? Number(side)) as [number, number];
      return sign === "<" ? a < b : sign === ">" ? a > b : a === b;
    }),
  );
}

/** The lines that the compiler keeps with so many shadow maps: enough of #if for this chunk. */
function kept(source: string, shadows: number): string {
  const numbers = { NUM_DIR_LIGHT_SHADOWS: shadows, NUM_DIR_LIGHTS: 3 };
  const open: { on: boolean; done: boolean }[] = [];
  const lines: string[] = [];
  for (const line of source.split("\n")) {
    const [, word, condition = ""] = /^\s*#(if|elif|else|endif)\b\s*(.*)/.exec(line) ?? [];
    const top = open.at(-1);
    if (word === "if") {
      const on = holds(condition, numbers);
      open.push({ on, done: on });
    } else if (word === "endif") open.pop();
    else if (top && word) {
      top.on = !top.done && (word === "else" || holds(condition, numbers));
      top.done ||= top.on;
    } else if (open.every(({ on }) => on)) lines.push(line.trim());
  }
  return lines.join("\n");
}
const count = (text: string, part: string) => text.split(part).length - 1;

describe("the shader of the sun", () => {
  /** The directional lights of a world with so many shadow maps. */
  function loop(shadows: number) {
    const from = original.indexOf("#if ( NUM_DIR_LIGHTS > 0 )");
    const patched = patchLightLoop(original);
    const to = patched.indexOf("#if ( NUM_RECT_AREA_LIGHTS > 0 )");
    return kept(unroll(patched.slice(from, to), shadows), shadows);
  }

  it("REQ-079 works out the light of the sun once, however many maps it has", () => {
    for (const maps of [2, 3]) {
      const code = loop(maps);
      expect(count(code, "RE_Direct("), `${maps} maps`).toBe(1);
      expect(count(code, "directionalLights[ 0 ]")).toBe(1);
      expect(count(code, "sunlit()")).toBe(1);
      expect(count(code, "getShadow(")).toBe(0);
    }
  });

  it("reads no map on a side that the sun does not reach", () => {
    expect(loop(3)).toContain("dot( geometryNormal, directLight.direction ) > 0.0 ) ? sunlit()");
  });

  it("leaves a scene with one shadow as three.js has it: the rooms (REQ-065)", () => {
    const code = loop(1);
    expect(code).toContain("directionalLights[ 0 ]");
    expect(count(code, "getShadow(")).toBe(1);
    expect(count(code, "sunlit()")).toBe(0);
  });

  it("reads the map of what moves last, wherever that is", () => {
    const code = (maps: number) =>
      kept(SUN_LIT, maps).replaceAll("NUM_DIR_LIGHT_SHADOWS - 1", String(maps - 1));
    // The macro stands once in its definition.
    expect(code(2)).toContain("lit = SUN_MAP( 0 );");
    expect(code(2)).toContain("lit *= SUN_MAP( 1 );");
    expect(code(2)).not.toContain("sunInside( vDirectionalShadowCoord[ 0 ] )");
    expect(code(3)).toContain("lit = mix( lit, SUN_MAP( 0 ), near );");
    expect(code(3)).toContain("directionalShadowMap[ 1 ]");
    expect(code(3)).toContain("lit *= mix( 1.0, SUN_MAP( 2 ), inMovers );");
    expect(kept(SUN_LIT, 1).trim()).toBe("");
  });

  it("REQ-079 fades the map of what moves at its rim on high, so no shadow of a car is cut", () => {
    expect(kept(SUN_LIT, 3)).toContain(
      "float inMovers = sunInside( vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS - 1 ] );",
    );
    expect(kept(SUN_LIT, 3)).toContain("if ( lit > 0.0 && inMovers > 0.0 )");
    expect(kept(SUN_LIT, 2)).not.toContain("inMovers");
  });

  it("REQ-079 smooths the far map with four fixed reads, or takes one; none beyond its rim", () => {
    const far = (reads: 1 | 4) =>
      count(kept(sunLit(reads), 3), "texture( directionalShadowMap[ 1 ]");
    expect([far(1), far(4)]).toEqual([1, 4]);
    expect(SUN_LIT).toBe(sunLit(EXTRAS.farReads));
    for (const reads of [1, 4] as const) {
      // Fixed places: a pattern that turns with the pixel would swim when the camera moves.
      expect(kept(sunLit(reads), 3)).not.toContain("gl_FragCoord");
      expect(kept(sunLit(reads), 3)).toContain("if ( inFar > 0.0 )");
      // Low has two maps and none of this.
      expect(kept(sunLit(reads), 2)).toBe(kept(sunLit(1), 2));
      expect(kept(sunLit(reads), 2)).not.toContain("directionalShadowMap[ 1 ]");
    }
  });

  it("refuses chunks that three.js has changed, so an update fails loudly", () => {
    expect(() => patchLightLoop("void main() {}")).toThrow(
      "lights_fragment_begin has changed: update the shadow patch",
    );
  });

  it("REQ-079 leaves out the mirror image of the sky light, which makes dark windows grey", () => {
    const patched = patchSkyMirror(original);
    expect(original.match(/getIndirectLightRadiance/g)).toHaveLength(3);
    // The one that stays is for cloth that throws light back; the game has none.
    expect(patched.match(/getIndirectLightRadiance/g)).toHaveLength(1);
    // Everything else stays: the light itself and the reflections of the environment.
    expect(patched).toContain("vec3 radiance = vec3( 0.0 );");
    expect(patched).toContain("getHemisphereLightIrradiance");
    expect(patched.split("\n")).toHaveLength(original.split("\n").length);
  });

  it("refuses a chunk without the mirror image, or with two", () => {
    for (const chunk of ["void main() {}", original + original]) {
      expect(() => patchSkyMirror(chunk)).toThrow("update the patch of the sky light");
    }
  });

  it("installs the patches once", () => {
    installShadowPatch();
    const once = [ShaderChunk.lights_fragment_begin, ShaderChunk.shadowmap_pars_fragment];
    expect(once).toEqual([patchSkyMirror(patchLightLoop(original)), originalPars + SUN_LIT]);
    installShadowPatch();
    expect([ShaderChunk.lights_fragment_begin, ShaderChunk.shadowmap_pars_fragment]).toEqual(once);
  });
});

function onLayer(layer: number) {
  const layers = new Layers();
  layers.set(layer);
  return layers;
}

describe("createSun", () => {
  afterEach(() => {
    light.set(DAY);
  });
  const boxOf = ({ shadow: { camera } }: DirectionalLight) => [
    camera.left,
    camera.right,
    camera.top,
    camera.bottom,
  ];
  const sees = ({ shadow: { camera } }: DirectionalLight) =>
    [0, MOVER_LAYER, STATIC_SHADOW_LAYER].filter((layer) => camera.layers.test(onLayer(layer)));
  const { x: east, y: up, z: south } = DAY.toSun;

  it("on low lights with the sun, one cached map and one of what moves", () => {
    const { sun, far, movers } = createSun();
    expect([sun.intensity, movers.intensity]).toEqual([2.1, 0]);
    expect([sun.visible, far.visible, movers.visible]).toEqual([true, false, true]);
    expect([sun.castShadow, movers.castShadow]).toEqual([true, true]);
    expect([sun.shadow.autoUpdate, movers.shadow.autoUpdate]).toEqual([false, true]);
    for (const lamp of [sun, movers]) {
      expect(lamp.shadow.mapSize.toArray()).toEqual([1024, 1024]);
      expect(boxOf(lamp)).toEqual([-100, 100, 100, -100]);
    }
    expect(sees(sun)).toEqual([0, STATIC_SHADOW_LAYER]);
    expect(sees(movers)).toEqual([MOVER_LAYER]);
  });

  it("REQ-079 on high has a sharp map near the player and a coarse one for the rest", () => {
    const { sun, far, movers, split } = createSun();
    split();
    expect(far.visible).toBe(true);
    expect([far.intensity, far.castShadow, far.shadow.autoUpdate]).toEqual([0, true, false]);
    expect(sees(far)).toEqual([0, STATIC_SHADOW_LAYER]);
    expect(boxOf(sun)).toEqual([-40, 40, 40, -40]);
    expect(boxOf(far)).toEqual([-160, 160, 160, -160]);
    expect(boxOf(movers)).toEqual([-40, 40, 40, -40]);
    const centimetres = ({ shadow }: DirectionalLight) =>
      (200 * shadow.camera.right) / shadow.mapSize.x;
    expect(centimetres(sun)).toBeCloseTo(3.9, 1);
    expect(centimetres(far)).toBeCloseTo(15.6, 1);
    expect(centimetres(movers)).toBeCloseTo(3.9, 1);
    // Trees cast shadows within 160 m (src/trees/lod.ts), so the far map ends there too.
    expect(far.shadow.camera.right).toBe(SHADOW_DISTANCE);
  });

  it("REQ-079 has the finer maps and the added shadows only on high, each with a switch", () => {
    const seen = ({ shadow: { camera } }: DirectionalLight, layer: number) =>
      camera.layers.test(onLayer(layer));
    const added = (sun: ReturnType<typeof createSun>) =>
      [sun.sun, sun.far, sun.movers].map((lamp) =>
        [NEAR_SHADOW_LAYER, MOVER_SHADOW_LAYER].map((layer) => seen(lamp, layer)),
      );
    const none = [false, false];
    const shadows = createSun();
    expect(added(shadows)).toEqual([none, none, none]);
    shadows.split({ ...EXTRAS, farPixels: 1536, moverPixels: 1024 });
    // What is thin comes into the sharp map only; in the far one it would break up into dots.
    expect(added(shadows)).toEqual([[true, false], none, [false, true]]);
    expect(
      [shadows.sun, shadows.far, shadows.movers].map(({ shadow }) => shadow.mapSize.x),
    ).toEqual([2048, 1536, 1024]);
  });

  it("REQ-079 keeps the pixels of a map in place when it moves on, so no edge jumps", () => {
    for (const toLight of [DAY.toSun, { x: 30, y: 100, z: -40 }]) {
      const pixel = 0.15625;
      const lamp = new Object3D();
      const inPixels = (x: number, y: number, z: number) => {
        const place = onPixels(new Vector3(x, y, z), toLight, pixel);
        expect(place.distanceTo(new Vector3(x, y, z))).toBeLessThan(pixel);
        // As a light looks: from the place along its own z axis, with y up.
        lamp.matrix.lookAt(new Vector3().copy(toLight), new Vector3(), new Vector3(0, 1, 0));
        const seen = place.applyMatrix4(lamp.matrix.clone().transpose());
        return [seen.x / pixel, seen.y / pixel];
      };
      for (const at of [inPixels(0, 0, 0), inPixels(812.37, 14.2, -403.9)]) {
        for (const share of at) expect(share).toBeCloseTo(Math.round(share), 6);
      }
    }
  });

  it("REQ-079 on high each cached map stands on its own pixels, on low where the player is", () => {
    const { x, y, z } = DAY.toSun;
    const toSun = new Vector3(x, y, z);
    const focus = new Vector3(812.37, 14.2, -403.9);
    const placed = (high: boolean) => {
      const { sun, far, movers, split, follow } = createSun();
      if (high) split();
      follow(focus.x, focus.y, focus.z);
      follow(focus.x, focus.y, focus.z);
      return [sun, movers, far].map(({ target }) => target.position.toArray());
    };
    // 80 m on 2048 pixels, and 320 m on as many. What moves goes with the near map.
    const [near, far] = [80 / 2048, 320 / 2048].map((pixel) => onPixels(focus, toSun, pixel));
    expect(near?.distanceTo(focus)).toBeGreaterThan(0.001);
    expect(far?.distanceTo(near as Vector3)).toBeGreaterThan(0.001);
    expect(placed(true)).toEqual([near, near, far].map((place) => place?.toArray()));
    expect(placed(false).slice(0, 2)).toEqual([focus.toArray(), focus.toArray()]);
  });

  it("lists the sun first and what moves last, as the shader expects", () => {
    const { sun, far, movers, objects } = createSun();
    expect(objects).toEqual([sun, sun.target, far, far.target, movers, movers.target]);
  });

  it("on low re-centres both maps when the focus moves more than 12 m", () => {
    const { sun, movers, follow } = createSun();
    expect(follow(10, 2, 20)).toBe(true);
    expect(sun.shadow.needsUpdate).toBe(true);
    for (const lamp of [sun, movers]) {
      expect(lamp.target.position.toArray()).toEqual([10, 2, 20]);
      expect(lamp.position.toArray()).toEqual([10 + east, 2 + up, 20 + south]);
    }
    sun.shadow.needsUpdate = false;
    expect(follow(22, 5, 20)).toBe(false);
    expect(follow(10, 5, 8)).toBe(false);
    expect(sun.shadow.needsUpdate).toBe(false);
    expect(sun.target.position.toArray()).toEqual([10, 2, 20]);
    expect(follow(22.01, 3, 20)).toBe(true);
    expect(sun.shadow.needsUpdate).toBe(true);
    for (const lamp of [sun, movers]) {
      expect(lamp.target.position.toArray()).toEqual([22.01, 3, 20]);
      expect(lamp.position.toArray()).toEqual([22.01 + east, 3 + up, 20 + south]);
    }
  });

  it("REQ-079 redraws the near map after 10 m, the far one after 24 m, never both at once", () => {
    const { sun, far, movers, split, follow } = createSun();
    split();
    /** Which maps the next picture draws; then it has drawn them. */
    const drawn = () => {
      const maps = [sun, far].map(({ shadow }) => shadow.needsUpdate);
      for (const { shadow } of [sun, far]) shadow.needsUpdate = false;
      return maps;
    };
    follow(0, 0, 0);
    // The far map waits for the second picture; until then the distance is in the light.
    expect(drawn()).toEqual([true, false]);
    expect(far.shadow.matrix.equals(new Matrix4())).toBe(true);
    expect(follow(0, 0, 0)).toBe(true);
    expect(drawn()).toEqual([false, true]);
    expect(follow(10, 0, 0)).toBe(false);
    expect(drawn()).toEqual([false, false]);
    expect(follow(10.1, 0, 0)).toBe(true);
    expect(drawn()).toEqual([true, false]);
    expect(Math.abs(movers.target.position.x - 10.1)).toBeLessThan(0.06);
    expect(far.target.position.x).toBe(0);
    follow(20.2, 0, 0);
    expect(drawn()).toEqual([true, false]);
    // Both are due: the near one comes first, the far one with the next picture.
    follow(30.3, 0, 0);
    expect(drawn()).toEqual([true, false]);
    expect(follow(30.8, 0, 0)).toBe(true);
    expect(drawn()).toEqual([false, true]);
    expect(Math.abs(far.target.position.x - 30.8)).toBeLessThan(0.16);
    expect(Math.abs(sun.target.position.x - 30.3)).toBeLessThan(0.06);
    // After a jump the old maps show another place.
    follow(500, 0, 0);
    expect(drawn()).toEqual([true, true]);
  });

  it("REQ-079 counts the redraws of a drive of 10 s", () => {
    const redraws = (kmh: number) => {
      const { sun, far, split, follow } = createSun();
      split();
      follow(0, 0, 0);
      follow(0, 0, 0);
      const times = [0, 0];
      for (let picture = 1; picture <= 600; picture++) {
        [sun, far].forEach(({ shadow }) => (shadow.needsUpdate = false));
        follow((picture * kmh) / 3.6 / 60, 0, 0);
        [sun, far].forEach(
          ({ shadow }, map) => (times[map] = (times[map] ?? 0) + +shadow.needsUpdate),
        );
      }
      return times;
    };
    expect(redraws(50)).toEqual([13, 5]);
    expect(redraws(120)).toEqual([31, 13]);
  });

  it("REQ-057 widens the map of what moves for the airplane, in steps of 20 m", () => {
    const { movers, split, follow } = createSun();
    split();
    follow(0, 0, 0, 30);
    expect(movers.shadow.camera.right).toBe(40);
    follow(0, 0, 0, 100);
    expect(boxOf(movers)).toEqual([-80, 80, 80, -80]);
    follow(0, 0, 0);
    expect(movers.shadow.camera.right).toBe(40);
  });

  it("REQ-075 holds the shadow of the airplane at night too, where the light stands lower", () => {
    const { movers, split, follow } = createSun();
    split();
    light.set(moonlight(moonOf(NIGHT, TRUDERING)));
    const { x, y, z } = light.now.toSun;
    for (let above = 10; above <= 200; above++) {
      follow(0, 0, 0, above);
      // How far beside the middle of the map it falls, seen along the light, with half a wing.
      const aside = (above * Math.hypot(x, z)) / Math.hypot(x, y, z) + 6;
      expect(movers.shadow.camera.right).toBeGreaterThan(aside);
    }
    light.set(DAY);
  });

  it("REQ-079 turns all lights and redraws the static maps at once when the light changes", () => {
    const { sun, far, movers, split, follow } = createSun();
    split();
    follow(10, 2, 20);
    follow(10, 2, 20);
    for (const { shadow } of [sun, far]) shadow.needsUpdate = false;
    light.set({ toSun: { x: 30, y: 100, z: -40 }, sunColour: 0x8899ff, sun: 0.5 });
    // The player stands still.
    expect(follow(10, 2, 20)).toBe(true);
    expect([sun, far].map(({ shadow }) => shadow.needsUpdate)).toEqual([true, true]);
    for (const { position, target, color } of [sun, far, movers]) {
      // At most a pixel of the far map beside the player.
      expect(target.position.distanceTo(new Vector3(10, 2, 20))).toBeLessThan(0.16);
      const toLight = position.clone().sub(target.position).toArray();
      expect(toLight.map((value) => Math.round(value * 1e6) / 1e6)).toEqual([30, 100, -40]);
      expect(color.getHex()).toBe(0x8899ff);
    }
    expect([sun, far, movers].map(({ intensity }) => intensity)).toEqual([1.05, 0, 0]);
    for (const { shadow } of [sun, far]) shadow.needsUpdate = false;
    expect(follow(10, 2, 20)).toBe(false);
    expect(sun.shadow.needsUpdate).toBe(false);
  });

  it("REQ-075 the maps hold trees and houses up to their rims, in the light of the sun and the moon", () => {
    const { sun, far, movers, split, follow } = createSun();
    split();
    // The far map waits for the second picture.
    follow(0, 0, 0);
    follow(0, 0, 0);
    const depths = () => {
      const { position } = far;
      const { near, far: end, right: half } = far.shadow.camera;
      const length = position.length();
      const places = [-half, half].flatMap((x) =>
        [-half, half].flatMap((z) => [-10, 40].map((y) => [x, y, z] as const)),
      );
      const away = places.map(
        ([x, y, z]) => length - (x * position.x + y * position.y + z * position.z) / length,
      );
      return { near, end, least: Math.min(...away), most: Math.max(...away) };
    };
    const day = depths();
    // By day the depth stays, so that the shadows keep their place.
    expect([day.near, day.end]).toEqual([1, 350]);
    expect(day.least).toBeGreaterThan(day.near);
    expect(day.most).toBeLessThan(day.end);
    light.set(moonlight(moonOf(NIGHT, TRUDERING)));
    follow(0, 0, 0);
    const night = depths();
    expect(night.least).toBeGreaterThan(night.near);
    expect(night.most).toBeLessThan(night.end);
    expect(night.end).toBeCloseTo(412, 0);
    for (const { shadow } of [sun, movers]) expect(shadow.camera.far).toBe(night.end);
    light.set(DAY);
    follow(0, 0, 0);
    expect(far.shadow.camera.far).toBe(350);
  });

  it("REQ-079 keeps the strength of the quality when the light changes", () => {
    const shadows = createSun();
    shadows.setStrength(3);
    expect(shadows.sun.intensity).toBe(3);
    light.set({ sun: 0.5 });
    shadows.follow(0, 0, 0);
    expect(shadows.sun.intensity).toBe(1.5);
  });

  it("REQ-079 draws the far map after the near one when something fell", () => {
    const { sun, far, split, follow, renew } = createSun();
    split();
    const next = () => {
      for (const { shadow } of [sun, far]) shadow.needsUpdate = false;
      follow(5, 0, 0);
      return [sun, far].map(({ shadow }) => shadow.needsUpdate);
    };
    next();
    next();
    expect(next()).toEqual([false, false]);
    // A tree falls for two pictures: the near map follows it, the far one waits for the end.
    renew();
    expect(next()).toEqual([true, false]);
    renew();
    expect(next()).toEqual([true, false]);
    expect(next()).toEqual([false, true]);
    expect(next()).toEqual([false, false]);
  });

  /** Plays pictures on high after the start; tells how often each cached map was drawn in each. */
  function pictures(quality: "high" | "low") {
    const shadows = createSun();
    if (quality === "high") shadows.split();
    const maps = [shadows.sun, shadows.far].map(({ shadow }) => shadow);
    const next = (x = 5) => {
      for (const map of maps) map.needsUpdate = false;
      shadows.follow(x, 0, 0);
      return maps.map(({ needsUpdate }) => +needsUpdate);
    };
    next();
    next();
    expect(next()).toEqual([0, 0]);
    return { ...shadows, next };
  }

  it("REQ-079 a broken fence is out of the near map with the next picture; the far one has none", () => {
    const { next, renew } = pictures("high");
    renew("thin");
    expect(next()).toEqual([1, 0]);
    expect(next()).toEqual([0, 0]);
    // On low no map has fences.
    const low = pictures("low");
    low.renew("thin");
    expect(low.next()).toEqual([0, 0]);
  });

  it.each(["high", "low"] as const)(
    "REQ-079 a falling tree draws the map round the player on high, and none on low until it lies: %s",
    (quality) => {
      const { next, renew } = pictures(quality);
      renew("near");
      expect(next()).toEqual([quality === "high" ? 1 : 0, 0]);
      expect(next()).toEqual([0, 0]);
      renew();
      expect(next()).toEqual([1, 0]);
      expect(next()).toEqual([0, quality === "high" ? 1 : 0]);
    },
  );

  it("REQ-073 draws the near map once in a picture at most, also when 20 pieces break in a second", () => {
    const { next, renew } = pictures("high");
    let [near, far] = [0, 0];
    const count = ([a = 0, b = 0]: number[]) => {
      expect(a + b).toBeLessThanOrEqual(1);
      near += a;
      far += b;
    };
    for (let picture = 0; picture < 60; picture++) {
      if (picture % 3 === 0) renew("thin");
      count(next());
    }
    expect([near, far]).toEqual([20, 0]);
    // All in one picture: one map.
    for (let piece = 0; piece < 20; piece++) renew("thin");
    count(next());
    count(next());
    expect([near, far]).toEqual([21, 0]);
    // The far map still comes when the player has moved on meanwhile.
    renew("thin");
    count(next(30));
    count(next(30));
    expect([near, far]).toEqual([22, 1]);
  });

  it("REQ-080 draws all static maps at once when the card has lost them", () => {
    const { sun, far, split, refresh, pending } = createSun();
    split();
    for (const { shadow } of [sun, far]) shadow.needsUpdate = false;
    expect(pending()).toBe(false);
    refresh();
    expect([sun, far].map(({ shadow }) => shadow.needsUpdate)).toEqual([true, true]);
    sun.shadow.needsUpdate = false;
    expect(pending()).toBe(true);
    far.shadow.needsUpdate = false;
    expect(pending()).toBe(false);
  });
});

describe("REQ-104 the maps of each view", () => {
  afterEach(() => {
    light.set(DAY);
  });
  const { x: east } = DAY.toSun;
  const drawn = ({ sun, far }: ReturnType<typeof createSun>) =>
    [sun, far].map(({ shadow }) => {
      const { needsUpdate } = shadow;
      shadow.needsUpdate = false;
      return needsUpdate;
    });
  /** High quality with two views: the first at 0, the second 400 m to the east; all maps are drawn. */
  function two() {
    const shadows = createSun();
    shadows.split();
    const look = (view: number, x: number) => {
      shadows.use(view);
      shadows.follow(x, 0, 0);
      return drawn(shadows);
    };
    for (const picture of [0, 1]) for (const view of [0, 1]) look(view, 400 * view + picture);
    return { shadows, look };
  }

  it("are of the same kind, on the one set of lights", () => {
    const { shadows } = two();
    const { sun, far, movers, use, objects } = shadows;
    const lamps = [sun, far, movers];
    const kind = () =>
      lamps.map(({ intensity, visible, castShadow, shadow }) => ({
        ...{ intensity, visible, castShadow, size: shadow.mapSize.toArray(), bias: shadow.bias },
        ...{ lift: shadow.normalBias, layers: shadow.camera.layers.mask, auto: shadow.autoUpdate },
        box: [shadow.camera.left, shadow.camera.top, shadow.camera.far],
      }));
    use(0);
    const [first, shown] = [lamps.map(({ shadow }) => shadow), kind()];
    use(1);
    expect(kind()).toEqual(shown);
    lamps.forEach(({ shadow }, i) => {
      expect(shadow).not.toBe(first[i]);
      expect(shadow.matrix).not.toBe(first[i]?.matrix);
    });
    use(0);
    expect(lamps.map(({ shadow }) => shadow)).toEqual(first);
    lamps.forEach(({ shadow }, i) => expect(shadow).toBe(first[i]));
    expect(objects).toHaveLength(6);
  });

  it("stand where the view is, and come back with it", () => {
    const { shadows } = two();
    const { sun, far, movers, use } = shadows;
    const places = () =>
      [sun, far, movers].map(({ target, position }) => [target.position.x, position.x - east]);
    use(0);
    const first = places();
    use(1);
    for (const [target, light] of places()) {
      expect(Math.abs((target as number) - 400)).toBeLessThan(1.5);
      expect(light).toBeCloseTo(target as number, 9);
    }
    use(0);
    expect(places()).toEqual(first);
    for (const [target] of first) expect(Math.abs(target as number)).toBeLessThan(1.5);
  });

  it("are drawn again only when the place of this view has moved on", () => {
    const { look } = two();
    expect([look(0, 1), look(1, 401)]).toEqual([
      [false, false],
      [false, false],
    ]);
    expect([look(0, 12), look(1, 402)]).toEqual([
      [true, false],
      [false, false],
    ]);
  });

  it("all lose a fence that broke, a change of the light and a lost graphics card", () => {
    const { shadows, look } = two();
    shadows.renew("thin");
    expect([look(0, 1), look(1, 401)]).toEqual([
      [true, false],
      [true, false],
    ]);
    light.set({ toSun: { x: 30, y: 100, z: -40 } });
    expect([look(0, 1), look(1, 401)]).toEqual([
      [true, true],
      [true, true],
    ]);
    expect(shadows.pending()).toBe(false);
    shadows.refresh();
    for (const view of [0, 1]) {
      shadows.use(view);
      expect(shadows.pending()).toBe(true);
      expect(drawn(shadows)).toEqual([true, true]);
    }
  });

  it("leave the graphics card with their view, and the lights go on with the first one", () => {
    const { shadows, look } = two();
    const { sun, far, movers, use, keep } = shadows;
    use(1);
    const gone = [sun, far, movers].map(({ shadow }) => vi.spyOn(shadow, "dispose"));
    keep(1);
    for (const dispose of gone) expect(dispose).toHaveBeenCalledTimes(1);
    expect(Math.abs(sun.target.position.x)).toBeLessThan(1.5);
    expect(look(0, 1)).toEqual([false, false]);
    // A new second view starts with maps of its own.
    expect([look(1, 400), look(1, 400)]).toEqual([
      [true, false],
      [false, true],
    ]);
    // Nothing to free.
    keep(2);
    use(1);
    expect(look(1, 400)).toEqual([false, false]);
  });
});

describe("markMovers", () => {
  it("moves every part of a model to the mover layer", () => {
    const root = new Group();
    const child = new Group();
    const part = new Mesh();
    child.add(part);
    root.add(child, new Object3D());
    markMovers(root);
    root.traverse((object) => expect(object.layers.mask).toBe(1 << MOVER_LAYER));
  });
});

function triangles(...corners: number[][]) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(corners.flat(), 3));
  return geometry;
}

describe("shadowCells", () => {
  it("copies the triangles into one shadow-only mesh per 200 m cell, in world space", () => {
    const near = new Mesh(
      triangles([0, 0, 0], [3, 0, 0], [0, 3, 0], [190, 0, 10], [199, 0, 10], [199, 6, 10]),
    );
    const moved = new Mesh(triangles([0, 0, 0], [3, 0, 0], [0, 3, 3]));
    const parent = new Group();
    parent.position.set(-1, 0, 400);
    parent.add(moved);
    const cells = shadowCells([near, moved]);
    expect(cells).toHaveLength(2);
    const positions = cells.map((cell) => [...cell.geometry.getAttribute("position").array]);
    expect(positions).toEqual([
      [0, 0, 0, 3, 0, 0, 0, 3, 0, 190, 0, 10, 199, 0, 10, 199, 6, 10],
      [-1, 0, 400, 2, 0, 400, -1, 3, 403],
    ]);
    // A triangle goes by its centre: x = (−1 + 2 − 1) / 3 ≥ 0, z = 401 → cell (0, 2).
    for (const cell of cells) {
      expect(cell.castShadow).toBe(true);
      expect(cell.receiveShadow).toBe(false);
      expect(cell.layers.mask).toBe(1 << STATIC_SHADOW_LAYER);
      expect(cell.geometry.boundingSphere?.radius).toBeGreaterThan(0);
    }
    expect(cells[1]?.geometry.boundingSphere?.center.toArray()).toEqual([0.5, 1.5, 401.5]);
  });

  it("splits triangles of one mesh by the cell of their centre", () => {
    const mesh = new Mesh(
      triangles([-1, 0, 0], [0.5, 0, 0], [-1, 0, 1], [1, 0, 0], [2, 0, 0], [1, 0, -1]),
    );
    expect(shadowCells([mesh]).map((cell) => cell.geometry.getAttribute("position").count)).toEqual(
      [3, 3],
    );
    expect(shadowCells([])).toEqual([]);
  });
});
