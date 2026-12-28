// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-090: people board at a full stop, ride along and get off at the next other stop.
import { describe, expect, it } from "vitest";
import { createRng } from "../../../src/rng";
import {
  newService,
  SERVICE,
  stepService,
  type Passenger,
  type Service,
  type ServiceEvent,
  type ServiceView,
} from "../../../src/riders/service";

const people = (...ids: number[]): Passenger[] => ids.map((id) => ({ id, look: id * 10 }));

/** The bus stands at stop 1 with free doors, and nobody waits. */
const standing: ServiceView = {
  speed: 0,
  driven: true,
  stop: 1,
  wayOut: true,
  left: false,
  waiting: [],
  arrived: new Set(),
  usable: [true, true],
};
/** People wait at stop 1, and each is at the door at once. */
const crowd = (...ids: number[]): ServiceView => ({
  ...standing,
  waiting: people(...ids),
  arrived: new Set(ids),
});
/** On the way between the stops. */
const road: ServiceView = { ...standing, speed: 8, stop: undefined, left: true };

type Logged = ServiceEvent & { readonly step: number };

/** Steps of 1/60 s. Who gets on waits no longer. */
function play(seconds: number, view: ServiceView, from: Service = newService()) {
  let service = from;
  let { waiting } = view;
  const events: Logged[] = [];
  const stages: string[] = [];
  for (let step = 1; step <= Math.round(seconds * 60); step++) {
    const next = stepService(service, { ...view, waiting });
    ({ service } = next);
    events.push(...next.events.map((event) => ({ ...event, step })));
    const gone = new Set(
      next.events.flatMap((event) => ("rider" in event ? [event.rider.id] : [])),
    );
    waiting = waiting.filter(({ id }) => !gone.has(id));
    if (stages.at(-1) !== service.stage) stages.push(service.stage);
  }
  return { service, events, stages, waiting };
}
const names = (events: readonly ServiceEvent[]) =>
  events.map((event) => ("rider" in event ? `${event.type} ${event.rider.id}` : event.type));
const aboard = ({ aboard: riders }: Service) => riders.map(({ id }) => id);
/** The bus on the road with these riders, who boarded at stop `from`. */
const riding = (from: number, ...ids: number[]): Service => {
  const { service } = play(30, { ...crowd(...ids), stop: from });
  return play(1, road, service).service;
};

describe("a full stop (REQ-090)", () => {
  it("lets the people in who wait there, one after the other, and shuts the doors", () => {
    const { service, events, stages, waiting } = play(20, crowd(1, 2, 3));
    expect(names(events)).toEqual(["open", "on 1", "on 2", "on 3", "close"]);
    expect(stages).toEqual([
      ...["driving", "opening", "out", "pause", "boarding", "closing", "served"],
    ]);
    expect(service.aboard).toEqual([
      { id: 1, look: 10, from: 1 },
      { id: 2, look: 20, from: 1 },
      { id: 3, look: 30, from: 1 },
    ]);
    expect(waiting).toEqual([]);
    expect(service.doors).toBe(0);
  });

  it("is 0.5 s at less than 0.05 m/s, forwards or backwards", () => {
    expect(play(29 / 60, crowd(1)).service.stage).toBe("driving");
    expect(play(30 / 60, crowd(1)).service.stage).toBe("opening");
    for (const speed of [0.049, -0.049])
      expect(play(1, { ...crowd(1), speed }).service.stage).toBe("opening");
    for (const speed of [0.05, -0.05, 0.06, 8])
      expect(play(5, { ...crowd(1), speed }).events).toEqual([]);
  });

  it("starts again when the bus rolls on in between", () => {
    const first = play(29 / 60, crowd(1)).service;
    const rolled = play(1 / 60, { ...crowd(1), speed: 0.1 }, first).service;
    expect(play(29 / 60, crowd(1), rolled).service.stage).toBe("driving");
    expect(play(30 / 60, crowd(1), rolled).service.stage).toBe("opening");
  });

  it("needs a zone and somebody at the wheel", () => {
    expect(play(5, { ...crowd(1), stop: undefined }).events).toEqual([]);
    expect(play(5, { ...crowd(1), driven: false }).events).toEqual([]);
  });

  it("keeps the doors shut when there is nobody to serve", () => {
    expect(play(5, standing).events).toEqual([]);
    expect(play(30, standing, riding(1, 4)).events).toEqual([]);
  });
});

