// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-106: a new key for an action: free, taken, refused, and back to the standard.
import { describe, expect, it } from "vitest";
import { changeKeys, isOwn, standardSet } from "../../../src/input/keyChange";
import {
  PLACES,
  STANDARD_KEYS,
  createKeys,
  meet,
  placesOf,
  type OwnId,
  type OwnKeys,
  type Place,
  type SetId,
} from "../../../src/input/keyTable";

const place = (set: SetId, id: OwnId) =>
  PLACES.find((one) => one.set === set && one.id === id) as Place;
const press = (set: SetId, id: OwnId, code: string, own: OwnKeys = {}) =>
  changeKeys(createKeys(own), place(set, id), [code]);
/** The swap that the dialog offers, or an error. */
function swapped(answer: ReturnType<typeof press>) {
  if (answer.kind !== "taken") throw new Error(answer.kind);
  return { by: answer.by.map(({ set, id }) => `${set} ${id}`), own: answer.own };
}

describe("a new key (REQ-106)", () => {
  it("replaces the old ones of the action, when nobody has it", () => {
    expect(press("alone", "enter", "KeyK")).toEqual({
      ...{ kind: "done", own: { alone: { enter: ["KeyK"] } } },
    });
    const own = { alone: { honk: ["KeyK"] }, red: { use: ["KeyK"] } };
    expect(press("alone", "honk", "Digit1", own)).toEqual({
      ...{ kind: "done", own: { alone: { honk: ["Digit1"] }, red: { use: ["KeyK"] } } },
    });
  });

  it("is no choice when it is the standard key", () => {
    expect(press("alone", "honk", "KeyB", { alone: { honk: ["KeyK"] } })).toEqual({
      ...{ kind: "done", own: { alone: {} } },
    });
    // One of the two standard keys is a choice.
    expect(press("alone", "forward", "KeyW")).toEqual({
      ...{ kind: "done", own: { alone: { forward: ["KeyW"] } } },
    });
  });

  it("may be the key of an action that never meets this one", () => {
    // The jump on the pogo stick, and the tank gun.
    expect(press("alone", "jump", "KeyT")).toMatchObject({ kind: "done" });
    // A tap of a key that is held for something else.
    expect(press("alone", "call", "KeyD")).toMatchObject({ kind: "done" });
    expect(press("alone", "honk", "Slash")).toMatchObject({ kind: "done" });
  });

  it("is refused when the browser keeps it, or when it always does something", () => {
    for (const code of ["F5", "Tab", "AltLeft", "ControlRight", ""])
      expect(press("blue", "boost", code)).toEqual({ kind: "browser" });
    expect(press("alone", "honk", "KeyH")).toEqual({ kind: "fixed", id: "help" });
    expect(press("alone", "honk", "Escape")).toEqual({ kind: "fixed", id: "close" });
    expect(press("red", "boost", "Escape")).toEqual({ kind: "fixed", id: "pause" });
    expect(press("red", "boost", "KeyU")).toEqual({ kind: "fixed", id: "sound" });
    expect(press("red", "boost", "KeyH")).toMatchObject({ kind: "done" });
  });
});

describe("a key that is taken (REQ-106)", () => {
  it("can be swapped: the other action gets the old one in its place", () => {
    expect(swapped(press("alone", "forward", "KeyS"))).toEqual({
      by: ["alone back"],
      own: { alone: { forward: ["KeyS"], back: ["KeyW", "ArrowDown"] } },
    });
  });

  it("can be that of the other racer", () => {
    expect(swapped(press("red", "boost", "Slash"))).toEqual({
      ...{ by: ["blue boost"], own: { red: { boost: ["Slash"] }, blue: { boost: ["KeyQ"] } } },
    });
  });

  it("can belong to several actions, which then share the old one", () => {
    expect(swapped(press("alone", "picnic", "Space", { alone: { climb: ["KeyK"] } })).by).toEqual([
      "alone jump",
    ]);
    const { by, own } = swapped(press("alone", "honk", "KeyT"));
    expect(by).toEqual(["alone fire", "alone drop"]);
    expect(own).toEqual({ alone: { honk: ["KeyT"], fire: ["KeyB"], drop: ["KeyB"] } });
  });

  it("leaves the other action without a key when there is no old one", () => {
    expect(swapped(press("alone", "picnic", "KeyJ", { alone: { picnic: [] } })).own).toEqual({
      ...{ alone: { picnic: ["KeyJ"], pogo: [] } },
    });
  });

  it("is refused when the old key would clash with a third action", () => {
    // The horn is also in the airplane and on the pogo stick, where Space does something else.
    expect(press("alone", "handbrake", "KeyB")).toEqual({
      ...{ kind: "blocked", by: [place("alone", "honk")] },
      others: [place("alone", "jump"), place("alone", "climb")],
    });
  });

  it("never leaves two actions with one key that meet, whatever the player presses", () => {
    const codes = ["KeyS", "Space", "ShiftLeft", "Enter", "KeyT", "KeyC", "Slash", "ArrowUp"];
    const pairs = PLACES.flatMap((one) =>
      PLACES.filter((other) => meet(one, other)).map((other) => [one, other] as const),
    );
    let swaps = 0;
    for (const one of PLACES)
      for (const code of codes) {
        const answer = changeKeys(STANDARD_KEYS, one, [code]);
        if (!("own" in answer)) continue;
        const keys = createKeys(answer.own);
        expect(keys.at(one)).toEqual([code]);
        // Nothing was taken away to keep the peace: each choice is there as it was made.
        expect(PLACES.map(keys.at)).toEqual(
          PLACES.map((other) => answer.own[other.set]?.[other.id] ?? other.standard),
        );
        const clashes = pairs.filter(([a, b]) =>
          keys.at(a).some((key) => keys.at(b).includes(key)),
        );
        expect(clashes).toEqual([]);
        if (answer.kind === "taken") swaps++;
      }
    expect(swaps).toBeGreaterThan(20);
  });
});

