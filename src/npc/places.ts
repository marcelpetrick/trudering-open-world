// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * How many people the picture has room for (REQ-026): the only number for the people and their
 * speech bubbles. Free places take memory once and no time per frame (uploadSlots.ts, REQ-073).
 */
import { MAX_WRECKS } from "../cars/pileup";

/** The largest crowd: three times the people of high quality in 0.30. */
export const MOST_PEOPLE = 600;
/** People who wait, board and leave at bus stops. None yet: their places are ready (REQ-026). */
export const MOST_GUESTS = 90;
/** The crowd, a driver for each hit car (REQ-068) and the guests. */
export const PERSON_PLACES = MOST_PEOPLE + MAX_WRECKS + MOST_GUESTS;
