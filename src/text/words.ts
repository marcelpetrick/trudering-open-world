// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: numbers and plurals as each language writes them. The rules come from the browser, so no
 * table of them is here.
 */
const LOCALES = { en: "en-GB", hr: "hr", zh: "zh-Hans", de: "de" } as const;
export type Language = keyof typeof LOCALES;

/** One text for each plural form that the language has; "#" stands for the number. */
export interface Forms {
  readonly en: Readonly<Record<"one" | "other", string>>;
  readonly de: Readonly<Record<"one" | "other", string>>;
  readonly hr: Readonly<Record<"one" | "few" | "other", string>>;
  readonly zh: Readonly<Record<"other", string>>;
}

export function words<L extends Language>(language: L) {
  const locale = LOCALES[language];
  const rules = new Intl.PluralRules(locale);
  const formats = new Map<number, Intl.NumberFormat>();

  /** The number with exactly so many digits after the point, and nothing between the thousands. */
  const num = (value: number, digits = Number.isInteger(value) ? 0 : 1): string => {
    let format = formats.get(digits);
    if (!format) {
      const exact = { minimumFractionDigits: digits, maximumFractionDigits: digits };
      format = new Intl.NumberFormat(locale, { ...exact, useGrouping: false });
      formats.set(digits, format);
    }
    return format.format(value);
  };
  /** The text for so many of something. */
  const plural = (count: number, forms: Forms[L]): string => {
    // The type of `forms` has every form that the rules of this language give.
    const form = (forms as Readonly<Record<string, string>>)[rules.select(count)] as string;
    return form.replaceAll("#", () => num(count));
  };
  /** "4, 25 and 50" */
  const list = (parts: readonly string[]) => new Intl.ListFormat(locale).format(parts);
  return { locale, num, plural, list };
}
export type Words = Pick<ReturnType<typeof words>, "locale" | "num">;
