// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-075: the stars as points of light: the bright ones large, none below the horizon or in the moon.
import {
  AdditiveBlending,
  type BufferAttribute,
  type Camera,
  type Scene,
  type WebGLRenderer,
} from "three";
import { describe, expect, it } from "vitest";
import { NIGHT, TRUDERING } from "../../../src/night/directions";
import { MOON_RADIUS } from "../../../src/night/dome";
import { moonOf, type Moon } from "../../../src/night/moon";
import { createStars } from "../../../src/night/starField";
import type { Star } from "../../../src/night/stars";
import { horizontalIn } from "./secondMethod";

const moon = moonOf(NIGHT, TRUDERING);
const star = (ra: number, dec: number, magnitude: number): Star => ({
  ...{ ra, dec, magnitude, colour: [255, 128, 64] },
});
const CAPELLA = star(79.17, 46, 0.08);
const DIM = star(85, 46, 5.5);
/** In the south of Australia. */
const CANOPUS = star(95.99, -52.7, -0.74);

const attribute = (points: ReturnType<typeof createStars>, name: string) =>
  points.geometry.getAttribute(name) as BufferAttribute;

describe("REQ-075 the points of the stars", () => {
  const points = createStars([CAPELLA, DIM, CANOPUS], moon);

  it("leaves out what is below the horizon and puts the others in their places", () => {
    const places = attribute(points, "position");
    expect(places.count).toBe(2);
    const { height, azimuth } = horizontalIn([places.getX(0), places.getY(0), places.getZ(0)]);
    // As the almanac in directions.test.ts has it.
    expect(height).toBeCloseTo(67.57, 1);
    expect(Math.abs(azimuth - 82.91)).toBeLessThan(0.2);
  });

  it("makes a bright star larger and brighter, in its colour, and a weak one large enough to stay still", () => {
    const look = attribute(points, "look");
    expect(look.getW(0)).toBeGreaterThan(1.5 * look.getW(1));
    expect(look.getX(0)).toBeGreaterThan(2 * look.getX(1));
    // Smaller than two pixels a point flickers when the camera turns.
    expect(look.getW(1)).toBeGreaterThanOrEqual(2);
    expect(look.getX(1)).toBeGreaterThan(0);
    expect(look.getY(0) / look.getX(0)).toBeCloseTo(128 / 255, 5);
    expect(look.getZ(0) / look.getX(0)).toBeCloseTo(64 / 255, 5);
  });

  it("shows no star through the moon, also where its disc is dark", () => {
    const beside: Moon = { ...moon, direction: [1, 0, 0] };
    const places = attribute(points, "position");
    const capella = [places.getX(0), places.getY(0), places.getZ(0)] as const;
    expect(attribute(createStars([CAPELLA], beside), "position").count).toBe(1);
    expect(
      attribute(createStars([CAPELLA], { ...moon, direction: capella }), "position").count,
    ).toBe(0);
    // Just outside the edge it is there again.
    const turn = 1.1 * MOON_RADIUS;
    const flat = Math.hypot(capella[0], capella[2]);
    const height = Math.asin(capella[1]) - turn;
    const lower = [
      (capella[0] / flat) * Math.cos(height),
      Math.sin(height),
      (capella[2] / flat) * Math.cos(height),
    ] as const;
    expect(attribute(createStars([CAPELLA], { ...moon, direction: lower }), "position").count).toBe(
      1,
    );
  });

  it("adds its light to the sky, behind all that stands", () => {
    const { material, frustumCulled, renderOrder } = points;
    expect([
      material.blending,
      material.transparent,
      material.depthWrite,
      material.depthTest,
    ]).toEqual([...[AdditiveBlending, true, false, true]]);
    // Before smoke and glass, which lie in front of it.
    expect([frustumCulled, renderOrder]).toEqual([false, -1000]);
    expect(material.vertexShader).toContain("gl_Position.z = gl_Position.w;");
  });

  it("grows with the picture, and never below its size at 720 lines", () => {
    const scale = (lines: number) => {
      const renderer = {
        getDrawingBufferSize: (to: { set(x: number, y: number): unknown }) => to.set(2, lines),
      };
      const nothing = undefined as never;
      points.onBeforeRender(
        ...([
          renderer as unknown as WebGLRenderer,
          undefined as unknown as Scene,
          undefined as unknown as Camera,
        ] as const),
        ...([points.geometry, points.material, nothing] as const),
      );
      return points.material.uniforms.scale?.value as number;
    };
    expect([scale(1440), scale(720), scale(360)]).toEqual([2, 1, 1]);
  });
});
