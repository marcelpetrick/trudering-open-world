// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: the red car, the buggy and the bus that the player takes from the traffic: a second model
// of the kind, with the numbers and the looks of the one of the menu, which goes on its own.
import { Mesh, type Material } from "three";
import { describe, expect, it, vi } from "vitest";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback } from "../../../src/car/spec";
import { createTakenMenu, isLost } from "../../../src/car/takenMenu";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { createVehicleModel } from "../../../src/car/vehicles";
import { BUGGY, BUS, RED_CAR } from "../../../src/cars/carShapes";
import { createParts } from "../../../src/guard/parts";
import { allAtOnce } from "../../../src/guard/steps";

/** The idle turns come when the test says so. */
function menu() {
  const waiting: (() => void)[] = [];
  const sound = vi.fn();
  const page = {
    setTimeout: vi.fn(),
    requestIdleCallback: (work: () => void) => waiting.push(work),
  } as unknown as Window;
  const parts = createParts(() => undefined);
  const part = vi.fn<typeof parts.part>((...of) => parts.part(...of));
  const taken = createTakenMenu({ page, sound, part });
  /** All the idle work until there is none. */
  async function idle() {
    for (let i = 0; i < 2000; i++) {
      await Promise.resolve();
      await Promise.resolve();
      waiting.splice(0).forEach((work) => {
        work();
      });
    }
  }
  return { taken, sound, idle, waiting, parts, part };
}
const partsOf = ({ root }: VehicleModel) => {
  const parts: Mesh[] = [];
  root.traverse((part) => {
    if (part instanceof Mesh) parts.push(part as Mesh);
  });
  return parts;
};
const materialsOf = (model: VehicleModel) =>
  new Set(partsOf(model).flatMap(({ material }) => [material].flat()));
interface Freeable {
  addEventListener(type: "dispose", call: () => void): void;
}
/** How often each of these has been freed. */
function freed(things: Iterable<Freeable>) {
  const calls = [...things].map((thing) => {
    const call = vi.fn();
    thing.addEventListener("dispose", call);
    return call;
  });
  return () => calls.map((call) => call.mock.calls.length);
}
const car = (type: number, colour = 0x2f7d46) => ({ type, colour, plate: 7, health: 60 });

describe("REQ-103 a vehicle of the menu from the traffic", () => {
  it.each([
    [RED_CAR, redHatchback, "wheel-front-left"],
    [BUGGY, buggy, "wheel-front-left"],
    [BUS, bus, "wheel-front-left"],
  ])(
    "drives, sounds and looks as that of the menu, in its colour (type %s)",
    async (type, own, part) => {
      const { taken } = menu();
      await taken.load(type);
      const model = taken.make(car(type)) as VehicleModel;
      expect(model.spec).toEqual({ ...own, taken: type });
      expect(model.root.getObjectByName(part)).toBeDefined();
      const [paint] = model.wear.looks;
      expect(paint?.color.getHex()).toBe(0x2f7d46);
      expect(model.wear.decals.shown).toBe("none");
      // The model of the menu stays as it is.
      expect(own.taken).toBeUndefined();
    },
  );

  it("carries the guests and opens the doors of the bus with their sounds (REQ-090)", async () => {
    const { taken, sound } = menu();
    await taken.load(BUS);
    const model = taken.make(car(BUS)) as VehicleModel;
    expect([typeof model.riders, typeof model.doors]).toEqual(["function", "function"]);
    model.doors?.(1);
    model.place({ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 }, () => 0, 1 / 60);
    expect(sound.mock.calls).toEqual([["doors"]]);
  });

  it("is none for the other cars of the street", () => {
    const { taken } = menu();
    expect(taken.make({ ...car(0) })).toBeUndefined();
    expect(taken.make({ ...car(0), type: "police" })).toBeUndefined();
    // The buggy and the bus are none before their code is there (REQ-073).
    expect([BUGGY, BUS].map((type) => taken.make(car(type)))).toEqual([undefined, undefined]);
  });

  it("is the one that waits ready, and the next one is built in idle turns", async () => {
    const { taken, idle, waiting } = menu();
    await taken.load(BUGGY);
    const ready = allAtOnce(taken.prepare(BUGGY));
    expect(allAtOnce(taken.prepare(BUGGY))).toBe(ready);
    const first = taken.make(car(BUGGY)) as VehicleModel;
    expect(first.root).toBe(ready.root);
    expect(waiting).toHaveLength(1);
    // The player is faster than the idle turns: it is built at once.
    const second = taken.make(car(BUGGY)) as VehicleModel;
    expect(second.root).not.toBe(first.root);
    await idle();
    const spare = allAtOnce(taken.prepare(BUGGY));
    expect([first.root, second.root]).not.toContain(spare.root);
    expect((taken.make(car(BUGGY)) as VehicleModel).root).toBe(spare.root);
  });
});