describe("back to the standard keys (REQ-106)", () => {
  it("for one action, also when another one has them by now", () => {
    const { own } = swapped(press("alone", "honk", "KeyF"));
    const keys = createKeys(own);
    expect(keys.keysOf("alone", "enter")).toEqual(["KeyB", "Enter", "NumpadEnter"]);
    expect([isOwn(keys, place("alone", "honk")), isOwn(keys, place("alone", "use"))]).toEqual([
      ...[true, false],
    ]);
    const honk = place("alone", "honk");
    const answer = changeKeys(keys, honk, honk.standard);
    expect(swapped(answer)).toEqual({ by: ["alone enter"], own: { alone: {} } });
  });

  it("for one action whose standard keys two others have: both keep a key", () => {
    const forward = place("alone", "forward");
    const own = { forward: ["Semicolon"], lookBack: ["KeyW"], repair: ["ArrowUp"] };
    const answer = changeKeys(createKeys({ alone: own }), forward, forward.standard);
    // They do not get one old key together: each one has its own standard key again.
    expect(swapped(answer)).toEqual({ by: ["alone lookBack", "alone repair"], own: { alone: {} } });
  });

  it("for one action, and names also the rival whose key changes only because of the first one", () => {
    const own = { red: { boost: ["KeyJ"], fire: ["KeyQ"] }, blue: { handbrake: ["KeyT"] } };
    const boost = place("red", "boost");
    const answer = changeKeys(createKeys(own), boost, boost.standard);
    expect(swapped(answer)).toEqual({
      ...{ by: ["red fire", "blue handbrake"], own: { red: {}, blue: {} } },
    });
  });

  it("for one action, and a key that the player gave to a third one stays there", () => {
    // Fire has the standard key of the horn, and the horn lost it: that is no matter of the way ahead.
    const keys = createKeys({ alone: { fire: ["KeyB"], forward: ["Semicolon"] } });
    const forward = place("alone", "forward");
    expect(changeKeys(keys, forward, forward.standard)).toEqual({
      ...{ kind: "done", own: { alone: { fire: ["KeyB"] } } },
    });
  });

  it("for one set, and the rival gives back what belongs to it", () => {
    const { own } = swapped(press("red", "boost", "Slash", { alone: { honk: ["KeyK"] } }));
    const { own: red, lost } = standardSet(
      { ...own, blue: { ...own.blue, use: ["Digit1"] } },
      "red",
    );
    expect(lost).toEqual([place("blue", "boost")]);
    expect(createKeys(red).keysOf("red", "boost")).toEqual(["KeyQ"]);
    expect(createKeys(red).keysOf("blue", "boost")).toEqual(["Slash"]);
    expect(red).toEqual({ alone: { honk: ["KeyK"] }, red: {}, blue: { use: ["Digit1"] } });
    expect(standardSet(red, "alone")).toEqual({
      ...{ own: { alone: {}, red: {}, blue: { use: ["Digit1"] } }, lost: [] },
    });
    for (const one of placesOf("red")) expect(createKeys(red).at(one)).toEqual(one.standard);
  });

  it("for one set, also when a key goes from one action of the rival to the next", () => {
    const first = swapped(press("blue", "handbrake", "Slash")).own;
    const { own } = swapped(press("blue", "boost", "KeyW", first));
    const keys = createKeys(standardSet(own, "red").own);
    for (const one of PLACES) expect(keys.at(one)).toEqual(one.standard);
  });
});
