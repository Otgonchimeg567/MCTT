"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { finishReportUpload, prepareReportUpload } from "@/app/admin/(app)/reports/actions";
import { ACCEPT_ATTR, compressImage, uploadProblem } from "@/lib/storage/limits";
import { periodKindLabels, periodKinds, periodLabel, periodOptions, periodStart, type PeriodKind } from "@/lib/reports/period";
import { AField, AInput, ASelect, ATextarea, btn } from "./ui";
import { useT } from "@/components/i18n/LocaleProvider";

/** PUT the file to the signed Storage URL with progress (same flow as the other upload forms). */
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

/** Next year back to 7 years ago, plus `keep` (an older report's year being edited). */
const yearChoices = (current: number, keep: number) => {
  const list = Array.from({ length: 8 }, (_, i) => current + 1 - i);
  return list.includes(keep) ? list : [...list, keep].sort((a, b) => b - a);
};

/** Period kind + year + month/quarter selects (named period_kind, year, period). Used by upload and edit forms. */
export function ReportPeriodFields({
  defaultKind = "month",
  defaultYear,
  defaultPeriod,
  disabled,
}: {
  defaultKind?: PeriodKind;
  defaultYear: number;
  defaultPeriod: number;
  disabled?: boolean;
}) {
  const t = useT();
  const [kind, setKind] = useState<PeriodKind>(defaultKind);
  const [period, setPeriod] = useState(defaultPeriod);
  const options = periodOptions(kind, t);
  return (
    <>
      <AField label="Хугацааны төрөл">
        <ASelect
          name="period_kind"
          value={kind}
          disabled={disabled}
          onChange={(e) => {
            const next = e.target.value as PeriodKind;
            // Keep roughly the same time of year when switching month ↔ quarter.
            setPeriod(kind === "month" && next === "quarter" ? Math.ceil(period / 3) : kind === "quarter" && next === "month" ? (period - 1) * 3 + 1 : 1);
            setKind(next);
          }}
        >
          {periodKinds.map((k) => (
            <option key={k} value={k}>
              {t(periodKindLabels[k])}
            </option>
          ))}
        </ASelect>
      </AField>
      <AField label="Он">
        <ASelect name="year" defaultValue={defaultYear} disabled={disabled}>
          {yearChoices(new Date().getFullYear(), defaultYear).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </ASelect>
      </AField>
      {options.length > 0 ? (
        <AField label={kind === "month" ? "Сар" : "Улирал"}>
          <ASelect name="period" value={period} onChange={(e) => setPeriod(Number(e.target.value))} disabled={disabled}>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </ASelect>
        </AField>
      ) : (
        <input type="hidden" name="period" value="1" />
      )}
    </>
  );
}

export function ReportUploadForm({
  types,
  defaultTypeId,
}: {
  types: { id: string; name: string }[];
  defaultTypeId?: string;
}) {
  const t = useT();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const now = new Date();
  // Reports usually arrive for the month that just ended.
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  // "" = type a new type name instead of picking one (the only choice while no types exist yet).
  const [typeId, setTypeId] = useState(defaultTypeId && types.some((x) => x.id === defaultTypeId) ? defaultTypeId : (types[0]?.id ?? ""));

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const picked = fd.get("file");
    if (!(picked instanceof File) || picked.size === 0) return setMessage({ ok: false, text: t("Файлаа сонгоно уу.") });
    const file = await compressImage(picked);
    const problem = uploadProblem(file.name, file.size);
    if (problem) return setMessage({ ok: false, text: t(problem) });
    const s = (k: string) => String(fd.get(k) ?? "").trim();
    const kind = s("period_kind") as PeriodKind;
    const year = Number(s("year"));
    const period = Number(s("period") || 1);

    setBusy(true);
    setProgress(0);
    setMessage(null);
    try {
      const prep = await prepareReportUpload({
        name: file.name,
        size: file.size,
        type: file.type,
        typeId,
        newTypeName: typeId ? null : s("new_type") || null,
        periodKind: kind,
        year,
        period,
        title: s("title"),
        note: s("note") || null,
      });
      if (!prep.ok) return setMessage({ ok: false, text: t(prep.message) });

      const uploaded = await send(prep.signedUrl, file, setProgress);
      await finishReportUpload(prep.id, uploaded);
      if (!uploaded) return setMessage({ ok: false, text: t("Файл илгээхэд алдаа гарлаа. Интернэт холболтоо шалгаад дахин оролдоно уу.") });

      // Keep type and period for the next file; clear the rest.
      for (const name of ["title", "note", "file"]) {
        const el = formRef.current?.elements.namedItem(name);
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.value = "";
      }
      setMessage({ ok: true, text: t("\"{name}\" — {period} тайлан нэмэгдлээ.", { name: file.name, period: periodLabel(kind, periodStart(kind, year, period), t) }) });
      router.refresh();
    } catch {
      setMessage({ ok: false, text: t("Алдаа гарлаа. Хуудсаа сэргээгээд дахин оролдоно уу.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      <AField label="Тайлангийн төрөл" hint={typeId ? undefined : "Шинэ төрөл тайлантай хамт үүснэ"}>
        {types.length > 0 && (
          <ASelect value={typeId} onChange={(e) => setTypeId(e.target.value)} disabled={busy} aria-label={t("Тайлангийн төрөл")}>
            {types.map((x) => (
              <option key={x.id} value={x.id}>
                {t(x.name)}
              </option>
            ))}
            <option value="">+ {t("Шинэ төрөл…")}</option>
          </ASelect>
        )}
        {!typeId && (
          <AInput
            name="new_type"
            required
            maxLength={120}
            placeholder={t("ж: Санхүү, Үйлдвэрлэл")}
            aria-label={t("Шинэ төрлийн нэр")}
            disabled={busy}
            className={types.length > 0 ? "mt-2" : undefined}
          />
        )}
      </AField>
      <ReportPeriodFields defaultYear={lastMonth.getFullYear()} defaultPeriod={lastMonth.getMonth() + 1} disabled={busy} />
      <AField label="Гарчиг" className="sm:col-span-2">
        <AInput name="title" maxLength={200} placeholder={t("Хоосон бол файлын нэрээр")} disabled={busy} />
      </AField>
      <AField label="Тэмдэглэл" className="sm:col-span-2">
        <ATextarea name="note" maxLength={1000} rows={1} placeholder={t("Заавал биш")} disabled={busy} />
      </AField>
      <AField label="Файл" hint="PDF, Word, Excel, зураг · 50 MB хүртэл" className="sm:col-span-2 xl:col-span-3">
        <input
          type="file"
          name="file"
          accept={ACCEPT_ATTR}
          required
          disabled={busy}
          className="w-full rounded-xl border border-dashed border-lavender-muted bg-cream/60 px-3 py-2 text-sm text-body file:mr-3 file:rounded-full file:border-0 file:bg-lilac file:px-3 file:py-1 file:text-xs file:font-semibold file:text-brand"
        />
      </AField>
      <div className="flex flex-col justify-end">
        <button type="submit" disabled={busy} aria-busy={busy} className={btn.primary}>
          {busy ? `${t("Байршуулж байна…")} ${progress}%` : t("Тайлан нэмэх")}
        </button>
      </div>

      {busy && (
        <div className="col-span-full h-2 overflow-hidden rounded-full bg-track" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-gradient-to-r from-brand-blue to-brand-violet transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      )}
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`col-span-full rounded-xl px-3.5 py-2.5 text-sm font-medium ${message.ok ? "bg-mint text-leaf" : "bg-red-50 text-red-700"}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}
