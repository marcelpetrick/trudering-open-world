// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { ACTION_IDS, SEATS } from "../../../src/game/actionTable";
import { FREE_ROAM } from "../../../src/modes/rules";

it("REQ-104 one player in the open city may do everything", () => {
  const { seats, actions, ...rest } = FREE_ROAM;
  expect(rest).toEqual({
    ...{ repair: true, newCarAfterWreck: true, question: true, boostInVehicle: false },
  });
  expect([...seats]).toEqual(SEATS);
  expect([...actions]).toEqual(ACTION_IDS);
});
