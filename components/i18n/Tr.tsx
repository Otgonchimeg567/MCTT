"use client";

import type { Vars } from "@/lib/i18n/core";
import { useT } from "./LocaleProvider";

/**
 * Translated text that can sit inside server *or* client markup (shared components like admin/ui.tsx can't
 * await the server translator). Not for <option> children or attributes — use `t()` there.
 */
export function Tr({ children, vars }: { children: string; vars?: Vars }) {
  return <>{useT()(children, vars)}</>;
}
