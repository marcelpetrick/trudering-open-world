// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073, REQ-079: what loads beside the world and is no part of it.
import { expect, it, vi } from "vitest";
import { loadBeside } from "../../src/loadBeside";
import { createContactShade } from "../../src/look/contact";
import { createPicnicModel } from "../../src/picnic/model";
import { createSquad } from "../../src/police/squad";

it("brings the picnic and the police cars, and the contact shade only on high quality", async () => {
  const missing = vi.fn();
  const [high, low] = [await loadBeside("high", missing), await loadBeside("low", missing)];
  expect(high.shade?.createContactShade).toBe(createContactShade);
  expect(low.shade).toBeUndefined();
  expect([high, low].map(({ createPicnic }) => createPicnic)).toEqual([
    createPicnicModel,
    createPicnicModel,
  ]);
  expect([high, low].map(({ squadCode }) => squadCode.now?.createSquad)).toEqual([
    createSquad,
    createSquad,
  ]);
  expect(missing).not.toHaveBeenCalled();
});
