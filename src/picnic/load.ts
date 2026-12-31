// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-035, REQ-073: the model of the picnic is not in the code of the start. It loads beside the world,
 * which takes much longer, so it is in the scene before the first picture, and its shaders with it. When
 * it does not load, the player and the cats sit in the grass.
 */
import { Object3D } from "three";
import { optional } from "../guard/files";
import type { createPicnicModel } from "./model";

type Update = ReturnType<typeof createPicnicModel>["update"];
export interface PicnicModel {
  readonly group: Object3D;
  readonly blanket: Object3D;
  readonly basket: Object3D;
  readonly teapot: Object3D;
  readonly cups: readonly Object3D[];
  readonly update: (...now: Parameters<Update>) => void;
}

/** A picnic without a blanket and without tea. */
export const barePicnic = (): PicnicModel => ({
  ...{ group: new Object3D(), blanket: new Object3D(), basket: new Object3D() },
  ...{ teapot: new Object3D(), cups: [], update: () => undefined },
});

/** How to build the model. The start does that where the other models come. */
export const loadPicnic = (
  missing: (text: string) => void,
  load: () => Promise<{ readonly createPicnicModel: () => PicnicModel }> = () => import("./model"),
): Promise<() => PicnicModel> =>
  optional("The picnic", async () => (await load()).createPicnicModel, barePicnic, missing);
