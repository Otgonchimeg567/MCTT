"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteFiles, getDownloadUrls, moveFiles } from "@/app/admin/(app)/files/actions";
import { btn } from "./ui";

type Option = { id: string; label: string };

const boxes = () => Array.from(document.querySelectorAll<HTMLInputElement>("input[data-bulk]"));

/**
 * Selection bar for the files table. Row checkboxes are plain server-rendered inputs marked `data-bulk`
 * (plus one `data-bulk-all`); this component listens for their changes and acts on the checked ids.
 */
export function FileBulkBar({ folders }: { folders: Option[] }) {
  const router = useRouter();
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const sync = useCallback(() => {
    const all = boxes();
    const checked = all.filter((b) => b.checked).map((b) => b.value);
    setIds(checked);
    const head = document.querySelector<HTMLInputElement>("input[data-bulk-all]");
    if (head) {
      head.checked = all.length > 0 && checked.length === all.length;
      head.indeterminate = checked.length > 0 && checked.length < all.length;
    }
  }, []);

  useEffect(() => {
    const onChange = (e: Event) => {
      const t = e.target as HTMLInputElement;
      if (t.matches?.("input[data-bulk-all]")) boxes().forEach((b) => (b.checked = t.checked));
      if (t.matches?.("input[data-bulk], input[data-bulk-all]")) sync();
    };
    document.addEventListener("change", onChange);
    sync();
    return () => document.removeEventListener("change", onChange);
  }, [sync]);

  const clear = () => {
    boxes().forEach((b) => (b.checked = false));
    sync();
  };

  async function run(kind: string, fn: () => Promise<{ ok: boolean; message: string }>) {
    setBusy(kind);
    setMessage(null);
    try {
      const res = await fn();
      setMessage({ ok: res.ok, text: res.message });
      if (res.ok) {
        clear();
        router.refresh();
      }
    } catch {
      setMessage({ ok: false, text: "Алдаа гарлаа. Дахин оролдоно уу." });
    } finally {
      setBusy(null);
    }
  }

  async function zipDownload() {
    setBusy("zip");
    setMessage(null);
    try {
      const links = await getDownloadUrls(ids);
      if (!links.length) return setMessage({ ok: false, text: "Татах файл олдсонгүй." });
      const { zip } = await import("fflate");
      const entries: Record<string, Uint8Array> = {};
      const used = new Set<string>();
      for (let i = 0; i < links.length; i++) {
        setMessage({ ok: true, text: `Татаж байна… ${i + 1}/${links.length}` });
        const res = await fetch(links[i].url);
        if (!res.ok) continue;
        let name = links[i].name;
        for (let n = 2; used.has(name); n++) name = links[i].name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
        used.add(name);
        entries[name] = new Uint8Array(await res.arrayBuffer());
      }
      setMessage({ ok: true, text: "ZIP үүсгэж байна…" });
      const data = await new Promise<Uint8Array>((resolve, reject) => zip(entries, { level: 0 }, (err, out) => (err ? reject(err) : resolve(out))));
      const url = URL.createObjectURL(new Blob([data as BlobPart], { type: "application/zip" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `MCTT-файлууд-${new Date().toISOString().slice(0, 10)}.zip` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMessage({ ok: true, text: `${Object.keys(entries).length} файлыг ZIP-ээр татлаа.` });
    } catch {
      setMessage({ ok: false, text: "ZIP үүсгэхэд алдаа гарлаа." });
    } finally {
      setBusy(null);
    }
  }

  if (!ids.length && !message) return null;

  return (
    <div className="sticky top-2 z-30 mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-brand/30 bg-lilac px-4 py-2.5 shadow-sm">
      {ids.length > 0 && (
        <>
          <span className="text-sm font-semibold text-brand">{ids.length} файл сонгосон</span>
          <span className="mx-1 h-5 w-px bg-brand/20" />
          <select
            aria-label="Хавтас руу зөөх"
            disabled={!!busy}
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v) run("move", () => moveFiles(ids, v === "none" ? null : v));
            }}
            className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink"
          >
            <option value="">{busy === "move" ? "Зөөж байна…" : "Хавтас руу зөөх ▾"}</option>
            <option value="none">Хавтасгүй</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
          <button type="button" disabled={!!busy} onClick={zipDownload} className={btn.outline}>
            {busy === "zip" ? "ZIP…" : "ZIP татах"}
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => confirm(`${ids.length} файлыг устгах уу? Буцаах боломжгүй.`) && run("delete", () => deleteFiles(ids))}
            className={btn.danger}
          >
            {busy === "delete" ? "Устгаж байна…" : "Устгах"}
          </button>
          <button type="button" disabled={!!busy} onClick={clear} className={btn.link}>
            Болих
          </button>
        </>
      )}
      {message && <span className={`text-xs font-medium ${message.ok ? "text-leaf" : "text-red-700"} ${ids.length ? "basis-full" : ""}`}>{message.text}</span>}
      {!ids.length && message && (
        <button type="button" onClick={() => setMessage(null)} className="ml-auto px-1 text-muted" aria-label="Хаах">
          ×
        </button>
      )}
    </div>
  );
}
