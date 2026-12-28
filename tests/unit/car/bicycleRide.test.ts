// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-093: the bicycle as the game rides it: the pedals, the lean, the bump, the grey cat on the
// rack, and the figure of the player on the saddle.
import { Euler, Group, SkinnedMesh, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RideSound } from "../../../src/audio/rideSound";
import { createBicycleModel } from "../../../src/car/bicycle";
import { bicycleRide, buildBicycleRide } from "../../../src/car/bicycleRide";
import type { CarInput, CarState } from "../../../src/car/physics";
import { allSteps } from "../../../src/car/vehicleModel";
import { createCharacter, poseCharacter } from "../../../src/character";
import { ANKLE_HEIGHT, BONES } from "../../../src/character/dimensions";
import { createFigurePose } from "../../../src/character/pose";

vi.setConfig({ testTimeout: 60_000 });
afterEach(() => vi.unstubAllGlobals());

const DT = 1 / 60;
const GROUND = 530;
const flat = () => GROUND;
const GAS: CarInput = { throttle: 1, steer: 0, brake: false, handbrake: false };
const REST: CarInput = { ...GAS, throttle: 0 };
const at = (part: Object3D) => part.getWorldPosition(new Vector3());

interface Wish {
  readonly input?: CarInput;
  readonly before?: number;
  readonly groundAt?: (x: number, z: number) => number;
}

function ride({ calm = false } = {}) {
  const model = createBicycleModel();
  const sounds: RideSound[] = [];
  const bike = bicycleRide(
    model,
    (sound) => sounds.push(sound),
    () => calm,
  );
  const cat = model.cat.children[0] as SkinnedMesh;
  const [, tail] = cat.skeleton.bones;
  /** One step and its picture: the speed (m/s) goes from `before` to that of the state. */
  const step = (
    { speed = 0, ...more }: Partial<CarState> = {},
    { input = REST, before = speed, groundAt = flat }: Wish = {},
  ) => {
    const car: CarState = { x: 0, z: 0, heading: 0, steerAngle: 0, speed, ...more };
    const wish = bike.wish?.(input, before);
    bike.ride?.(car, groundAt);
    bike.place(car, groundAt, DT);
    return wish;
  };
  const steps = (seconds: number, ...of: Parameters<typeof step>) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) step(...of);
  };
  step();
  const crank = model.root.getObjectByName("crank") as Object3D;
  return { ...{ model, bike, sounds, cat, step, steps, crank }, tail: tail as Object3D };
}

describe("riding the bicycle", () => {
  it("turns the crank with gas, and rests the feet while the wheels roll on", () => {
    const { step, steps, crank, model } = ride();
    const from = crank.rotation.x;
    steps(0.5, { speed: 5 }, { input: GAS });
    // 5 m/s on wheels of 0.25 m, and 2.4 turns of them for one of the crank.
    expect(crank.rotation.x - from).toBeCloseTo((0.5 * 5) / 0.25 / 2.4, 6);
    steps(0.4, { speed: 5 });
    const rests = crank.rotation.x;
    const rolled = model.wheels.rear.rotation.x;
    step({ speed: 5 });
    expect(crank.rotation.x).toBe(rests);
    expect(model.wheels.rear.rotation.x).not.toBe(rolled);
  });

  it("leans into the turn, less with reduced motion", () => {
    const tyres = { lateralAccel: 3 } as NonNullable<CarState["tyres"]>;
    const lean = (calm: boolean) => {
      const { steps, model } = ride({ calm });
      steps(2, { speed: 5, tyres }, { input: GAS });
      return -model.frame.rotation.z;
    };
    expect(lean(false)).toBeCloseTo(Math.atan(3 / 9.81), 4);
    expect(lean(true)).toBeCloseTo(0.6 * Math.atan(3 / 9.81), 4);
  });

  it("turns the bar with the wheels, by the steering when it has no tyres yet", () => {
    const { step, model } = ride();
    step({ steerAngle: 0.2 });
    expect(model.bars.rotation.y).toBeCloseTo(0.2, 9);
    step({ steerAngle: 0.2, tyres: { roadSteer: 0.1 } as NonNullable<CarState["tyres"]> });
    expect(model.bars.rotation.y).toBeCloseTo(0.1, 9);
  });
});

