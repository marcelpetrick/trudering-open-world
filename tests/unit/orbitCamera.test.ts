// SPDX-License-Identifier: GPL-3.0-or-later
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { CHASE_BASE_FOV } from "../../src/car/camera";
import { DAY } from "../../src/look/light";
import { NIGHT, TRUDERING } from "../../src/night/directions";
import { moonOf } from "../../src/night/moon";
import {
  MAX_DISTANCE,
  MIN_DISTANCE,
  cameraPosition,
  orbitTurn,
  orbitZoom,
  type Orbit,
} from "../../src/game/orbitCamera";

const orbit: Orbit = { yaw: 0, pitch: 0.3, distance: 6 };

describe("orbitZoom", () => {
  it("zooms in and out smoothly", () => {
    expect(orbitZoom(orbit, -100).distance).toBeCloseTo(6 * Math.exp(-0.1), 10);
    expect(orbitZoom(orbit, 100).distance).toBeCloseTo(6 * Math.exp(0.1), 10);
  });
  it("stays between 2 m and 12 m", () => {
    expect(MIN_DISTANCE).toBe(2);
    expect(MAX_DISTANCE).toBe(12);
    expect(orbitZoom(orbit, -10_000).distance).toBe(2);
    expect(orbitZoom(orbit, 10_000).distance).toBe(12);
  });
});

describe("cameraPosition", () => {
  const flat = () => 0;
  it("sits behind the target, opposite the yaw direction", () => {
    const camera = cameraPosition(
      { yaw: Math.PI / 2, pitch: 0, distance: 5 },
      { x: 1, y: 2, z: 3 },
      flat,
    );
    expect(camera.x).toBeCloseTo(-4, 10);
    expect(camera.y).toBeCloseTo(2, 10);
    expect(camera.z).toBeCloseTo(3, 10);
  });
  it("rises with the pitch", () => {
    const camera = cameraPosition(
      { yaw: 0, pitch: Math.PI / 6, distance: 4 },
      { x: 0, y: 1, z: 0 },
      flat,
    );
    expect(camera.y).toBeCloseTo(3, 10);
    expect(camera.z).toBeCloseTo(-4 * Math.cos(Math.PI / 6), 10);
  });
  it("never goes under the terrain", () => {
    const camera = cameraPosition(
      { yaw: 0, pitch: -0.35, distance: 12 },
      { x: 0, y: 1, z: 0 },
      () => 2,
    );
    expect(camera.y).toBe(2.4);
  });
});

describe("REQ-075 looking up at the sky", () => {
  const LOWEST = -Math.PI / 4;
  /** The height (degrees) of the direction of the view over level ground, on foot. */
  function viewHeight(pitch: number, distance: number) {
    const target = { x: 0, y: 1.5, z: 0 };
    const eye = cameraPosition({ yaw: 0, pitch, distance }, target, () => 0);
    return (Math.atan2(target.y + eye.raised - eye.y, Math.hypot(eye.x, eye.z)) * 180) / Math.PI;
  }

  it("looks 45 degrees up from every distance: the ground raises the point it looks at", () => {
    for (const distance of [MIN_DISTANCE, 6, MAX_DISTANCE])
      expect(viewHeight(LOWEST, distance), `${distance} m`).toBeCloseTo(45, 9);
  });

  it("goes on upwards without a stop or a jump while the player drags", () => {
    for (const distance of [MIN_DISTANCE, 6, MAX_DISTANCE]) {
      let before = viewHeight(0.35, distance);
      for (let pitch = 0.34; pitch > LOWEST; pitch -= 0.01) {
        const now = viewHeight(pitch, distance);
        expect(now - before, `${distance} m at ${pitch}`).toBeGreaterThan(0.05);
        expect(now - before, `${distance} m at ${pitch}`).toBeLessThan(2);
        before = now;
      }
    }
  });

  it("keeps the player in the middle on a slope while it looks level or down", () => {
    const target = { x: 0, y: 1, z: 0 };
    const eye = cameraPosition({ yaw: 0, pitch: 0, distance: 12 }, target, () => 5);
    expect([eye.y, eye.raised]).toEqual([5.4, 0]);
  });

  it("brings the sun and the moon into the picture from 6 m away", () => {
    const { x, y, z } = DAY.toSun;
    const lights = {
      sun: new Vector3(x, y, z),
      moon: new Vector3(...moonOf(NIGHT, TRUDERING).direction),
    };
    const camera = new PerspectiveCamera(CHASE_BASE_FOV, 16 / 9, 0.2, 1400);
    for (const [name, light] of Object.entries(lights)) {
      const target = { x: 0, y: 1.5, z: 0 };
      const yaw = Math.atan2(light.x, light.z);
      const eye = cameraPosition({ yaw, pitch: LOWEST, distance: 6 }, target, () => 0);
      camera.position.set(eye.x, eye.y, eye.z);
      camera.lookAt(target.x, target.y + eye.raised, target.z);
      camera.updateMatrixWorld();
      const place = light.normalize().multiplyScalar(1000).add(camera.position).project(camera);
      expect(Math.abs(place.x), name).toBeLessThan(1e-6);
      expect(Math.abs(place.y), name).toBeLessThan(0.8);
    }
  });
});

describe("orbitTurn (REQ-015 touch look)", () => {
  it("adds the yaw and pitch in radians, like a drag", () => {
    const next = orbitTurn(orbit, -0.5, 0.2);
    expect(next.yaw).toBeCloseTo(-0.5, 10);
    expect(next.pitch).toBeCloseTo(0.5, 10);
    expect(next.distance).toBe(6);
  });
  it("keeps the pitch between the limits", () => {
    expect(orbitTurn(orbit, 0, 2).pitch).toBe(1.35);
    expect(orbitTurn(orbit, 0, -2).pitch).toBe(-Math.PI / 4);
  });
});
