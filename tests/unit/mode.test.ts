// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-006: the glue between walking, driving and flying.
import { describe, expect, it } from "vitest";
import { CAR_STEP_SECONDS, stepCar, type CarState } from "../../src/car/physics";
import { createCollider } from "../../src/game/collision";
import {
  DRIVERLESS,
  ENTER_DISTANCE,
  START_MODE,
  canEnterCar,
  currentMode,
  distanceToCar,
  exitPlacement,
  isStandable,
  keysOf,
  modeWords,
  pressFly,
  pressUse,
  speedKmh,
  walkerCollision,
} from "../../src/game/mode";
import { STEP } from "../../src/game/walker";
import { lineText, modeText } from "./text/lines";

const hudText = (...of: Parameters<typeof modeWords>) => modeText(modeWords(...of));
const controlsText = (...of: Parameters<typeof keysOf>) => lineText(keysOf(...of));

const car = { x: 10, z: 20, heading: 0 };

describe("mode state machine", () => {
  it("starts on foot", () => {
    expect(START_MODE).toEqual({ ground: "walk", flying: false });
    expect(currentMode(START_MODE)).toBe("walk");
  });

  it("enters the car only when near, and leaves only when an exit is free", () => {
    const driving = pressUse(START_MODE, true, false);
    expect(driving).toEqual({ ground: "car", flying: false });
    expect(currentMode(driving)).toBe("car");
    expect(pressUse(START_MODE, false, true)).toBe(START_MODE);
    expect(pressUse(driving, true, true)).toEqual({ ground: "walk", flying: false });
    expect(pressUse(driving, true, false)).toBe(driving);
  });

  it("flies from walk and car mode and comes back to walking", () => {
    const flying = pressFly(START_MODE);
    expect(currentMode(flying)).toBe("fly");
    expect(pressFly(flying)).toEqual(START_MODE);
    expect(currentMode(pressFly({ ground: "car", flying: false }))).toBe("fly");
  });

  it("leaves the airplane on foot, also after a start from a vehicle (REQ-071)", () => {
    const fromCar = pressFly({ ground: "car", flying: false });
    expect(fromCar).toEqual({ ground: "walk", flying: true });
    expect(pressFly(fromCar)).toEqual({ ground: "walk", flying: false });
  });

  it("returns the fly camera of the tests to the vehicle below it (REQ-071)", () => {
    // Only a scene script flies with the vehicle mode kept: a flight in the game starts on foot.
    expect(pressFly({ ground: "car", flying: true })).toEqual({ ground: "car", flying: false });
  });

  it("ignores F while flying", () => {
    const flying = { ground: "walk", flying: true } as const;
    expect(pressUse(flying, true, true)).toBe(flying);
  });
});

describe("distanceToCar", () => {
  it("is zero inside the body and measures to the nearest side or corner", () => {
    expect(distanceToCar({ x: 10.5, z: 21 }, car)).toBe(0);
    // Car heading 0: width 1.8 along x, length 4.1 along z.
    expect(distanceToCar({ x: 12.9, z: 20 }, car)).toBeCloseTo(2, 9);
    expect(distanceToCar({ x: 10, z: 15.95 }, car)).toBeCloseTo(2, 9);
    expect(distanceToCar({ x: 13.9, z: 26.05 }, car)).toBeCloseTo(5, 9);
  });

  it("turns with the heading", () => {
    const turned = { ...car, heading: Math.PI / 2 };
    // Facing +x, the long side lies along x.
    expect(distanceToCar({ x: 13.05, z: 20 }, turned)).toBeCloseTo(1, 9);
    expect(distanceToCar({ x: 10, z: 21.9 }, turned)).toBeCloseTo(1, 9);
  });
});

describe("a car at an angle", () => {
  it("measures from its own sides, in front, behind and beside it", () => {
    const turned = { ...car, heading: 0.6 };
    const [sin, cos] = [Math.sin(0.6), Math.cos(0.6)];
    const at = (side: number, along: number) =>
      distanceToCar({ x: 10 + side * cos + along * sin, z: 20 - side * sin + along * cos }, turned);
    expect(at(0, 4.05)).toBeCloseTo(2, 9);
    expect(at(0, -3.05)).toBeCloseTo(1, 9);
    expect(at(2.4, 1)).toBeCloseTo(1.5, 9);
    expect(at(-3.9, -6.05)).toBeCloseTo(5, 9);
  });
});

