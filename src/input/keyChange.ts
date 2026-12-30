// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-106: what happens when the player wants another key for an action. Pure: the answer has the new
 * choices, and the dialog (keysDialog.ts) saves them. The cases are in docs/split-screen-design.md, 5.3.
 */
import {
  PLACES,
  fixedKeys,
  mayChoose,
  meet,
  type FixedId,
  type Keys,
  type OwnKeys,
  type Place,
  type SetId,
} from "./keyTable";

export type KeyChange =
  | { readonly kind: "done"; readonly own: OwnKeys }
  /** The browser or the system keeps the key. */
  | { readonly kind: "browser" }
  /** The key always does this. */
  | { readonly kind: "fixed"; readonly id: FixedId }
  /** Other actions have the key. After a swap they have the old one. */
  | { readonly kind: "taken"; readonly by: readonly Place[]; readonly own: OwnKeys }
  /** The same, but the old key would then clash with these actions. */
  | { readonly kind: "blocked"; readonly by: readonly Place[]; readonly others: readonly Place[] };

const same = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((code, at) => code === other[at]);

/** The choices with new keys for one action; the standard keys are no choice. */
function put(own: OwnKeys, { set, id, standard }: Place, codes: readonly string[]): OwnKeys {
  const rest = Object.fromEntries(Object.entries(own[set] ?? {}).filter(([one]) => one !== id));
  return { ...own, [set]: same(codes, standard) ? rest : { ...rest, [id]: codes } };
}

/** Gives the action these keys and no others: one that the player pressed, or the standard keys. */
export function changeKeys(keys: Keys, place: Place, codes: readonly string[]): KeyChange {
  for (const code of codes) {
    const id = fixedKeys(place.set).get(code);
    if (id) return { kind: "fixed", id };
    if (!mayChoose(code)) return { kind: "browser" };
  }
  const has = (one: Place, some: readonly string[]) =>
    meet(one, place) && keys.at(one).some((code) => some.includes(code));
  const by = PLACES.filter((one) => has(one, codes));
  const own = put(keys.own, place, codes);
  if (by.length === 0) return { kind: "done", own };
  // Several actions can have the standard keys, and one old key is not enough for them.
  if (same(codes, place.standard)) {
    const back = giveBack(own, [place]);
    // Also those whose keys change only because of the first ones: the player says yes to all of it.
    const all = PLACES.filter((one) => by.includes(one) || back.lost.includes(one));
    return { kind: "taken", by: all, own: back.own };
  }

  // Each of them gets an old key in the place of the one that it gives away.
  const old = keys.at(place).filter((code) => !codes.includes(code));
  const swapped = by.map((one) => {
    const left = [...old];
    const next = keys
      .at(one)
      .flatMap((code) => (codes.includes(code) ? left.splice(0, 1) : [code]));
    return { one, next };
  });
  const others = PLACES.filter(
    (third) =>
      third !== place &&
      !by.includes(third) &&
      swapped.some(
        ({ one, next }) =>
          meet(one, third) &&
          keys.at(third).some((code) => old.includes(code) && next.includes(code)),
      ),
  );
  if (others.length > 0) return { kind: "blocked", by, others };
  return {
    ...{ kind: "taken", by },
    own: swapped.reduce((sum, { one, next }) => put(sum, one, next), own),
  };
}

/**
 * Some actions have their standard keys again. Another one that has such a key as its choice gives it back
 * and gets its own standard keys, which can take a key from the next one. `lost` are all of these.
 */
function giveBack(own: OwnKeys, back: readonly Place[]) {
  let next = own;
  const lost: Place[] = [];
  const standard = [...back];
  const clashes = (one: Place) =>
    next[one.set]?.[one.id]?.some((code) =>
      standard.some((place) => meet(place, one) && place.standard.includes(code)),
    );
  // Each round takes one choice away, so it ends.
  for (let one = PLACES.find(clashes); one; one = PLACES.find(clashes)) {
    next = put(next, one, one.standard);
    standard.push(one);
    lost.push(one);
  }
  return { own: next, lost };
}

/** The standard keys for one set, and the actions of the rival whose keys go back with it (`lost`). */
export const standardSet = (own: OwnKeys, set: SetId) =>
  giveBack(
    { ...own, [set]: {} },
    PLACES.filter((place) => place.set === set),
  );

/** True when the player chose this action's keys, or when it lost one. */
export const isOwn = (keys: Keys, place: Place) => !same(keys.at(place), place.standard);
