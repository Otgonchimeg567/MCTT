"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LOCALE_COOKIE, LOCALES, type Locale } from "@/lib/i18n/core";
import { useLocale } from "./LocaleProvider";

const labels: Record<Locale, string> = { mn: "MN", zh: "中文" };
const names: Record<Locale, string> = { mn: "Монгол", zh: "中文" };

/**
 * MN / 中文 toggle. Saves the choice in a cookie for a year and re-renders the server components in place.
 * `tone="dark"` for the transparent bar over the hero, `light` for white surfaces (admin, light pages).
 */
export function LanguageSwitch({ tone = "light", className = "" }: { tone?: "dark" | "light"; className?: string }) {
  const current = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();

  const choose = (locale: Locale) => {
    if (locale === current) return;
    document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  };

  const wrap = tone === "dark" ? "border-white/20 bg-white/10 backdrop-blur" : "border-line bg-white";
  const idle = tone === "dark" ? "text-white/70 hover:text-white" : "text-muted hover:text-ink";
  const active = tone === "dark" ? "bg-white text-navy" : "bg-brand-gradient text-white";

  return (
    <div
      role="group"
      aria-label="Language / 语言 / Хэл"
      aria-busy={pending}
      className={`inline-flex items-center gap-0.5 rounded-full border p-0.5 text-[13px] leading-[19.5px] font-semibold ${wrap} ${pending ? "opacity-70" : ""} ${className}`}
    >
      <span aria-hidden className={`pl-2 pr-0.5 ${tone === "dark" ? "text-white/70" : "text-muted"}`}>
        🌐
      </span>
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l === "zh" ? "zh-CN" : "mn"}
          title={names[l]}
          aria-pressed={l === current}
          onClick={() => choose(l)}
          className={`rounded-full px-2.5 py-1.5 transition ${l === current ? active : idle}`}
        >
          {labels[l]}
        </button>
      ))}
    </div>
  );
}