describe("canEnterCar", () => {
  it("accepts 4 m from the body and refuses beyond", () => {
    expect(ENTER_DISTANCE).toBe(4);
    expect(canEnterCar({ x: 10.9 + 3.999, z: 20 }, car)).toBe(true);
    expect(canEnterCar({ x: 14.9, z: 20 }, car)).toBe(true);
    expect(canEnterCar({ x: 14.900001, z: 20 }, car)).toBe(false);
    expect(canEnterCar({ x: 10, z: 20 }, car)).toBe(true);
    expect(canEnterCar({ x: 10.9 + 4.01, z: 20 }, car)).toBe(false);
  });
});

describe("walkerCollision", () => {
  const radius = 0.3;
  const empty = createCollider([], []);

  it("slides along a rotated bumper and leaves free movement intact", () => {
    const resolve = walkerCollision(empty, { x: 0, z: 0, heading: Math.PI / 2 }, radius);
    expect(resolve(-2.5, 0, -2.45, 0.1)).toEqual({ x: -2.45, z: 0.1 });
    const contact = resolve(-2.35, 0, -2.3, 0.1);
    expect(contact.x).toBeCloseTo(-2.35, 10);
    expect(contact.z).toBeCloseTo(0.1, 10);
  });

  it("keeps the previous point when a wall would push the walker into the car", () => {
    const wall = createCollider(
      [
        [
          { x: -3, z: -5 },
          { x: 3, z: -5 },
          { x: 3, z: -2.6 },
          { x: -3, z: -2.6 },
        ],
      ],
      [],
    );
    const resolve = walkerCollision(wall, { x: 0, z: 0, heading: 0 }, radius);
    expect(resolve(0, -2.35, 0.1, -2.3)).toEqual({ x: 0, z: -2.35 });
  });

  it("reports a bump into the parked car with the walker's speed, and nothing on a free step", () => {
    const seen: [string, number][] = [];
    const resolve = walkerCollision(
      empty,
      { x: 0, z: 0, heading: Math.PI / 2 },
      radius,
      (obstacle, speed) => seen.push([obstacle, speed]),
    );
    expect(resolve(-2.5, 0, -2.45, 0.1)).toEqual({ x: -2.45, z: 0.1 });
    expect(seen).toEqual([]);
    resolve(-2.35, 0, -2.3, 0.1);
    expect(seen).toEqual([["blocked", Math.hypot(-2.3 - -2.35, 0.1) / STEP]]);
  });

  it("reports the car once more when a wall pushes the walker back into it", () => {
    const wall = createCollider(
      [
        [
          { x: -3, z: -5 },
          { x: 3, z: -5 },
          { x: 3, z: -2.6 },
          { x: -3, z: -2.6 },
        ],
      ],
      [],
    );
    const seen: string[] = [];
    const resolve = walkerCollision(wall, { x: 0, z: 0, heading: 0 }, radius, (obstacle) =>
      seen.push(obstacle),
    );
    expect(resolve(0, -2.35, 0.1, -2.3)).toEqual({ x: 0, z: -2.35 });
    // The car first, then each push of the wall, then the car again for the step back.
    expect(seen).toEqual(["blocked", "wall", "wall", "wall", "wall", "blocked"]);
  });
});

describe("exitPlacement", () => {
  it("puts the player beside the driver door on the car's left (+x local)", () => {
    const spot = exitPlacement(car, 0.3, () => true);
    expect(spot?.x).toBeCloseTo(10 + 0.9 + 0.3 + 0.2, 9);
    expect(spot?.z).toBeCloseTo(20 + 0.4, 9);
  });

  it("turns the door with the heading", () => {
    const spot = exitPlacement({ ...car, heading: Math.PI / 2 }, 0.3, () => true);
    // Facing +x, the left side is -z.
    expect(spot?.x).toBeCloseTo(10.4, 9);
    expect(spot?.z).toBeCloseTo(20 - 1.4, 9);
  });

  it("tries the passenger side, the rear and the front in turn", () => {
    const tried: [number, number][] = [];
    const spot = exitPlacement(car, 0.3, (x, z) => {
      tried.push([x, z]);
      return tried.length === 3;
    });
    expect(tried).toHaveLength(3);
    expect(tried[1]?.[0]).toBeCloseTo(10 - 1.4, 9);
    expect(spot?.x).toBeCloseTo(10, 9);
    expect(spot?.z).toBeCloseTo(20 - 2.55, 9);
  });

  it("takes the front when only that is free", () => {
    const spot = exitPlacement(car, 0.3, (_x, z) => z > 21);
    expect(spot?.x).toBeCloseTo(10, 9);
    expect(spot?.z).toBeCloseTo(20 + 2.55, 9);
  });

  it("returns undefined when every exit is blocked", () => {
    let calls = 0;
    expect(
      exitPlacement(car, 0.3, () => {
        calls++;
        return false;
      }),
    ).toBeUndefined();
    expect(calls).toBe(4);
  });
});

