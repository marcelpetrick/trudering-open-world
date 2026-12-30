// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-103: the menu's vehicles come into the traffic after the start, one type after the other, and an
// error costs one type only.
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it, vi } from "vitest";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { BOX_VAN, BUGGY, BUS, HIGH_VAN, RED_CAR } from "../../../src/cars/carShapes";
import { BUS_BODY, VAN_BODY, openMenuTraffic } from "../../../src/game/menuTraffic";
import type { People } from "../../../src/npc/scene";
import { longWays } from "../../../src/npc/longWays";
import { straight } from "../npc/fixtures";

const graph = straight(400);
const surfaceAt = () => "carriageway" as const;

/** The people of the game: each has a graph, and notes what it gets. */
function layerOf(log: string[], name = "") {
  const ways: unknown[] = [];
  const layer = {
    ...{ graph, object3d: new Group() },
    dress: (type: number) => log.push(`${name}dress ${type}`),
    simulation: {
      admit(type: number, lanes?: ReadonlySet<number>) {
        log.push(`${name}admit ${type}`);
        ways.push(lanes);
      },
    },
  };
  return { layer: layer as unknown as People, ways };
}

function setup({ broken = [] as number[], empty = false, offline = 0 } = {}) {
  const log: string[] = [];
  const first = layerOf(log);
  const listeners: ((people: People) => void)[] = [];
  const people = {
    now: empty ? undefined : first.layer,
    onPeople(listener: (people: People) => void) {
      listeners.push(listener);
      if (people.now) listener(people.now);
    },
  };
  const failed = vi.fn();
  const compile = vi.fn(() => {
    log.push("compile");
    return Promise.resolve();
  });
  const models = {
    load: (type: number) => {
      log.push(`load ${type}`);
      return type === offline ? Promise.reject(new Error("offline")) : Promise.resolve();
    },
    // eslint-disable-next-line require-yield -- built in one step
    *prepare(type: number): Generator<undefined, VehicleModel> {
      log.push(`build ${type}`);
      if (broken.includes(type)) throw new Error(`no model ${type}`);
      const root = new Group();
      root.add(new Mesh(new BoxGeometry(2, 1, 4), new MeshStandardMaterial()));
      return { root, place: () => undefined } as unknown as VehicleModel;
    },
  };
  const page = { setTimeout: (work: () => void) => (queueMicrotask(work), 0) };
  const done = openMenuTraffic({
    ...{ people, surfaceAt, compile, failed, models },
    page: page,
  });
  return { log, first, people, listeners, failed, compile, done };
}
const BUILT = (type: number) => [
  ...[`load ${type}`, `build ${type}`, `dress ${type}`, "compile", `admit ${type}`],
];

describe("REQ-103 the menu's vehicles come into the traffic", () => {
  it("each once its form and its shaders are there, the long ones with their lanes", async () => {
    const { log, first, failed, done } = setup();
    // Nothing is built in the turn of the start.
    expect(log).toEqual([`load ${RED_CAR}`]);
    await done;
    expect(log).toEqual([
      ...[...BUILT(RED_CAR), ...BUILT(BUGGY), ...BUILT(BUS)],
      ...[`admit ${HIGH_VAN}`, `admit ${BOX_VAN}`],
    ]);
    const [bus, van] = [BUS_BODY, VAN_BODY].map((body) => longWays(graph, body, surfaceAt));
    expect(first.ways).toEqual([undefined, undefined, bus, van, van]);
    expect(VAN_BODY).toEqual({ halfLength: 3.25, halfWidth: 1.05, front: 2.2, rear: -1.75 });
    expect(failed).not.toHaveBeenCalled();
  });

  it("the others come when one of them fails (REQ-080)", async () => {
    const { log, failed, done } = setup({ broken: [BUGGY] });
    await done;
    expect(log.filter((line) => line.startsWith("admit"))).toEqual(
      [RED_CAR, BUS, HIGH_VAN, BOX_VAN].map((type) => `admit ${type}`),
    );
    expect(failed.mock.calls).toEqual([[new Error(`no model ${BUGGY}`)]]);
  });

  it("the others come when the code of one does not load (REQ-073)", async () => {
    const { log, failed, done } = setup({ offline: BUGGY });
    await done;
    expect(log.filter((line) => line.startsWith("admit"))).toEqual(
      [RED_CAR, BUS, HIGH_VAN, BOX_VAN].map((type) => `admit ${type}`),
    );
    expect(failed.mock.calls).toEqual([[new Error("offline")]]);
  });

  it("a new layer of the people after an error gets all that is ready (REQ-080)", async () => {
    const { log, people, listeners, failed, compile, done } = setup();
    await done;
    log.length = 0;
    const next = layerOf(log, "new ");
    people.now = next.layer;
    for (const listener of listeners) listener(next.layer);
    await new Promise((go) => setTimeout(go, 0));
    expect(log.filter((line) => line !== "compile")).toEqual([
      ...[RED_CAR, BUGGY, BUS].map((type) => `new dress ${type}`),
      // The larger vans have no form of their own to wait for.
      ...[HIGH_VAN, BOX_VAN, RED_CAR, BUGGY, BUS].map((type) => `new admit ${type}`),
    ]);
    for (const ways of [next.ways[0], next.ways[1], next.ways[4]]) expect(ways).toBeInstanceOf(Set);
    compile.mockRejectedValue(new Error("no shader"));
    for (const listener of listeners) listener(next.layer);
    await new Promise((go) => setTimeout(go, 0));
    expect(failed).toHaveBeenCalledTimes(3);
  });

  it("waits for a new layer while there is none, and does nothing without people", async () => {
    const gone = setup();
    const { layer } = gone.first;
    // The layer breaks while the first form is made.
    Object.defineProperty(gone.people, "now", {
      get: () => (gone.log.length === 0 ? layer : undefined),
    });
    await gone.done;
    expect(gone.log).toEqual([`load ${RED_CAR}`, `build ${RED_CAR}`]);
    for (const listener of gone.listeners) listener(layer);
    await new Promise((go) => setTimeout(go, 0));
    expect(gone.log).toEqual(BUILT(RED_CAR));

    const none = setup({ empty: true });
    await none.done;
    expect(none.log).toEqual([]);
  });
});