describe("the bump that nobody falls from", () => {
  it("rings softly, hops, and takes the gas away for a second", () => {
    const { step, steps, sounds, model } = ride();
    expect(step({ speed: 5 }, { input: GAS })).toBe(GAS);
    step({ speed: 0 }, { input: GAS, before: 5 });
    expect(sounds).toEqual(["bump"]);
    expect(step({}, { input: GAS })).toMatchObject({ throttle: 0, brake: true });
    steps(0.13);
    expect(model.frame.position.y).toBeGreaterThan(0.05);
    steps(1);
    expect(sounds).toEqual(["bump"]);
    expect(step({}, { input: GAS })).toBe(GAS);
  });

  it("is none at a brake, and none when it is only put somewhere else", () => {
    const { bike, step, sounds } = ride();
    step({ speed: 5 }, { input: GAS });
    step({ speed: 3.6 }, { before: 5 });
    expect(sounds).toEqual([]);
    // A called bicycle drives without a rider: nobody wishes anything.
    step({ speed: 5 });
    bike.ride?.({ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 }, flat);
    expect(sounds).toEqual([]);
  });

  it("is over after a repair, which also stands for a new place", () => {
    const { bike, step } = ride();
    step({}, { input: GAS, before: 5 });
    bike.repair();
    expect(step({}, { input: GAS })).toBe(GAS);
  });
});

describe("the cat on the rack", () => {
  it("is there once, in grey, and stays on its seat in a turn", () => {
    const { model, cat, steps } = ride();
    expect(model.cat.children).toEqual([cat]);
    steps(
      1,
      { speed: 5, tyres: { lateralAccel: 5 } as NonNullable<CarState["tyres"]> },
      { input: GAS },
    );
    expect(cat.position.length()).toBe(0);
  });

  it("perks up its ears at a ring, once, and the lever of the bell moves", () => {
    const { bike, cat, step, steps, model } = ride();
    const ear = cat.skeleton.bones.at(-1) as Object3D;
    const rest = ear.rotation.x;
    bike.ring();
    step();
    expect(ear.rotation.x).toBeGreaterThan(rest);
    expect(model.root.getObjectByName("bell lever")?.rotation.y).toBeGreaterThan(0);
    steps(0.1);
    expect(ear.rotation.x).toBeCloseTo(0.15, 9);
    steps(1.4);
    expect(ear.rotation.x).toBeCloseTo(rest, 9);
  });

  it("bobs its tail over a kerb, but not with reduced motion", () => {
    const swing = (calm: boolean) => {
      const { step, tail } = ride({ calm });
      const rest = tail.rotation.x;
      let most = 0;
      for (let i = 0; i < 30; i++) {
        step({ speed: 5 }, { groundAt: () => GROUND + 0.1 });
        most = Math.max(most, Math.abs(tail.rotation.x - rest));
      }
      return most;
    };
    expect(swing(false)).toBeGreaterThan(0.1);
    expect(swing(true)).toBe(0);
  });

  it("keeps its tail still while nothing moves, also when a picture has no step", () => {
    const { bike, tail, step } = ride();
    const rest = tail.rotation.x;
    const car = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
    bike.place(car, flat, 0);
    step();
    expect(tail.rotation.x).toBeCloseTo(rest, 9);
  });

  it("ducks after a bump", () => {
    const { cat, step, steps } = ride();
    const [body] = cat.skeleton.bones;
    step({}, { before: 5 });
    steps(0.2);
    expect(body?.scale.y).toBeCloseTo(0.82, 6);
  });
});