describe("riding along (REQ-090)", () => {
  it("lets nobody off while the bus passes a stop or stands between two", () => {
    const full = riding(1, 1, 2);
    const passed = play(3, { ...standing, stop: 2, speed: 8 }, full);
    expect(passed.events).toEqual([]);
    const between = play(60, { ...standing, stop: undefined }, passed.service);
    expect(between.events).toEqual([]);
    expect(aboard(between.service)).toEqual([1, 2]);
  });

  it("ends at the next other stop, also where nobody waits", () => {
    const { service, events } = play(20, { ...standing, stop: 2 }, riding(1, 1, 2, 3));
    expect(names(events)).toEqual(["open", "off 1", "off 2", "off 3", "close"]);
    expect(service.aboard).toEqual([]);
    expect(service.stage).toBe("served");
  });

  it("uses both doors to get off and one to get on", () => {
    const { events } = play(30, { ...crowd(7, 8), stop: 2 }, riding(1, 1, 2, 3));
    const doors = events.flatMap((event) =>
      "rider" in event ? [[event.type, event.rider.id, event.door]] : [],
    );
    expect(doors).toEqual([
      ["off", 1, 0],
      ["off", 2, 1],
      ["off", 3, 0],
      ["on", 7, 0],
      ["on", 8, 0],
    ]);
  });

  it("lets the riders off first and boards 0.5 s after the last one is out", () => {
    const { events, service } = play(30, { ...crowd(7, 8), stop: 2 }, riding(1, 1, 2, 3));
    expect(names(events)).toEqual([
      ...["open", "off 1", "off 2", "off 3", "on 7", "on 8", "close"],
    ]);
    const step = (name: string) => events[names(events).indexOf(name)]?.step ?? NaN;
    // 0.8 s for each person at a door, then the pause of 0.5 s.
    expect(step("off 3") - step("off 1")).toBe(48);
    expect(step("on 7") - step("off 3")).toBeGreaterThanOrEqual(48 + 30);
    expect(step("on 7") - step("off 3")).toBeLessThanOrEqual(48 + 33);
    expect(step("on 8") - step("on 7")).toBe(48);
    expect(aboard(service)).toEqual([7, 8]);
  });

  it("goes on past the stop where somebody got on, also in a later visit", () => {
    const mixed = play(30, { ...crowd(7), stop: 2 }, riding(1, 1)).service;
    const away = play(1, road, mixed).service;
    const again = play(30, { ...crowd(8), stop: 2 }, away);
    expect(names(again.events)).toEqual(["open", "on 8", "close"]);
    expect(aboard(again.service)).toEqual([7, 8]);
  });
});

describe("a stop without a way back to the paths (REQ-090)", () => {
  it("opens no door: nobody gets off, and nobody gets on", () => {
    const shut = { ...crowd(7, 8), stop: 2, wayOut: false };
    const { service, events, stages, waiting } = play(30, shut, riding(1, 1, 2, 3));
    expect(events).toEqual([]);
    expect(stages).toEqual(["driving"]);
    expect(aboard(service)).toEqual([1, 2, 3]);
    expect(waiting.map(({ id }) => id)).toEqual([7, 8]);
    // They ride on to the next stop that has a way, and it is no visit in between.
    const next = play(30, { ...standing, stop: 3 }, play(1, road, service).service);
    expect(names(next.events)).toEqual(["open", "off 1", "off 2", "off 3", "close"]);
    expect(next.service.visit).toBe(service.visit + 1);
  });
});

describe("one visit (REQ-090)", () => {
  it("opens the doors once, however long the bus stays and whoever comes", () => {
    const { service } = play(20, crowd(1, 2));
    const later = play(600, crowd(3, 4), service);
    expect(later.events).toEqual([]);
    expect(aboard(later.service)).toEqual([1, 2]);
  });

  it("goes on when the bus rolls a metre and stops again; it ends outside the zone", () => {
    const served = play(20, crowd(1)).service;
    const rolled = play(1, { ...crowd(2), speed: 1 }, served).service;
    const again = play(20, crowd(2), rolled);
    expect(again.events).toEqual([]);
    const left = play(1 / 60, road, again.service).service;
    expect(left.stage).toBe("driving");
    const next = play(20, crowd(2), left);
    expect(names(next.events)).toEqual(["open", "on 2", "close"]);
    expect(next.service.visit).toBe(served.visit + 1);
  });

  it("takes nobody through a door twice, with any driving", () => {
    // Expectations in each of the many steps take minutes, so the worst case is kept for the end.
    let fullest = 0;
    let twice = 0;
    let wrongStop = 0;
    let noWay = 0;
    let lost = 0;
    for (let seed = 0; seed < 1000; seed++) {
      const rng = createRng(seed);
      let service = newService();
      // Everybody who is not aboard waits at every stop, so only the rules keep them apart.
      let waiting = people(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15);
      const doors = new Map<string, number>();
      for (let leg = 0; leg < 6; leg++) {
        const stands = rng.next() < 0.7;
        const stop = rng.next() < 0.8 ? rng.int(4) : undefined;
        const view: ServiceView = {
          speed: stands ? 0 : rng.range(-1, 9),
          driven: rng.next() < 0.9,
          stop,
          // No way leads from stop 3 to the paths.
          wayOut: stop !== 3,
          left: rng.next() < 0.3,
          waiting,
          arrived: new Set(waiting.filter(() => rng.next() < 0.8).map(({ id }) => id)),
          usable: [rng.next() < 0.8, rng.next() < 0.8],
        };
        for (let step = rng.int(600); step > 0; step--) {
          const next = stepService(service, { ...view, waiting });
          for (const event of next.events) {
            if (!("rider" in event)) continue;
            const { rider, type } = event;
            const key = `${next.service.visit} ${rider.id}`;
            doors.set(key, (doors.get(key) ?? 0) + 1);
            waiting =
              type === "off" ? [...waiting, rider] : waiting.filter(({ id }) => id !== rider.id);
            if (type === "off" && rider.from === next.service.stop) wrongStop += 1;
            if (next.service.stop === 3) noWay += 1;
          }
          ({ service } = next);
          fullest = Math.max(fullest, service.aboard.length);
          if (service.aboard.length + waiting.length !== 15) lost += 1;
        }
      }
      twice += [...doors.values()].filter((count) => count > 1).length;
    }
    expect({ fullest, twice, wrongStop, noWay, lost }).toEqual({
      ...{ fullest: SERVICE.seats, twice: 0, wrongStop: 0, noWay: 0, lost: 0 },
    });
  }, 60_000);
});

