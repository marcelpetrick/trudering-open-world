// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-084: the texts of the dialogs in the language of now. It loads with the dialogs, not before. */
import { enMenus } from "./enMenus";
import { otherMenus, type MenuTexts } from "./language";

export const sayMenu = (): MenuTexts => otherMenus() ?? enMenus;