describe("the player on the saddle", () => {
  /** The figure on the bicycle, both somewhere in the world. */
  function mounted(state: Partial<CarState> = {}, input = GAS, seconds = 1.5) {
    const now = ride();
    const figure = createCharacter();
    now.steps(seconds, { speed: 4, x: 10, z: 20, heading: 2, ...state }, { input });
    now.bike.mount?.(figure);
    figure.group.updateMatrixWorld(true);
    return { ...now, figure };
  }

  it("rides with the feet on the pedals and the hands on the grips, also in a turn on a slope", () => {
    const tyres = { lateralAccel: 3, roadSteer: 0.2 } as NonNullable<CarState["tyres"]>;
    const { model, figure, step, bike } = mounted({ tyres });
    const slope = (x: number, z: number) => GROUND + 0.1 * (x + z);
    for (let turn = 0; turn < 40; turn++) {
      step({ ...{ speed: 4, x: 10, z: 20, heading: 2 }, tyres }, { input: GAS, groundAt: slope });
      bike.mount?.(figure);
      model.root.updateMatrixWorld(true);
      figure.group.updateMatrixWorld(true);
      const { arms, legs } = figure.rig;
      for (const side of [0, 1] as const) {
        const foot = at(legs[side].foot).distanceTo(at(model.pedals[side]));
        // The ankle stands above and behind the pedal.
        expect(foot).toBeCloseTo(Math.hypot(ANKLE_HEIGHT + 0.02, 0.09), 1);
        // The wrist stands above and behind the grip.
        const wrist = at(arms[side].hand).distanceTo(at(model.grips[side]));
        expect(Math.abs(wrist - Math.hypot(0.033, 0.09))).toBeLessThan(0.002);
      }
    }
  });

  it.each([-0.45, -0.2, 0, 0.2, 0.45])(
    "has both palms on the rubber of the grips with the bar at %f rad, upright and in a lean",
    (roadSteer) => {
      for (const lateralAccel of [-4, 0, 4]) {
        const tyres = { lateralAccel, roadSteer } as NonNullable<CarState["tyres"]>;
        const { model, figure } = mounted({ tyres });
        expect(model.bars.rotation.y).toBeCloseTo(roadSteer, 9);
        const { mesh } = figure.rig;
        const { position, skinIndex } = mesh.geometry.attributes;
        if (!position || !skinIndex) throw new Error("no skin");
        for (const side of [0, 1] as const) {
          // The wrist keeps its place at the grip in every turn of the bar.
          const wrist = at(figure.rig.arms[side].hand).distanceTo(at(model.grips[side]));
          expect(Math.abs(wrist - Math.hypot(0.033, 0.09))).toBeLessThan(0.002);
          const middle = model.bars.worldToLocal(at(model.grips[side]));
          /** The skin of the hand, from the middle of the grip: x lies along the rubber. */
          const skin: Vector3[] = [];
          for (let i = 0; i < position.count; i++) {
            if (skinIndex.getX(i) !== BONES.arm[side].hand) continue;
            const point = mesh.localToWorld(mesh.getVertexPosition(i, new Vector3()));
            skin.push(model.bars.worldToLocal(point).sub(middle));
          }
          // The hand covers the middle of the grip to both sides.
          const along = skin.map(({ x }) => x);
          expect(Math.min(...along)).toBeLessThan(-0.03);
          expect(Math.max(...along)).toBeGreaterThan(0.03);
          // The palm touches the rubber, whose radius is 0.0175 m. The thumb goes round the bar beside it.
          const palm = skin.filter(({ x }) => Math.abs(x) < 0.03);
          const near = Math.min(...palm.map(({ y, z }) => Math.hypot(y, z)));
          expect(near).toBeGreaterThan(0.0145);
          expect(near).toBeLessThan(0.0205);
          // It lies on top, and the fingers go over the front.
          const over = palm.filter(({ z }) => Math.abs(z) < 0.02);
          expect(over.length).toBeGreaterThan(5);
          expect(Math.min(...over.map(({ y }) => y))).toBeGreaterThan(0);
          expect(Math.max(...palm.map(({ z }) => z))).toBeGreaterThan(0.04);
        }
      }
    },
  );

  it("lets go of the grips with the next pose", () => {
    const { figure } = mounted();
    const { fore, hand } = figure.rig.arms[1];
    poseCharacter(figure, createFigurePose());
    expect([fore.rotation.y, hand.rotation.x, hand.rotation.y]).toEqual([0, 0, 0]);
  });

  it("leans with the frame, and stands with one foot on the ground at a stop", () => {
    const { model, figure } = mounted({ speed: 0 }, REST);
    expect(figure.group.position.distanceTo(at(model.frame))).toBeLessThan(1e-6);
    const up = new Vector3(0, 1, 0);
    expect(up.clone().transformDirection(figure.group.matrixWorld).angleTo(up)).toBeCloseTo(
      (4 * Math.PI) / 180,
      3,
    );
    expect(at(figure.rig.legs[0].foot).y - GROUND).toBeCloseTo(ANKLE_HEIGHT, 2);
    expect(at(figure.rig.legs[1].foot).y - GROUND).toBeGreaterThan(0.25);
  });

  it("gives the figure back upright when only its heading is set again", () => {
    const { figure } = mounted();
    figure.group.rotation.set(0, 1, 0);
    expect(new Euler().setFromQuaternion(figure.group.quaternion).z).toBeCloseTo(0, 9);
  });
});

it("is built in small steps, and asks the page for reduced motion", () => {
  const media = { matches: true };
  const matchMedia = vi.fn(() => media);
  vi.stubGlobal("matchMedia", matchMedia);
  const bike = allSteps(buildBicycleRide(() => undefined));
  expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  expect(bike.root).toBeInstanceOf(Group);
  bike.place({ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 }, flat, 0);
  // At rest it leans 4° to the left, and 60 % of that is shown.
  expect(bike.root.getObjectByName("body")?.rotation.z).toBeCloseTo((-0.6 * 4 * Math.PI) / 180, 9);
  media.matches = false;
  bike.place({ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 }, flat, 0);
  expect(bike.root.getObjectByName("body")?.rotation.z).toBeCloseTo((-4 * Math.PI) / 180, 9);
});
