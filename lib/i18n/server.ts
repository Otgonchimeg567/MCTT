import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, makeT, type Locale } from "./core";

/**
 * The visitor's language: the `lang` cookie set by the language switch, otherwise Chinese when the browser
 * prefers Chinese, otherwise Mongolian.
 */
export const getLocale = cache(async (): Promise<Locale> => {
  const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(saved)) return saved;
  const accept = (await headers()).get("accept-language") ?? "";
  return /^\s*zh\b/i.test(accept) ? "zh" : DEFAULT_LOCALE;
});

/** Translator for server components, server actions and route handlers. */
export async function getT() {
  return makeT(await getLocale());
}
