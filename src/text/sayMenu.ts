// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: the texts of the dialogs in the language of now, with the keys of now in them (REQ-106). It
 * loads with the dialogs, not before.
 */
import { enMenus } from "./enMenus";
import { onLanguage, otherMenus, withKeys, type MenuTexts } from "./language";

let filled: MenuTexts | undefined;
onLanguage(() => (filled = undefined));

export const sayMenu = (): MenuTexts => (filled ??= withKeys(otherMenus() ?? enMenus));
