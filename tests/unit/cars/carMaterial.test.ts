// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-077: the material of the cars puts its code into the shaders of three.js.
import {
  CustomBlending,
  DoubleSide,
  FrontSide,
  NormalBlending,
  OneFactor,
  ShaderLib,
  ZeroFactor,
  type DataTexture,
  type MeshPhysicalMaterial,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { COAT } from "../../../src/car/reflections";
import { carForm } from "../../../src/cars/carForms";
import { createCarMaterial, showType } from "../../../src/cars/carMaterial";
import { LETTERS } from "../../../src/cars/carPlates";
import { CAR_DESIGNS, type CarDesign } from "../../../src/cars/carDesigns";
import { BOX_VAN, CAR_SHAPES, POLICE_VARIANT, TINY_CAR } from "../../../src/cars/carShapes";

interface Shader {
  uniforms: Record<string, { value: unknown }>;
  vertexShader: string;
  fragmentShader: string;
}
function compile(material: MeshPhysicalMaterial, change: Partial<Shader> = {}): Shader {
  const { vertexShader, fragmentShader } = ShaderLib.physical;
  const shader: Shader = { uniforms: {}, vertexShader, fragmentShader, ...change };
  const parameters = shader as unknown as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(parameters, undefined as unknown as WebGLRenderer);
  return shader;
}

describe("REQ-077 the points of all types in one texture", () => {
  const imageOf = (material: MeshPhysicalMaterial) => {
    const { value } = compile(material).uniforms.carPoints as { value: DataTexture };
    return value;
  };

  it("has place, finish, normal and light of each vertex where the shader reads it", () => {
    const { image } = imageOf(createCarMaterial(1));
    const data = image.data as Float32Array;
    expect(data).toHaveLength(4 * image.width * image.height);
    const variant = CAR_SHAPES.length - 1;
    showType(1, variant);
    const form = carForm(variant, 1);
    const count = form.pieces.length;
    for (const i of [0, 17, count - 1]) {
      const from = 8 * (variant * count + i);
      expect([...data.slice(from, from + 8)]).toEqual([
        ...form.positions.slice(3 * i, 3 * i + 3),
        form.finishes[i],
        ...form.normals.slice(3 * i, 3 * i + 3),
        form.lights[i],
      ]);
    }
  });

  it("gets one type in each task, and at once a type that is drawn", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    try {
      const forms = await import("../../../src/cars/carForms");
      const fresh = await import("../../../src/cars/carMaterial");
      const texture = imageOf(fresh.createCarMaterial(0));
      const count = forms.carForm(0, 0).pieces.length;
      const { data } = texture.image as { data: Float32Array };
      /** The types whose points are there. */
      const filled = () =>
        CAR_SHAPES.flatMap((_, variant) => {
          const from = 8 * variant * count;
          return data.subarray(from, from + 8 * count).some((value) => value !== 0)
            ? [variant]
            : [];
        });
      expect(filled()).toEqual([0]);
      vi.advanceTimersToNextTimer();
      expect(filled()).toEqual([0, 1]);
      const { version } = texture;
      fresh.showType(0, 5);
      expect(filled()).toEqual([0, 1, 5]);
      expect(texture.version).toBe(version + 1);
      // What is there already is not uploaded again.
      fresh.showType(0, 5);
      expect(texture.version).toBe(version + 1);
      vi.runAllTimers();
      expect(filled()).toEqual(CAR_SHAPES.map((_, variant) => variant));
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

it("frees its textures with the last car, and shows them again to the next one (REQ-080)", async () => {
  vi.resetModules();
  const fresh = await import("../../../src/cars/carMaterial");
  const texturesOf = (material: MeshPhysicalMaterial) => {
    const { carPoints, carLetters } = compile(material).uniforms;
    return [carPoints, carLetters].map((uniform) => uniform?.value as DataTexture);
  };
  const [parked, traffic] = [fresh.createCarMaterial(1), fresh.createCarMaterial(1)];
  const textures = texturesOf(parked);
  expect(texturesOf(traffic)).toEqual(textures);
  const freed = textures.map((texture) => {
    const listener = vi.fn();
    texture.addEventListener("dispose", listener);
    return listener;
  });
  const times = () => freed.map(({ mock }) => mock.calls.length);
  // The traffic breaks: the parked cars still need them. A second call changes nothing.
  traffic.dispose();
  traffic.dispose();
  expect(times()).toEqual([0, 0]);
  parked.dispose();
  expect(times()).toEqual([1, 1]);
  // The points stay in memory, so a new layer needs no new bodies: three.js uploads them again.
  const again = texturesOf(fresh.createCarMaterial(1));
  expect(again[0]).toBe(textures[0]);
  expect(again.map(({ version }) => version > 0)).toEqual([true, true]);
});

describe("REQ-077 the material of the cars", () => {
  it("reads the points by vertex and type, and gives every surface its finish", () => {
    const shader = compile(createCarMaterial(0));
    expect(shader.vertexShader).toContain("gl_VertexID");
    expect(shader.vertexShader).toContain("vec3 transformed = carBody;");
    expect(shader.vertexShader).not.toContain("#include <beginnormal_vertex>");
    for (const code of ["carTint.w;", "carShine.x;", "+= carGlow;", "carShine.y;"])
      expect(shader.fragmentShader).toContain(code);
    expect(shader.uniforms.carCount?.value).toBe(carForm(0, 0).pieces.length);
    for (const name of ["carHubs", "carDoors", "carEdges", "carEnds", "carBelts"])
      expect(shader.uniforms[name]?.value).toHaveLength(CAR_SHAPES.length);
    // Every number that the shader reads by a finish is there.
    expect(shader.uniforms.carTints?.value).toHaveLength(20);
    expect(shader.uniforms.carGloss?.value).toHaveLength(20);
  });

  it("writes the word POLIZEI on the police car only, with letters of the plates (REQ-051)", () => {
    const { fragmentShader } = compile(createCarMaterial(0));
    const [, numbers = ""] = /int\[7\]\((.*?)\)/.exec(fragmentShader) ?? [];
    const word = numbers.split(", ").map((letter) => LETTERS[Number(letter)]);
    expect(word.join("")).toBe("P0LIZEI");
    expect(fragmentShader).toContain(`if (carType == ${POLICE_VARIANT}) carTint.rgb = carLivery(`);
  });

  it("paints the box of a box van white, and its cab in its colour (REQ-103)", () => {
    const { fragmentShader } = compile(createCarMaterial(0));
    const [, front = "", low = ""] =
      new RegExp(
        `carType == ${BOX_VAN} && carP.z < ([\\d.]+) && carP.y > ([\\d.]+)\\) paint = vec3\\(0.82\\);`,
      ).exec(fragmentShader) ?? [];
    const { box, shoulder } = CAR_DESIGNS[BOX_VAN] as CarDesign;
    expect(Number(front)).toBeCloseTo((box?.front ?? 0) + 0.01, 9);
    // The box stands on the body, a little over its shoulder.
    expect(Number(low) - (shoulder[0]?.[1] ?? 0)).toBeCloseTo(0.03, 9);
  });

  it("paints the tiny car in two tones: dark from the windows up, in its colour below (REQ-026)", () => {
    const { fragmentShader } = compile(createCarMaterial(0));
    const [, line = ""] =
      new RegExp(`carType == ${TINY_CAR} && carP.y > ([\\d.]+)\\) paint = vec3\\(0.018\\);`).exec(
        fragmentShader,
      ) ?? [];
    const shoulders = (CAR_DESIGNS[TINY_CAR] as CarDesign).shoulder.map(([, y]) => y);
    expect(Number(line) - Math.max(...shoulders)).toBeCloseTo(0.012, 9);
  });

  it("folds and scrapes the dented sheet of a hit car only (REQ-039)", () => {
    const [near, own] = [createCarMaterial(0), createCarMaterial(0, true)].map(
      (material) => compile(material).fragmentShader,
    ) as [string, string];
    // The fold is a part of a car of its own: the traffic is compiled without it.
    for (const code of [near, own]) expect(code).toContain("normal = nonPerturbedNormal = ");
    const fold = own.slice(0, own.indexOf("normal = nonPerturbedNormal = "));
    expect(fold.lastIndexOf("#ifdef CAR_OWN")).toBeGreaterThan(fold.lastIndexOf("#endif"));
  });

  it("is dark where a lid was, inside its seams, on a hit car only (REQ-082)", () => {
    const { fragmentShader } = compile(createCarMaterial(0, true));
    const lids = [...fragmentShader.matchAll(/#ifdef CAR_OWN\s+if \(vWear > 0\.97.*lid < 0\.0/g)];
    expect(lids).toHaveLength(2);
  });

  it("shares the points of a level between the traffic and the wrecks", () => {
    const points = [createCarMaterial(0), createCarMaterial(0, true), createCarMaterial(1)].map(
      (material) => compile(material).uniforms.carPoints?.value,
    );
    expect(points[1]).toBe(points[0]);
    expect(points[2]).not.toBe(points[0]);
  });

  it("draws clear glass and the body in one call, without sorting", () => {
    const [near, far, wreck] = [
      createCarMaterial(0),
      createCarMaterial(1),
      createCarMaterial(0, true),
    ];
    for (const material of [near, wreck]) {
      expect(material.defines).toHaveProperty("CAR_NEAR");
      expect([material.transparent, material.alphaToCoverage]).toEqual([false, true]);
      // The colour replaces what is there, and the picture itself stays opaque.
      expect([material.blending, material.blendSrc, material.blendDst]).toEqual([
        ...[CustomBlending, OneFactor, ZeroFactor],
      ]);
      expect([material.blendSrcAlpha, material.blendDstAlpha]).toEqual([ZeroFactor, OneFactor]);
      expect(material.side).toBe(DoubleSide);
    }
    expect(far.defines).not.toHaveProperty("CAR_NEAR");
    expect([far.transparent, far.alphaToCoverage]).toEqual([false, false]);
    expect([far.blending, far.side]).toEqual([NormalBlending, FrontSide]);
    expect(near.defines).not.toHaveProperty("CAR_OWN");
    expect(wreck.defines).toHaveProperty("CAR_OWN");
    const keys = [near, far, wreck].map((material) => material.customProgramCacheKey());
    expect(new Set(keys).size).toBe(3);
  });

  it("lights the lenses of the headlights by what is above 1 with a driver (REQ-078)", () => {
    const { fragmentShader } = compile(createCarMaterial(0));
    expect(fragmentShader).toMatch(
      /carGlow \+= vec3\([^)]*\) \* lens \* max\(0\.0, vCarLamps\.w - 1\.0\);/,
    );
  });

  it("REQ-079 mirrors the street in a clear coat that is stronger than plain lacquer", () => {
    const material = createCarMaterial(1);
    const { fragmentShader } = compile(material);
    // The same strength as the paint of the player's vehicles (decals.ts).
    expect(fragmentShader).toContain(`material.clearcoatF0 = vec3( ${COAT} );`);
    expect(COAT).toBeGreaterThan(0.04);
    // It adds no look into the picture: three.js reads the map as often as before.
    for (const chunk of ["lights_fragment_begin", "lights_fragment_maps", "lights_fragment_end"])
      expect(fragmentShader.split(`#include <${chunk}>`)).toHaveLength(2);
  });

  it("glows as ever by day, and at night only with a driver (REQ-075)", () => {
    const { fragmentShader } = compile(createCarMaterial(0));
    // By day the strength is 0. At night a car without a driver loses the light of the day.
    for (const code of [
      "bool carNight = lampLight[0].x > 0.0;",
      "float carDriven = step(0.5, vCarLamps.w);",
      "float carBrake = carNight ? carDriven * vCarLamps.x : vCarLamps.x;",
      "* strip * 0.55;",
      "if (carNight) carGlow += vec3(0.8, 0.88, 1.0) * strip * 0.55 * (2.2 * carBeam - 1.0) + ",
      "* lens * 0.5 * carBeam;",
      "* band;",
      "if (carNight) carGlow += vec3(0.25, 0.004, 0.006) * band * (3.2 * carDriven - 1.0);",
      "carGlow += vec3(1.0, 0.004, 0.006) * carBrake * ",
      "carGlow = vec3(1.1, 0.004, 0.006) * carBrake;",
    ])
      expect(fragmentShader).toContain(code);
  });

  it("lets the night switch off the headlamps of a car with a mesh of its own (REQ-075)", () => {
    const own = createCarMaterial(0, true);
    const headlamps = own.userData.headlamps as { value: number };
    expect(headlamps.value).toBe(1);
    // The shader reads this very object, so a change needs no new shader.
    expect(compile(own).uniforms.carHeadlamps).toBe(headlamps);
    expect(compile(own).fragmentShader).toContain("carBeam *= carHeadlamps;");
    expect((createCarMaterial(0, true).userData.headlamps as object) === headlamps).toBe(false);
    expect(createCarMaterial(0).userData.headlamps).toBeUndefined();
  });

  it("says so when an update of three.js has moved a part of the shader", () => {
    const material = createCarMaterial(0);
    expect(() => compile(material, { vertexShader: "void main() {}" })).toThrow(
      "The shader of three.js has no common.",
    );
  });
});