describe("the limits of a stop (REQ-090)", () => {
  it("leaves those waiting who find no seat", () => {
    const ids = Array.from({ length: 14 }, (_, i) => i + 1);
    const { service, waiting, stages } = play(60, crowd(...ids));
    expect(aboard(service)).toEqual(ids.slice(0, 12));
    expect(waiting.map(({ id }) => id)).toEqual([13, 14]);
    expect(stages.at(-1)).toBe("served");
    // With all seats taken by people from here there is nothing to do.
    const away = play(1, road, service).service;
    expect(play(10, crowd(13, 14), away).events).toEqual([]);
  });

  it("waits for people on their way to the door, but not for ever", () => {
    const slow = { ...crowd(1, 2), arrived: new Set([2]) };
    const { events, service } = play(60, slow);
    expect(names(events)).toEqual(["open", "on 2", "close"]);
    const [, on, close] = events.map(({ step }) => step) as [number, number, number];
    expect(close - on).toBe(SERVICE.patience * 60);
    expect(aboard(service)).toEqual([2]);
  });

  it("serves both ways through the door that is free", () => {
    const only = (door: 0 | 1): ServiceView => ({
      ...crowd(7),
      stop: 2,
      usable: [door === 0, door === 1],
    });
    for (const door of [0, 1] as const) {
      const { events } = play(30, only(door), riding(1, 1, 2));
      expect(names(events)).toEqual(["open", "off 1", "off 2", "on 7", "close"]);
      for (const event of events) if ("rider" in event) expect(event.door).toBe(door);
    }
  });

  it("does not open when both doors are blocked", () => {
    const { events } = play(10, { ...crowd(1), stop: 2, usable: [false, false] }, riding(1, 9));
    expect(events).toEqual([]);
  });
});

describe("driving off early (REQ-090)", () => {
  /** The step after which the stage begins, with everybody at the door. */
  const until = (stage: string, view: ServiceView, from: Service) => {
    let service = from;
    for (let i = 0; service.stage !== stage; i++) {
      if (i > 3600) throw new Error(`never ${stage}`);
      ({ service } = stepService(service, view));
    }
    return service;
  };

  it.each(["opening", "out", "pause", "boarding"])(
    "shuts the doors in 0.3 s from the state %s; the riders stay",
    (stage) => {
      const from = riding(1, 1, 2, 3, 4, 5);
      const nobody = { ...crowd(8, 9), stop: 2, arrived: new Set<number>() };
      const before = until(stage, nobody, from);
      const off = play(1, { ...nobody, speed: 0.31 }, before);
      expect(names(off.events)).toEqual(["close"]);
      expect(aboard(off.service)).toEqual(aboard(before));
      expect(off.service.stage).toBe("served");
      expect(off.events[0]?.step).toBe(1);
      const shut = play(20 / 60, { ...nobody, speed: 0.31 }, before).service;
      expect(shut.stage).toBe("served");
    },
  );

  it("does not begin below 0.3 m/s", () => {
    const out = until("out", { ...standing, stop: 2 }, riding(1, 1, 2, 3));
    const { events } = play(10, { ...standing, stop: 2, speed: 0.3 }, out);
    expect(names(events)).toEqual(["off 1", "off 2", "off 3", "close"]);
  });

  it("takes along who is at the door, while there are seats", () => {
    const view = crowd(1, 2, 3);
    const boarding = until("boarding", view, newService());
    const two = { ...view, arrived: new Set([1, 3]), speed: 2 };
    const { events, waiting } = play(1, two, boarding);
    expect(names(events)).toEqual(["on 1", "on 3", "close"]);
    expect(waiting.map(({ id }) => id)).toEqual([2]);
    const eleven = Array.from({ length: 11 }, (_, i) => i + 11);
    const nearly = until("boarding", { ...view, stop: 1 }, riding(1, ...eleven));
    expect(names(play(1, two, nearly).events)).toEqual(["on 1", "close"]);
  });

  it("is also what happens when nobody is at the wheel, or the bus is suddenly elsewhere", () => {
    const boarding = until("boarding", crowd(1, 2), newService());
    const nobody = new Set<number>();
    const alone = play(5, { ...crowd(1, 2), arrived: nobody, driven: false }, boarding);
    expect(names(alone.events)).toEqual(["close"]);
    const far = play(5, { ...crowd(1, 2), arrived: nobody, stop: undefined, left: true }, boarding);
    expect(names(far.events)).toEqual(["close"]);
    expect(far.service.stage).toBe("driving");
  });
});

