// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-080: looks for a number that is not finite anywhere in a value. */

/** The path of the first broken number, such as "car.speed is NaN"; undefined when all are fine. */
export function brokenNumber(value: unknown, path = ""): string | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? undefined : `${path} is ${value}`;
  if (typeof value !== "object" || value === null) return undefined;
  const entries = value instanceof Map ? value.entries() : Object.entries(value);
  for (const [key, part] of entries as Iterable<[unknown, unknown]>) {
    const found = brokenNumber(part, path ? `${path}.${String(key)}` : String(key));
    if (found) return found;
  }
  return undefined;
}
