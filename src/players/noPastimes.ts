// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: a player who has no cats, picnic, pogo stick or airplane: they walk from the first step on.
 * Only a mode with a second player needs it, so it does not belong to the code of the start.
 */
import { IDLE_PICNIC, picnicMotion } from "../picnic/state";
import type { Pastimes } from "./pastimes";

const nothing = () => undefined;
export const NO_PASTIMES: Pastimes = {
  ...{ show: nothing, stand: nothing, leavePogo: nothing, bounce: nothing, glide: () => false },
  ...{ landing: false, picnicSteps: 0, tea: picnicMotion(IDLE_PICNIC) },
};
