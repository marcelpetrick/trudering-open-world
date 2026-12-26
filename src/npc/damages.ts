// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-082: the damage of the cars that are not in the pile-up of the traffic: parked cars and the
 * police cars of a chase. They break by the rules of crashDamage.ts, as the traffic does.
 */
import { hurt, newDamage, type CarDamage } from "./crashDamage";
import { toBodyFrame, type Body } from "./flight";
import type { Scatter } from "./looseParts";
import type { WreckHit, Wrecks } from "./wrecks";

export function createDamages(wrecks: Pick<Wrecks, "dent" | "wear">) {
  const damages = new Map<number, CarDamage>();
  return {
    /** Dents the car where it is hit and breaks what the hit breaks. Returns what falls off. */
    hit(car: { readonly id: number; readonly body: Body; readonly paint: number }, hit: WreckHit) {
      const { id, body, paint } = car;
      wrecks.dent(id, hit);
      const damage = damages.get(id) ?? newDamage();
      damages.set(id, damage);
      const [x, , z] = toBodyFrame(body, hit.x, hit.y, hit.z);
      hurt(damage, { x, z, kmh: hit.speed * 3.6 }, body);
      return { parts: wrecks.wear(id, damage), body, paint } satisfies Scatter;
    },
    /** The car is whole again, or gone. */
    forget(id: number) {
      damages.delete(id);
    },
  };
}
