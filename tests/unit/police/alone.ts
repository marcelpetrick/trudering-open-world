// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the police and the speed checks of a game with one player, for tests that know no second one.
import { vi } from "vitest";
import type { ChecksView, CheckNews, Motorist } from "../../../src/police/checks/checks";
import type { PoliceScene } from "../../../src/police/scene";
import type { View } from "../../../src/views/view";

type First = PoliceScene["first"];
/** The police of the city, and the case of the one player where the city has nothing of that name. */
export type PoliceOfOne = Omit<First, keyof PoliceScene> &
  Omit<PoliceScene, "films" | "watch"> & { readonly films: boolean; watch(): void };

export function policeOfOne(scene: PoliceScene): PoliceOfOne {
  const { first } = scene;
  const view = { player: first } as unknown as View;
  const own = {
    get films() {
      return scene.films(first.camera);
    },
    watch: () => {
      scene.watch(undefined, view);
    },
  };
  return new Proxy(scene, {
    get: (_, name) =>
      Reflect.get([own, scene, first].find((part) => name in part) ?? own, name) as unknown,
  }) as unknown as PoliceOfOne;
}

export const ALONE: Motorist["who"] = { notes: { show: vi.fn() } };
/** What the checks are told of one player. */
export type LoneView = Omit<ChecksView, "players"> & Omit<Motorist, "who">;
export const viewOfOne = (
  { driven, phase, eye, ...city }: LoneView,
  who: Motorist["who"] = ALONE,
): ChecksView => ({ ...city, players: [{ who, driven, phase, eye }] });
/** The same the other way round. */
export const lone = ({ players, ...city }: ChecksView): LoneView => {
  const { driven, phase, eye } = players[0] as Motorist;
  return { ...city, driven, phase, eye };
};
/** What happened to them, without the name. */
export function newsOfOne([news]: readonly CheckNews[]): Omit<CheckNews, "who"> | undefined {
  if (!news) return undefined;
  const { ticket, felled } = news;
  return { ticket, felled };
}
