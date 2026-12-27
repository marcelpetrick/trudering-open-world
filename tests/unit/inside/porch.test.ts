// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from "vitest";
import { DOOR_NEAR, createDoorIndex, type HouseDoor } from "../../../src/inside/doors";
import {
  createPorch,
  errandPlace,
  FADE,
  LOAD_WAIT,
  NOTICE_TIME,
  type OpenHouse,
} from "../../../src/inside/porch";

const DOOR: HouseDoor = {
  building: 7,
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  width: 1,
  height: 2.1,
  garage: false,
};
/** One metre in front of the door, with the face to it. */
const AT_DOOR = { x: 0, z: -1, heading: 0 };
const AWAY = { x: 0, z: -DOOR_NEAR - 1, heading: 0 };

interface Setup {
  load?: () => Promise<(door: HouseDoor) => OpenHouse>;
}
function setup({ load }: Setup = {}) {
  const calls: string[] = [];
  const at = { door: true, time: 0 };
  const house = {
    atDoor: () => at.door,
    dispose: () => {
      calls.push("dispose");
      return { geometries: 5, textures: 3 };
    },
  };
  const loads = vi.fn(load ?? (() => Promise.resolve(() => house)));
  const porch = createPorch({
    doors: createDoorIndex([DOOR]),
    load: loads,
    sound: () => calls.push("sound"),
    entered: (_, door) => calls.push(`entered ${door.building}`),
    left: (door) => calls.push(`left ${door.building}`),
    now: () => at.time,
    warn: (error) => calls.push(`warn ${String(error)}`),
  });
  /** The frames of some seconds. */
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) porch.tick(1 / 60);
  };
  return { porch, calls, at, loads, run, house };
}
const settled = () => new Promise((done) => setTimeout(done, 0));

describe("the porch and a house that fails (REQ-080)", () => {
  async function inside(dispose?: () => never) {
    const all = setup();
    if (dispose) all.house.dispose = dispose;
    all.porch.look(AT_DOOR);
    await settled();
    all.porch.press();
    all.run(3 * FADE);
    expect(all.porch.phase).toBe("inside");
    all.calls.length = 0;
    return all;
  }
  const broken = () => {
    throw new Error("broken");
  };

  it("puts the player in front of the door at once", async () => {
    const { porch, calls } = await inside();
    porch.eject();
    expect([porch.phase, porch.house, porch.busy]).toEqual(["outside", undefined, false]);
    expect(calls).toEqual(["dispose", "left 7"]);
    porch.eject();
    expect(calls).toHaveLength(2);
  });

  it("leaves a house that cannot be freed, at once and through its door", async () => {
    const ejected = await inside(broken);
    ejected.porch.eject();
    expect(ejected.calls).toEqual(["warn Error: broken", "left 7"]);
    const { porch, calls, run } = await inside(broken);
    porch.press();
    run(3 * FADE);
    expect(porch.phase).toBe("outside");
    expect(calls).toEqual(["sound", "warn Error: broken", "left 7"]);
  });
});

