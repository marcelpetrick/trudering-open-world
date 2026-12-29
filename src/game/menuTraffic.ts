// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: brings the red cars, the buggies and the school buses into the traffic. Their forms are made
 * after the first picture, a few milliseconds in each idle turn, so the start is not slower and no
 * picture waits. A type drives only when its form and its shaders are there; until then other cars
 * have its place. An error costs only this type.
 */
import type { Object3D } from "three";
import { bakeStreetModel } from "../car/streetModels";
import { bus } from "../car/busSpec";
import type { TakenMenu } from "../car/takenMenu";
import { BUGGY, BUS, RED_CAR } from "../cars/carShapes";
import type { MenuForms } from "../cars/menuForm";
import { GEARS, type Gear } from "../cars/streetVehicles";
import { idly } from "../guard/later";
import { longWaySteps, type LongBody, type SurfaceAt } from "../npc/longWays";
import type { PeopleScene, People } from "../npc/scene";

/** The bus on its two axles. */
export const BUS_BODY: LongBody = {
  ...{ halfLength: bus.length / 2, halfWidth: bus.width / 2 },
  ...{ front: (GEARS[BUS] as Gear).front, rear: (GEARS[BUS] as Gear).rear },
};

/** The bus comes last: its code is not in that of the start. */
const TYPES = [RED_CAR, BUGGY, BUS] as const;

export interface MenuTrafficOptions {
  readonly people: Pick<PeopleScene, "now" | "onPeople">;
  readonly page: Parameters<typeof idly>[0];
  readonly surfaceAt: SurfaceAt;
  /** Builds the shaders of a group. */
  readonly compile: (group: Object3D) => Promise<unknown>;
  /** Hears why a type does not come. */
  readonly failed: (error: unknown) => void;
  /** The models that the player gets with F; the traffic looks as they do. */
  readonly models: Pick<TakenMenu, "loadBus" | "prepare">;
}

export async function openMenuTraffic(options: MenuTrafficOptions): Promise<void> {
  const { people, page, surfaceAt, compile, failed, models } = options;
  /** It may be another one after each wait. */
  const layerNow = () => people.now;
  const ready: (readonly [
    type: number,
    forms: MenuForms,
    ways: ReadonlySet<number> | undefined,
  ])[] = [];

  async function admit(layer: People, [type, forms, ways]: (typeof ready)[number]) {
    layer.dress(type, forms);
    // Without the shaders the first picture with such a vehicle would stop the game (REQ-073).
    await compile(layer.object3d);
    layer.simulation.admit(type, ways);
  }

  // After an error in the people there is a new layer (REQ-080): it gets all that is ready.
  people.onPeople((layer) => {
    for (const one of ready) void admit(layer, one).catch(failed);
  });
  for (const type of TYPES) {
    try {
      const layer = layerNow();
      if (!layer) return;
      if (type === BUS) await models.loadBus();
      const model = await idly(page, models.prepare(type));
      const forms = await idly(page, bakeStreetModel(type, model));
      const ways =
        type === BUS ? await idly(page, longWaySteps(layer.graph, BUS_BODY, surfaceAt)) : undefined;
      const made = [type, forms, ways] as const;
      ready.push(made);
      const now = layerNow();
      if (now) await admit(now, made);
    } catch (error) {
      failed(error);
    }
  }
}
