"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { findDuplicates, finishUpload, prepareUpload, type Duplicate } from "@/app/admin/(app)/files/actions";
import { ACCEPT_ATTR, LARGE_PDF_BYTES, compressImage, extOf, uploadProblem } from "@/lib/storage/limits";
import { AField, AInput, ASelect, btn } from "./ui";
import { useT } from "@/components/i18n/LocaleProvider";

type Option = { id: string; label: string };
const PARALLEL = 2;

type Status = "ready" | "duplicate" | "toobig" | "uploading" | "done" | "error";
type Item = { key: string; file: File; status: Status; progress: number; dup?: Duplicate; error?: string; note?: string };

const keyOf = (f: File) => `${f.name}::${f.size}`;

function fmtSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
function fmtDay(iso: string) {
  return iso.slice(0, 10).replaceAll("-", ".");
}

/** PUT the file to the signed Storage URL with progress (fetch has no upload progress). */
function send(url: string, file: File, onProgress: (pct: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const body = new FormData();
    body.append("cacheControl", "3600");
    body.append("", file);
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.onabort = () => resolve(false);
    xhr.send(body);
  });
}

export function UploadForm({
  folders,
  tasks,
  logs,
  defaultFolder,
  defaultTask,
}: {
  folders: Option[];
  tasks: Option[];
  logs: Option[];
  defaultFolder?: string;
  defaultTask?: string;
}) {
  const t = useT();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const patch = (key: string, p: Partial<Item>) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...p } : it)));

  async function addFiles(files: FileList | File[] | null) {
    if (!files?.length || busy) return;
    setMessage(null);
    const existing = new Set(items.map((i) => i.key));
    const fresh: Item[] = [];
    for (const original of Array.from(files)) {
      const key = keyOf(original);
      if (existing.has(key) || original.size === 0) continue; // same file dropped twice
      existing.add(key);
      const file = await compressImage(original); // large photos shrink before the size check
      const problem = uploadProblem(file.name, file.size);
      if (problem) {
        fresh.push({ key, file, status: "toobig", progress: 0, error: problem });
        continue;
      }
      const note =
        file !== original
          ? t("Зургийг шахлаа: {from} → {to}", { from: fmtSize(original.size), to: fmtSize(file.size) })
          : extOf(file.name) === "pdf" && file.size > LARGE_PDF_BYTES
            ? t("Том PDF — скан нягтралыг 200–300 dpi, хар-цагаан болговол 5–10 дахин багасна.")
            : undefined;
      fresh.push({ key, file, status: "ready", progress: 0, note });
    }
    if (!fresh.length) return;
    setItems((list) => [...list.filter((i) => i.status !== "done"), ...fresh]);

    const dups = await findDuplicates(fresh.filter((i) => i.status === "ready").map((i) => ({ name: i.file.name, size: i.file.size }))).catch(() => []);
    for (const d of dups) {
      const key = `${d.name}::${d.size}`;
      setItems((list) => list.map((it) => (it.key === key && it.status === "ready" && !it.dup ? { ...it, status: "duplicate", dup: d } : it)));
    }
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const queue = items.filter((i) => i.status === "ready" || i.status === "error");
    if (!queue.length) return setMessage({ ok: false, text: items.length ? t("Байршуулах файл алга (давхардсан эсвэл хэт том).") : t("Файлаа сонгоно уу эсвэл чирж оруулна уу.") });

    const fd = new FormData(e.currentTarget);
    const meta = {
      folderId: String(fd.get("folder_id") || "") || null,
      taskId: String(fd.get("task_id") || "") || null,
      workLogId: String(fd.get("work_log_id") || "") || null,
      project: String(fd.get("project") || "") || null,
    };

    setBusy(true);
    setMessage(null);
    let done = 0;
    const one = async (it: Item) => {
      patch(it.key, { status: "uploading", progress: 0, error: undefined });
      try {
        const prep = await prepareUpload({ name: it.file.name, size: it.file.size, type: it.file.type, ...meta });
        if (!prep.ok) return patch(it.key, { status: "error", error: prep.message });
        const uploaded = await send(prep.signedUrl, it.file, (p) => patch(it.key, { progress: p }));
        await finishUpload(prep.id, uploaded);
        if (!uploaded) return patch(it.key, { status: "error", error: "Илгээхэд алдаа гарлаа" });
        done++;
        patch(it.key, { status: "done", progress: 100 });
      } catch {
        patch(it.key, { status: "error", error: "Алдаа гарлаа" });
      }
    };
    const rest = [...queue];
    await Promise.all(Array.from({ length: Math.min(PARALLEL, rest.length) }, async () => {
      while (rest.length) await one(rest.shift()!);
    }));

    setBusy(false);
    const failed = queue.length - done;
    setMessage(
      failed
        ? { ok: false, text: t("{done} файл байршлаа, {failed} файлд алдаа гарлаа — «Байршуулах» дарж дахин оролдоно уу.", { done, failed }) }
        : { ok: true, text: t("{n} файл байршлаа.", { n: done }) },
    );
    if (done) router.refresh();
  }

  const pending = items.filter((i) => i.status === "ready" || i.status === "error").length;

  return (
    <form ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-3.5">
      {/* Dropzone */}
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          addFiles(e.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition ${
          drag ? "border-brand bg-lilac" : "border-lavender-muted bg-cream/60 hover:border-brand/60"
        } ${busy ? "pointer-events-none opacity-60" : ""}`}
      >
        <svg viewBox="0 0 24 24" className="size-7 text-brand" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
          <path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
        </svg>
        <span className="text-sm font-semibold text-ink">{t("Файлаа энд чирж оруулна уу")}</span>
        <span className="text-xs text-muted">
          {t("эсвэл")} <span className="font-semibold text-brand underline">{t("сонгох")}</span> ·{" "}
          {t("олон файл зэрэг · PDF, Word, Excel, зураг, ZIP · тус бүр 50 MB хүртэл")}
        </span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      {/* Queue */}
      {items.length > 0 && (
        <ul className="flex flex-col divide-y divide-line-soft rounded-xl border border-line-soft">
          {items.map((it) => (
            <li key={it.key} className="flex flex-col gap-1.5 px-3 py-2 text-sm">
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate font-medium text-ink" title={it.file.name}>
                  {it.file.name}
                </span>
                <span className="shrink-0 text-xs text-muted">{fmtSize(it.file.size)}</span>
                <StatusChip it={it} t={t} />
                {!busy && it.status !== "uploading" && (
                  <button type="button" aria-label={t("Хасах")} onClick={() => setItems((l) => l.filter((x) => x.key !== it.key))} className="shrink-0 px-1 text-muted hover:text-red-600">
                    ×
                  </button>
                )}
              </div>
              {it.status === "duplicate" && it.dup && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-amber-700">
                  <span>
                    {t("Аль хэдийн байна")} · {fmtDay(it.dup.createdAt)} · {it.dup.folderName ?? t("Хавтасгүй")}
                  </span>
                  <button type="button" onClick={() => patch(it.key, { status: "ready" })} className="font-semibold text-brand hover:underline">
                    {t("Ямар ч байсан оруулах")}
                  </button>
                </div>
              )}
              {it.status === "uploading" && (
                <div className="h-1.5 overflow-hidden rounded-full bg-track" role="progressbar" aria-valuenow={it.progress} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full rounded-full bg-gradient-to-r from-brand-blue to-brand-violet transition-[width]" style={{ width: `${it.progress}%` }} />
                </div>
              )}
              {(it.status === "error" || it.status === "toobig") && it.error && <p className="text-xs text-red-600">{t(it.error)}</p>}
              {it.note && it.status !== "toobig" && <p className="text-xs text-muted">{it.note}</p>}
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <AField label="Хавтас">
          <ASelect name="folder_id" defaultValue={defaultFolder ?? ""} disabled={busy}>
            <option value="">{t("Хавтасгүй")}</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </ASelect>
        </AField>
        <AField label="Төсөл">
          <AInput name="project" maxLength={120} placeholder={t("Заавал биш")} disabled={busy} />
        </AField>
        <AField label="Даалгавар">
          <ASelect name="task_id" defaultValue={defaultTask ?? ""} disabled={busy}>
            <option value="">{t("Холбохгүй")}</option>
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.label}
              </option>
            ))}
          </ASelect>
        </AField>
        <AField label="Ажлын бүртгэл">
          <ASelect name="work_log_id" defaultValue="" disabled={busy}>
            <option value="">{t("Холбохгүй")}</option>
            {logs.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </ASelect>
        </AField>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy || pending === 0} aria-busy={busy} className={btn.primary}>
          {busy ? t("Байршуулж байна…") : pending ? `${t("Байршуулах")} (${pending})` : t("Байршуулах")}
        </button>
        {items.length > 0 && !busy && (
          <button type="button" onClick={() => (setItems([]), setMessage(null))} className={btn.link}>
            {t("Жагсаалт цэвэрлэх")}
          </button>
        )}
      </div>

      {message && (
        <p role={message.ok ? "status" : "alert"} className={`rounded-xl px-3.5 py-2.5 text-sm font-medium ${message.ok ? "bg-mint text-leaf" : "bg-red-50 text-red-700"}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}

function StatusChip({ it, t }: { it: Item; t: (s: string) => string }) {
  const map: Record<Status, [string, string]> = {
    ready: [t("Бэлэн"), "bg-track text-body"],
    duplicate: [t("Давхардсан"), "bg-amber-100 text-amber-800"],
    toobig: [t("Боломжгүй"), "bg-red-50 text-red-700"],
    uploading: [`${it.progress}%`, "bg-lilac text-brand"],
    done: [`✓ ${t("Байршсан")}`, "bg-mint text-leaf"],
    error: [t("Алдаа"), "bg-red-50 text-red-700"],
  };
  const [label, cls] = map[it.status];
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{label}</span>;
}