describe("a visit that was cut short (REQ-090, CR-13.3)", () => {
  /** Riders 1 to 3 get off at stop 2 where 8 and 9 wait, and after the first ones the bus goes. */
  const here = { ...crowd(8, 9), stop: 2 };
  const cutBy = (changes: Partial<ServiceView>) => {
    const some = play(1.4, here, riding(1, 1, 2, 3));
    expect(names(some.events)).toEqual(["open", "off 1", "off 2"]);
    const cut = play(1, { ...here, arrived: new Set(), ...changes }, some.service);
    expect(names(cut.events)).toEqual(["close"]);
    expect(cut.service).toMatchObject({ stage: "served", cut: true });
    return cut.service;
  };

  it.each([
    ["the bus rolls on a little", { speed: 0.5 }],
    ["the driver gets out and in again", { driven: false }],
  ])("goes on at the next full stop when %s", (_, changes) => {
    const cut = cutBy(changes);
    // As at the first time after 0.5 s, and nobody who has passed a door passes one again.
    const all = { ...here, waiting: people(1, 2, 8, 9), arrived: new Set([1, 2, 8, 9]) };
    expect(play(29 / 60, all, cut).events).toEqual([]);
    const { events, service } = play(20, all, cut);
    expect(names(events)).toEqual(["open", "off 3", "on 8", "on 9", "close"]);
    expect(service).toMatchObject({ stage: "served", cut: false, visit: cut.visit });
    expect(play(60, crowd(10), service).events).toEqual([]);
  });

  it("counts the time of the full stop from the last roll", () => {
    const some = play(29 / 60, here, cutBy({ speed: 0.5 })).service;
    const rolled = play(1 / 60, { ...here, speed: 0.1 }, some).service;
    expect(play(29 / 60, here, rolled).events).toEqual([]);
    expect(names(play(30 / 60, here, rolled).events)).toEqual(["open"]);
  });

  it.each([
    ["nobody is left to serve", { waiting: [] }, [8]],
    ["both doors are blocked", { usable: [false, false] as const }, [3]],
    ["no way leads to the paths", { wayOut: false }, [3]],
  ])("does not go on while %s", (_, changes, riders) => {
    const cut = cutBy({ speed: 0.5 });
    const left = riders.map((id) => ({ id, look: id * 10, from: id === 3 ? 1 : 2 }));
    expect(play(10, { ...here, ...changes }, { ...cut, aboard: left }).events).toEqual([]);
  });

  it("ends when the bus has left the stop", () => {
    const left = play(1 / 60, { ...road, left: true }, cutBy({ speed: 0.5 })).service;
    expect(left).toMatchObject({ stage: "driving", cut: false });
  });
});

describe("the doors (REQ-090)", () => {
  it("open and shut in 0.8 s and never jump", () => {
    let service = newService();
    const seen: { stage: string; doors: number }[] = [];
    const view = crowd(1);
    for (let i = 0; i < 600; i++) {
      ({ service } = stepService(service, service.aboard.length > 0 ? standing : view));
      seen.push({ stage: service.stage, doors: service.doors });
    }
    expect(seen.filter(({ stage }) => stage === "opening")).toHaveLength(48);
    expect(seen.filter(({ stage }) => stage === "closing")).toHaveLength(48);
    const moves = seen.map(({ doors }, i) => Math.abs(doors - (seen[i - 1]?.doors ?? 0)));
    expect(Math.max(...moves)).toBeCloseTo(1 / 48, 9);
    expect(Math.max(...seen.map(({ doors }) => doors))).toBe(1);
    expect(seen.at(-1)).toEqual({ stage: "served", doors: 0 });
  });
});
