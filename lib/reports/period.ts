/** Report periods: a kind (month / quarter / year) plus the first day of that period as an ISO date. */

import { makeT, type Vars } from "@/lib/i18n/core";

type Translate = (text: string, vars?: Vars) => string;
const mn = makeT("mn");

export const periodKinds = ["month", "quarter", "year"] as const;
export type PeriodKind = (typeof periodKinds)[number];

export const periodKindLabels: Record<PeriodKind, string> = { month: "Сар", quarter: "Улирал", year: "Жил" };

export const isPeriodKind = (v: string): v is PeriodKind => (periodKinds as readonly string[]).includes(v);

const ROMAN = ["I", "II", "III", "IV"];

/** First day of the period. `n` is the month (1–12) or quarter (1–4); ignored for a year. */
export function periodStart(kind: PeriodKind, year: number, n: number): string {
  const month = kind === "month" ? n : kind === "quarter" ? (n - 1) * 3 + 1 : 1;
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

/** Month (1–12) or quarter (1–4) of a period start; 1 for a year. */
export function periodNumber(kind: PeriodKind, start: string): number {
  const month = Number(start.slice(5, 7));
  return kind === "month" ? month : kind === "quarter" ? Math.floor((month - 1) / 3) + 1 : 1;
}

/** `t` is the translator of the current language (lib/i18n); Mongolian when left out. */
export function periodLabel(kind: PeriodKind, start: string, t: Translate = mn): string {
  const year = start.slice(0, 4);
  const n = periodNumber(kind, start);
  if (kind === "month") return t("{year} · {n}-р сар", { year, n });
  if (kind === "quarter") return t("{year} · {q} улирал", { year, q: ROMAN[n - 1] });
  return t("{year} он", { year });
}

/** Choices for the month / quarter select of a kind. */
export function periodOptions(kind: PeriodKind, t: Translate = mn): { value: number; label: string }[] {
  if (kind === "month") return Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: t("{n}-р сар", { n: i + 1 }) }));
  if (kind === "quarter") return ROMAN.map((r, i) => ({ value: i + 1, label: t("{q} улирал", { q: r }) }));
  return [];
}
