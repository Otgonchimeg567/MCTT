import type { Metadata } from "next";
// Self-hosted variable fonts. Their index.css carries every subset, incl. cyrillic-ext for the Mongolian letters
// Ө ө Ү ү. next/font/google can't build against the current Google Fonts responses on this Next.js version
// (font URLs no longer end in .woff2), so the files ship from node_modules — no network needed at build time.
// Chinese falls back to the system CJK fonts listed in globals.css.
import "@fontsource-variable/golos-text";
import "@fontsource-variable/montserrat";
import "./globals.css";
import { htmlLang } from "@/lib/i18n/core";
import { getLocale, getT } from "@/lib/i18n/server";
import { LocaleProvider } from "@/components/i18n/LocaleProvider";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Эм Си Ти Ти ХХК — Флотацийн жоншны баяжмал"),
    description: t(
      "Говьсүмбэрт агуулга багатай жоншны хүдрийг флотацийн аргаар баяжуулж, 95–97%-ийн ФФ-95, ФФ-97 баяжмал экспортолдог.",
    ),
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const locale = await getLocale();
  return (
    <html lang={htmlLang[locale]}>
      <body className="font-sans antialiased">
        <LocaleProvider locale={locale}>{children}</LocaleProvider>
      </body>
    </html>
  );
}
