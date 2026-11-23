import { zh } from "./zh";

/**
 * Two languages: Mongolian (the source text written in the code) and Chinese.
 *
 * The Mongolian string itself is the lookup key: `t("Хаах")` returns "关闭" in Chinese and the string unchanged in
 * Mongolian. A key missing from the Chinese dictionary falls back to Mongolian, so untranslated text never breaks.
 * `{name}` placeholders are filled from `vars` after the lookup: `t("{n} хуудас", { n: 21 })`.
 */
export type Locale = "mn" | "zh";
export const LOCALES: Locale[] = ["mn", "zh"];
export const DEFAULT_LOCALE: Locale = "mn";
export const LOCALE_COOKIE = "lang";

export const isLocale = (v: unknown): v is Locale => v === "mn" || v === "zh";

/** `lang` attribute / Intl locale for each language. */
export const htmlLang: Record<Locale, string> = { mn: "mn", zh: "zh-CN" };
export const intlLocale: Record<Locale, string> = { mn: "mn-MN", zh: "zh-CN" };

export type Vars = Record<string, string | number>;

export type T = {
  (text: string, vars?: Vars): string;
  /** Deep-translates every string inside a content object or array (hrefs and other non-keys pass through). */
  obj: <V>(value: V) => V;
  locale: Locale;
};

const dictionaries: Record<Locale, Record<string, string> | null> = { mn: null, zh };

function fill(text: string, vars?: Vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function makeT(locale: Locale): T {
  const dict = dictionaries[locale];
  const t = ((text: string, vars?: Vars) => fill(dict?.[text] ?? text, vars)) as T;

  const deep = (value: unknown): unknown => {
    if (typeof value === "string") return dict?.[value] ?? value;
    if (Array.isArray(value)) return value.map(deep);
    if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deep(v)]));
    }
    return value;
  };
  t.obj = <V,>(value: V) => (dict ? (deep(value) as V) : value);
  t.locale = locale;
  return t;
}
