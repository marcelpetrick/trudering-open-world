// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-106: a text names a key by its action, as in "Press {use} to go in". Here the names of the keys of
 * now go into the texts; `say()` and `sayMenu()` give the filled ones.
 */
export function fillKeys<T>(texts: T, name: (id: string) => string | undefined): T {
  const fill = (part: unknown): unknown => {
    if (typeof part === "string")
      return part.replace(/\{(\w+)\}/g, (whole, id: string) => name(id) ?? whole);
    if (typeof part === "function")
      return (values: unknown) => fill((part as (values: unknown) => string)(values));
    if (Array.isArray(part)) return part.map(fill);
    return Object.fromEntries(
      Object.entries(part as object).map(([key, value]) => [key, fill(value)]),
    );
  };
  return fill(texts) as T;
}