describe("the porch: through a door and back (REQ-065)", () => {
  it("loads the houses once, when the first door is near", async () => {
    const { porch, loads } = setup();
    porch.look(AWAY);
    porch.look(undefined);
    expect(loads).not.toHaveBeenCalled();
    porch.look({ ...AWAY, z: AWAY.z + 2 });
    porch.look(AT_DOOR);
    await settled();
    porch.look(AT_DOOR);
    expect(loads).toHaveBeenCalledTimes(1);
  });

  it("goes in and out in the dark, with the sound of the door, and frees the house", async () => {
    const { porch, calls, at, run, house } = setup();
    porch.look(AT_DOOR);
    await settled();
    expect(porch.side).toBe("in");
    expect(porch.text(false, false)).toBe("Press E to go in");
    at.time = 1000;
    expect(porch.press()).toBe(true);
    expect([porch.phase, porch.busy, porch.side]).toEqual(["entering", true, undefined]);
    // A second press while the picture gets dark changes nothing.
    expect(porch.press()).toBe(true);
    run(FADE / 2);
    expect(porch.dark).toBeGreaterThan(0.3);
    expect(porch.house).toBeUndefined();
    run(FADE);
    expect(porch.phase).toBe("inside");
    expect(porch.house).toBe(house);
    expect(calls).toEqual(["sound", "entered 7"]);
    // The second picture means that the first one is done.
    at.time = 1200;
    porch.drawn();
    at.time = 1250;
    porch.drawn();
    at.time = 1300;
    porch.drawn();
    expect(porch.stats.enterMs).toBe(250);
    run(2 * FADE);
    expect(porch.dark).toBe(0);

    expect(porch.text(false, true)).toBe("Tap Door to go out");
    porch.press();
    expect(porch.phase).toBe("leaving");
    run(FADE + 0.1);
    expect(calls).toEqual(["sound", "entered 7", "sound", "dispose", "left 7"]);
    expect([porch.phase, porch.house]).toEqual(["outside", undefined]);
    expect(porch.stats).toEqual({
      visits: 1,
      enterMs: 250,
      freed: { geometries: 5, textures: 3 },
    });
  });

  it("means the errand away from every door, outside and in the house", async () => {
    const { porch, at, run, calls } = setup();
    porch.look({ ...AT_DOOR, heading: Math.PI });
    expect(porch.side).toBeUndefined();
    expect(porch.press()).toBe(false);
    expect(porch.text(false, false)).toBe("");
    // REQ-070: on the sports ground E feeds the crows.
    expect(porch.text(false, false, true)).toBe("Press E to feed the crows");
    porch.look(AT_DOOR);
    await settled();
    porch.press();
    run(3 * FADE);
    at.door = false;
    expect(porch.side).toBeUndefined();
    expect(porch.press()).toBe(false);
    expect(porch.phase).toBe("inside");
    expect(calls.filter((call) => call === "sound")).toHaveLength(1);
  });

  it("waits in the dark for slow code", async () => {
    let ready: (open: (door: HouseDoor) => OpenHouse) => void = () => undefined;
    const { porch, run, house } = setup({ load: () => new Promise((done) => (ready = done)) });
    porch.look(AT_DOOR);
    porch.press();
    run(3);
    expect([porch.phase, porch.dark]).toEqual(["entering", 1]);
    ready(() => house);
    await settled();
    run(0.1);
    expect(porch.phase).toBe("inside");
  });

  it("gives up after some seconds when the code never comes, and takes it when it comes later", async () => {
    let ready: (open: (door: HouseDoor) => OpenHouse) => void = () => undefined;
    const { porch, run, house, loads } = setup({
      load: () => new Promise((done) => (ready = done)),
    });
    porch.look(AT_DOOR);
    porch.press();
    run(LOAD_WAIT - 1);
    expect(porch.phase).toBe("entering");
    run(1.5);
    expect([porch.phase, porch.busy]).toEqual(["outside", false]);
    expect(porch.text(false, false)).toBe("The door is stuck. Try again");
    // The next press waits again, for the same code.
    porch.press();
    run(1);
    expect(porch.phase).toBe("entering");
    ready(() => house);
    await settled();
    run(0.1);
    expect(porch.phase).toBe("inside");
    expect(loads).toHaveBeenCalledTimes(1);
  });

  it("keeps a player outside whom the police catch at the door (REQ-061)", async () => {
    const { porch, run, calls } = setup();
    porch.look(AT_DOOR);
    await settled();
    porch.press();
    run(FADE / 2);
    porch.stay();
    run(1);
    expect([porch.phase, porch.busy, porch.dark]).toEqual(["outside", false, 0]);
    expect(calls).toEqual(["sound"]);
    expect(porch.stats.visits).toBe(0);
    // It changes nothing for a player in a house.
    porch.press();
    run(3 * FADE);
    porch.stay();
    expect(porch.phase).toBe("inside");
  });

  it("stays outside when the code does not load, says so, and tries again at the next press", async () => {
    let online = false;
    const house: OpenHouse = {
      atDoor: () => false,
      dispose: () => ({ geometries: 0, textures: 0 }),
    };
    const { porch, run, calls, loads } = setup({
      load: () => (online ? Promise.resolve(() => house) : Promise.reject(new Error("offline"))),
    });
    porch.look(AT_DOOR);
    await settled();
    expect(calls).toEqual(["warn Error: offline"]);
    porch.press();
    await settled();
    run(FADE + 0.1);
    expect(porch.phase).toBe("outside");
    expect(porch.text(false, false)).toBe("The door is stuck. Try again");
    run(NOTICE_TIME + 0.1);
    expect(porch.text(false, false)).toBe("Press E to go in");
    online = true;
    porch.press();
    await settled();
    run(FADE + 0.1);
    expect(porch.phase).toBe("inside");
    expect(loads).toHaveBeenCalledTimes(3);
  });

  it("stays outside when a house cannot be made", async () => {
    const { porch, run, calls } = setup({
      load: () =>
        Promise.resolve(() => {
          throw new Error("no rooms");
        }),
    });
    porch.look(AT_DOOR);
    await settled();
    porch.press();
    run(FADE + 0.1);
    expect(porch.phase).toBe("outside");
    expect(calls).toEqual(["sound", "warn Error: no rooms"]);
    expect(porch.text(false, false)).toBe("The door is stuck. Try again");
    run(FADE + 0.1);
    expect(porch.dark).toBe(0);
  });

  it("refuses the car, the airplane and the picnic in a house only", async () => {
    const { porch, run } = setup();
    porch.look(AT_DOOR);
    await settled();
    expect(porch.refuse()).toBe(false);
    porch.press();
    run(3 * FADE);
    expect(porch.refuse()).toBe(true);
    expect(porch.text(true, false)).toBe("Not in the house: go out first");
    run(NOTICE_TIME + 0.1);
    expect(porch.text(true, false)).toBe(
      "Press E to go out · step away from the door for the errand",
    );
  });
});

describe("the errands of a player in a house (REQ-065, REQ-050)", () => {
  const shop = { name: "Bäckerei Müller", visit: { x: 5, z: 6 } };
  it("is at the stop in the shop of the next stop", () => {
    expect(errandPlace(shop, { name: "Bäckerei Müller" }, { x: 1, z: 2 })).toEqual({
      mode: "walk",
      x: 5,
      z: 6,
    });
  });
  it("only lets the time pass in every other house", () => {
    const away = { mode: "fly", x: 1, z: 2 };
    expect(errandPlace(shop, { name: "Home" }, { x: 1, z: 2 })).toEqual(away);
    expect(errandPlace(shop, undefined, { x: 1, z: 2 })).toEqual(away);
    expect(errandPlace(undefined, { name: "Home" }, { x: 1, z: 2 })).toEqual(away);
  });
});
