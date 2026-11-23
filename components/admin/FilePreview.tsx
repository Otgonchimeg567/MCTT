"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/i18n/LocaleProvider";

type Kind = "pdf" | "image" | null;

function kindOf(name: string, mime: string | null): Kind {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime?.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return "image";
  return null;
}

/** File name link: PDFs and images open in a modal preview; anything else downloads as before. */
export function FilePreview({ id, name, mime, base = "/admin/files" }: { id: string; name: string; mime: string | null; base?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const kind = kindOf(name, mime);
  const download = `${base}/${id}/download`;
  const inline = `${download}?inline=1`;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <a
        href={kind ? inline : download}
        onClick={(e) => {
          if (!kind || e.metaKey || e.ctrlKey) return;
          e.preventDefault();
          setOpen(true);
        }}
        className="font-semibold text-ink hover:text-brand"
      >
        {kind && (
          <svg viewBox="0 0 24 24" className="mr-1.5 inline size-3.5 align-[-2px] text-muted" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        )}
        {name}
      </a>

      {open && (
        <div role="dialog" aria-modal="true" aria-label={name} className="fixed inset-0 z-50 flex flex-col bg-black/75 p-3 backdrop-blur-sm sm:p-6" onClick={() => setOpen(false)}>
          <div className="mx-auto flex w-full max-w-5xl items-center gap-3 pb-3 text-white" onClick={(e) => e.stopPropagation()}>
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</p>
            <a href={inline} target="_blank" rel="noopener" className="rounded-full border border-white/30 px-3 py-1.5 text-xs font-semibold hover:bg-white/10">
              {t("Шинэ цонхонд")} ↗
            </a>
            <a href={download} className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-white/90">
              {t("Татах")}
            </a>
            <button type="button" onClick={() => setOpen(false)} aria-label={t("Хаах")} className="rounded-full px-2 text-2xl leading-none hover:bg-white/10">
              ×
            </button>
          </div>
          <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 items-center justify-center" onClick={(e) => e.stopPropagation()}>
            {kind === "pdf" ? (
              <iframe src={inline} title={name} className="size-full rounded-xl bg-white" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={inline} alt={name} className="max-h-full max-w-full rounded-xl object-contain" />
            )}
          </div>
        </div>
      )}
    </>
  );
}