describe("REQ-103 an error in a taken vehicle", () => {
  const pose = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };
  /** Its doors open, and it is drawn. */
  const open = (bus: VehicleModel) => {
    bus.doors?.(1);
    bus.place(pose, () => 0, 1 / 60);
  };

  it("takes only this bus out of the game, and nobody else hears of it", async () => {
    const { taken, sound, parts } = menu();
    await taken.load(BUS);
    const [broken, other] = [taken.make(car(BUS)), taken.make(car(BUS))] as [
      VehicleModel,
      VehicleModel,
    ];
    sound.mockImplementationOnce(() => {
      throw new Error("no sound");
    });
    expect([isLost(broken), isLost(other)]).toEqual([false, false]);
    expect(() => {
      open(broken);
    }).not.toThrow();
    expect([isLost(broken), isLost(other)]).toEqual([true, false]);
    expect(parts.caught).toEqual([{ part: "taken school bus", message: "no sound", count: 1 }]);
    // From now on it does nothing, and the other one works on.
    open(broken);
    expect(sound).toHaveBeenCalledOnce();
    open(other);
    expect(sound).toHaveBeenCalledTimes(2);
  });

  it("is caught in the bus only: the others have no guests, doors or sounds of their own", async () => {
    const { taken, part } = menu();
    for (const type of [RED_CAR, BUGGY, BUS]) {
      await taken.load(type);
      taken.make(car(type));
    }
    expect(part.mock.calls.map(([name]) => name)).toEqual(["taken school bus"]);
  });

  it("leaves nothing on the graphics card, also when the bus breaks at once", async () => {
    const { taken, parts } = menu();
    await taken.load(BUS);
    // The first work of the new bus is its paint.
    parts.breakNext("taken school bus");
    const bus = taken.make(car(BUS)) as VehicleModel;
    expect(isLost(bus)).toBe(true);
    const times = freed([
      ...materialsOf(bus),
      ...partsOf(bus).map(({ geometry }) => geometry),
    ] as Material[]);
    bus.dispose?.();
    expect(Math.min(...times())).toBeGreaterThan(0);
  });
});

describe("REQ-103 the end of a taken vehicle", () => {
  it.each([
    [RED_CAR, 2],
    [BUGGY, 0],
    [BUS, 0],
  ])("frees all that type %s has, and nothing of the others", async (type, pictures) => {
    const { taken } = menu();
    await taken.load(type);
    const menus = createVehicleModel("hatchback");
    const model = taken.make(car(type)) as VehicleModel;
    const next = allAtOnce(taken.prepare(type));
    const [mine, others] = [model, menus].map((one) =>
      freed([...materialsOf(one), ...partsOf(one).map(({ geometry }) => geometry)] as Material[]),
    ) as [() => number[], () => number[]];
    const spare = freed([
      ...materialsOf(next),
      ...partsOf(next).map(({ geometry }) => geometry),
    ] as Material[]);
    // The picture of the sky in the paint is one for all vehicles.
    const maps = new Set(
      [...materialsOf(model)].flatMap((one) => ("envMap" in one && one.envMap ? [one.envMap] : [])),
    );
    const skies = freed(maps as Set<Freeable>);
    // The cracks and the scratches of the damage are its own.
    const picturesOf = (one: VehicleModel) =>
      new Set(
        [...materialsOf(one)].flatMap((each) =>
          "map" in each && each.map ? [each.map as Freeable] : [],
        ),
      );
    expect(picturesOf(model).size).toBe(pictures);
    const own = freed(picturesOf(model));
    const theirs = freed([...picturesOf(menus), ...picturesOf(next)]);
    expect(maps.size).toBe(1);
    model.dispose?.();
    expect(Math.min(...mine())).toBeGreaterThan(0);
    expect([...others(), ...spare()].every((times) => times === 0)).toBe(true);
    expect(skies()).toEqual([0]);
    expect(own().every((times) => times > 0)).toBe(true);
    expect(theirs().every((times) => times === 0)).toBe(true);
    expect(model.root.parent).toBeNull();
  });
});