describe("isStandable", () => {
  const square = [
    { x: 0, z: 0 },
    { x: 4, z: 0 },
    { x: 4, z: 4 },
    { x: 0, z: 4 },
  ];
  const collider = createCollider([square], [{ x: 10, z: 10 }]);

  it("refuses spots inside a footprint, near a wall or near a trunk", () => {
    expect(isStandable(collider, 2, 2, 0.3)).toBe(false);
    expect(isStandable(collider, 4.2, 2, 0.3)).toBe(false);
    expect(isStandable(collider, 10.4, 10, 0.3)).toBe(false);
  });

  it("accepts a free spot", () => {
    expect(isStandable(collider, 4.31, 2, 0.3)).toBe(true);
    expect(isStandable(collider, 20, 20, 0.3)).toBe(true);
  });
});

describe("HUD text", () => {
  it("rounds the speed to whole km/h in both directions", () => {
    expect(speedKmh(0)).toBe(0);
    expect(speedKmh(10)).toBe(36);
    expect(speedKmh(-2.5)).toBe(9);
  });

  it("names the mode and adds the speed while driving", () => {
    expect(hudText("walk", 3)).toBe("Walk");
    expect(hudText("fly", 3)).toBe("Fly");
    expect(hudText("car", 13.9)).toBe("Car · 50 km/h");
  });

  it("names the pogo stick on foot only (REQ-047)", () => {
    expect(hudText("walk", 3, true)).toBe("Pogo");
    expect(hudText("fly", 3, true)).toBe("Fly");
    expect(hudText("car", 13.9, true)).toBe("Car · 50 km/h");
  });

  it("lists the keys of each mode", () => {
    expect(controlsText("walk")).toBe(
      "WASD walk · Shift run · drag to look · F car · G vehicles · J pogo · P picnic · V fly · M map · H help",
    );
    expect(controlsText("walk", true)).toBe(
      "WASD steer · Shift fast · hold Space big jump · J get off · F car · G vehicles · P picnic · V fly · H help",
    );
    expect(controlsText("fly", true)).toBe(
      "WASD fly · Shift faster · drag to look · Space up · B horn · T drop · X load · C down · V land · H help",
    );
    expect(controlsText("car")).toBe(
      "W/S drive · A/D steer · Shift boost · Space handbrake · R repair · B horn · F leave · G vehicles · V fly · M map · H help",
    );
    expect(controlsText("fly")).toBe(
      "WASD fly · Shift faster · drag to look · Space up · B horn · T drop · X load · C down · V land · H help",
    );
  });
});

describe("frame loop", () => {
  it("steps the car with the walker's fixed step, so one loop drives both", () => {
    expect(STEP).toBe(CAR_STEP_SECONDS);
  });
});

describe("a car without a driver", () => {
  const roll = (car: CarState, steps: number) => {
    let state = car;
    for (let step = 0; step < steps; step++) state = stepCar(state, DRIVERLESS);
    return state;
  };

  it("brakes to a stop with the handbrake and stays there", () => {
    expect(DRIVERLESS).toEqual({ throttle: 0, steer: 0, brake: false, handbrake: true });
    const moving = { x: 0, z: 0, heading: 0, speed: 14, steerAngle: 0 };
    // 14 m/s at 10 m/s² takes 1.4 s (84 steps, one more for rounding) and 14² / 20 = 9.8 m.
    expect(roll(moving, 83).speed).toBeGreaterThan(0.16);
    const stopped = roll(moving, 85);
    expect(stopped.speed).toBe(0);
    expect(stopped.x).toBe(0);
    expect(stopped.z).toBeCloseTo(9.8, 9);
    expect(roll(stopped, 60)).toEqual(stopped);
  });

  it("stops when rolling backwards too, and straightens the wheels", () => {
    const reversing = { x: 5, z: 5, heading: Math.PI / 2, speed: -4, steerAngle: 0.3 };
    const stopped = roll(reversing, 60);
    expect(stopped.speed).toBe(0);
    expect(stopped.x).toBeLessThan(5);
    expect(stopped.steerAngle).toBe(0);
    expect(roll(stopped, 10)).toEqual(stopped);
  });
});
