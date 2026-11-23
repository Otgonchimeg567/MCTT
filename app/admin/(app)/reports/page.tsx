import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getNames } from "@/lib/work/queries";
import { fmtBytes, fmtDateTime } from "@/lib/work/format";
import { isPeriodKind, periodKindLabels, periodKinds, periodLabel, periodNumber, type PeriodKind } from "@/lib/reports/period";
import { AField, AInput, ASelect, ATextarea, Badge, Card, EmptyState, FilterBar, Notice, PageHeader, Table, Td, Th, btn } from "@/components/admin/ui";
import { ActionForm, SubmitButton } from "@/components/admin/forms";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { FilePreview } from "@/components/admin/FilePreview";
import { ReportPeriodFields, ReportUploadForm } from "@/components/admin/ReportUploadForm";
import { createReportType, deleteReport, deleteReportType, renameReportType, toggleReportType, updateReport } from "./actions";
import { getT } from "@/lib/i18n/server";
import type { T } from "@/lib/i18n/core";

type SP = Promise<{ q?: string; type?: string; year?: string; kind?: string; edit?: string }>;

type ReportType = { id: string; name: string; is_active: boolean };
type Report = {
  id: string;
  type_id: string;
  period_kind: PeriodKind;
  period_start: string;
  title: string;
  note: string | null;
  name: string;
  mime_type: string | null;
  size_bytes: number;
  uploaded_by: string | null;
  created_at: string;
};

const KIND_ORDER: Record<PeriodKind, number> = { month: 0, quarter: 1, year: 2 };

function typeLabel(mime: string | null, name: string, fallback: string) {
  const ext = name.includes(".") ? name.split(".").pop()!.toUpperCase() : "";
  if (ext && ext.length <= 5) return ext;
  return mime?.split("/")[1]?.toUpperCase().slice(0, 5) ?? fallback;
}

/** Groups by period (newest first; for the same start date: month, quarter, then year). */
function groupByPeriod(rows: Report[], t: T) {
  const groups = new Map<string, { key: string; label: string; rows: Report[] }>();
  for (const r of rows) {
    const key = `${r.period_start}:${r.period_kind}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, label: periodLabel(r.period_kind, r.period_start, t), rows: [] }));
    g.rows.push(r);
  }
  return [...groups.values()].sort((a, b) => {
    const [sa, ka] = a.key.split(":") as [string, PeriodKind];
    const [sb, kb] = b.key.split(":") as [string, PeriodKind];
    return sa === sb ? KIND_ORDER[ka] - KIND_ORDER[kb] : sb.localeCompare(sa);
  });
}

export default async function ReportsPage({ searchParams }: { searchParams: SP }) {
  await requireMe(["admin"]);
  const t = await getT();
  const sp = await searchParams;
  const supabase = await createClient();

  const typesRes = await supabase.from("report_types").select("id, name, is_active").order("sort").order("name").returns<ReportType[]>();
  if (typesRes.error) {
    const e = typesRes.error;
    if (!/PGRST205|report_types|schema cache/i.test(`${e.code ?? ""}${e.message ?? ""}`)) throw e;
    return (
      <>
        <PageHeader title="Тайлан" />
        <Notice tone="amber">
          {t("Тайлангийн хүснэгтүүд өгөгдлийн санд хараахан үүсээгүй байна. Supabase Dashboard → SQL Editor дээр")}
          <code className="mx-1 font-mono">supabase/migrations/20261119120000_reports.sql</code>
          {t("-г ажиллуулна уу.")}
        </Notice>
      </>
    );
  }
  const types = typesRes.data;
  const typeName = new Map(types.map((x) => [x.id, x.name]));

  const year = sp.year && /^\d{4}$/.test(sp.year) ? sp.year : "";
  const kind = sp.kind && isPeriodKind(sp.kind) ? sp.kind : "";
  let query = supabase
    .from("reports")
    .select("id, type_id, period_kind, period_start, title, note, name, mime_type, size_bytes, uploaded_by, created_at")
    .order("period_start", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1000);
  if (sp.type) query = query.eq("type_id", sp.type);
  if (year) query = query.gte("period_start", `${year}-01-01`).lte("period_start", `${year}-12-31`);
  if (kind) query = query.eq("period_kind", kind);
  if (sp.q?.trim()) {
    const term = sp.q.trim().replace(/[%,()]/g, " ");
    query = query.or(`title.ilike.%${term}%,name.ilike.%${term}%`);
  }

  // Everything (unfiltered, light columns) for per-type counts and the year filter.
  const [reportsRes, allRes] = await Promise.all([query.returns<Report[]>(), supabase.from("reports").select("type_id, period_start").limit(10000)]);
  if (reportsRes.error) throw reportsRes.error;
  const reports = reportsRes.data;
  const all = (allRes.data ?? []) as { type_id: string; period_start: string }[];
  const countByType = new Map<string, number>();
  for (const r of all) countByType.set(r.type_id, (countByType.get(r.type_id) ?? 0) + 1);
  const years = [...new Set(all.map((r) => r.period_start.slice(0, 4)))].sort().reverse();
  const uploaders = await getNames(reports.map((r) => r.uploaded_by));

  const params = new URLSearchParams(Object.entries({ q: sp.q, type: sp.type, year, kind }).filter((e): e is [string, string] => !!e[1]));
  const listHref = `/admin/reports${params.size ? `?${params}` : ""}`;
  const editHref = (id: string) => `/admin/reports?${new URLSearchParams([...params, ["edit", id]])}`;
  const filtered = params.size > 0;

  return (
    <>
      <PageHeader title="Тайлан" description={t("Нийт {n} тайлан · {k} төрөл", { n: all.length, k: types.filter((x) => x.is_active).length })} />

      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card title="Тайлан оруулах">
            <ReportUploadForm types={types.filter((x) => x.is_active)} defaultTypeId={sp.type} />
          </Card>

          <div>
            <FilterBar resetHref="/admin/reports">
              <AField label="Хайх">
                <AInput name="q" defaultValue={sp.q} placeholder={t("Гарчиг, файлын нэр…")} />
              </AField>
              <AField label="Төрөл">
                <ASelect name="type" defaultValue={sp.type ?? ""}>
                  <option value="">{t("Бүгд")}</option>
                  {types.map((x) => (
                    <option key={x.id} value={x.id}>
                      {`${t(x.name)}${x.is_active ? "" : ` (${t("идэвхгүй")})`}`}
                    </option>
                  ))}
                </ASelect>
              </AField>
              <AField label="Он">
                <ASelect name="year" defaultValue={year}>
                  <option value="">{t("Бүгд")}</option>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </ASelect>
              </AField>
              <AField label="Хугацааны төрөл">
                <ASelect name="kind" defaultValue={kind}>
                  <option value="">{t("Бүгд")}</option>
                  {periodKinds.map((k) => (
                    <option key={k} value={k}>
                      {t(periodKindLabels[k])}
                    </option>
                  ))}
                </ASelect>
              </AField>
            </FilterBar>

            <Card title={t("Тайлангууд ({n})", { n: reports.length })}>
              {reports.length === 0 ? (
                <EmptyState
                  title="Тайлан олдсонгүй"
                  description={filtered ? "Шүүлтүүрээ өөрчилж үзнэ үү." : "Дээрх формоор эхний тайлангаа оруулна уу."}
                />
              ) : (
                <Table minWidth={820}>
                  <thead>
                    <tr>
                      <Th>Гарчиг</Th>
                      <Th>Төрөл</Th>
                      <Th>Файл</Th>
                      <Th>Оруулсан</Th>
                      <Th />
                    </tr>
                  </thead>
                  {groupByPeriod(reports, t).map((g) => (
                    <tbody key={g.key}>
                      <tr>
                        <td colSpan={5} className="border-y border-line bg-lilac/60 px-4 py-2 text-xs font-bold tracking-wide text-brand uppercase">
                          {g.label} <span className="font-semibold text-muted">· {g.rows.length}</span>
                        </td>
                      </tr>
                      {g.rows.map((r) =>
                        sp.edit === r.id ? (
                          <tr key={r.id}>
                            <td colSpan={5} className="px-4 py-4">
                              <EditReportForm report={r} types={types} back={listHref} t={t} />
                            </td>
                          </tr>
                        ) : (
                          <tr key={r.id}>
                            <Td>
                              <FilePreview id={r.id} name={r.title} mime={r.mime_type} base="/admin/reports" />
                              {r.note && <p className="max-w-md pt-0.5 text-xs text-muted">{r.note}</p>}
                            </Td>
                            <Td>
                              <Badge tone="brand">{typeName.get(r.type_id) ?? "—"}</Badge>
                            </Td>
                            <Td className="whitespace-nowrap">
                              <span className="rounded bg-track px-1.5 py-0.5 text-[11px] font-bold text-body">{typeLabel(r.mime_type, r.name, t("ФАЙЛ"))}</span>
                              <span className="ml-2 text-muted">{fmtBytes(Number(r.size_bytes))}</span>
                            </Td>
                            <Td className="whitespace-nowrap">
                              <p>{(r.uploaded_by && uploaders.get(r.uploaded_by)) ?? "—"}</p>
                              <p className="text-xs text-muted">{fmtDateTime(r.created_at)}</p>
                            </Td>
                            <Td className="text-right whitespace-nowrap">
                              <span className="inline-flex items-center gap-3">
                                <a href={`/admin/reports/${r.id}/download`} className={btn.link}>
                                  {t("Татах")}
                                </a>
                                <Link href={editHref(r.id)} className={btn.link}>
                                  {t("Засах")}
                                </Link>
                                <ConfirmDelete
                                  action={deleteReport}
                                  hidden={{ id: r.id }}
                                  description={
                                    <>
                                      <span className="font-semibold text-ink">{r.title}</span> ({g.label}){" "}
                                      {t("тайлан файлтайгаа хамт бүрмөсөн устна. Буцаах боломжгүй.")}
                                    </>
                                  }
                                />
                              </span>
                            </Td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  ))}
                </Table>
              )}
            </Card>
          </div>
        </div>

        <aside className="flex flex-col gap-6">
          <Card title="Тайлангийн төрлүүд">
            <ActionForm action={createReportType} resetOnSuccess className="flex gap-2">
              <AInput name="name" required maxLength={120} placeholder={t("Шинэ төрөл (ж: Санхүү)")} aria-label={t("Шинэ төрлийн нэр")} />
              <SubmitButton variant="outline">Нэмэх</SubmitButton>
            </ActionForm>
            {types.length === 0 ? (
              <p className="pt-4 text-sm text-muted">{t("Төрөл алга. Жишээ нь «Үйлдвэрлэл», «Санхүү», «ХАБЭА», «БОМТ».")}</p>
            ) : (
              <ul className="mt-4 flex flex-col divide-y divide-line-soft border-t border-line-soft">
                {types.map((x) => {
                  const n = countByType.get(x.id) ?? 0;
                  return (
                    <li key={x.id} className={`flex flex-col gap-2 py-3 ${x.is_active ? "" : "opacity-60"}`}>
                      <ActionForm action={renameReportType} className="flex gap-2">
                        <input type="hidden" name="id" value={x.id} />
                        <AInput name="name" required maxLength={120} defaultValue={x.name} aria-label={t("Төрлийн нэр")} />
                        <SubmitButton variant="outline" pendingText="…">
                          Хадгалах
                        </SubmitButton>
                      </ActionForm>
                      <div className="flex items-center gap-3 text-xs">
                        <Link href={`/admin/reports?type=${x.id}`} className="text-muted hover:text-brand">
                          {t("{n} тайлан", { n })}
                        </Link>
                        {!x.is_active && <Badge>Идэвхгүй</Badge>}
                        <span className="ml-auto flex items-center gap-2">
                          <ActionForm action={toggleReportType}>
                            <input type="hidden" name="id" value={x.id} />
                            <input type="hidden" name="active" value={x.is_active ? "0" : "1"} />
                            <button type="submit" className="font-semibold text-brand hover:underline">
                              {x.is_active ? t("Идэвхгүй болгох") : t("Идэвхжүүлэх")}
                            </button>
                          </ActionForm>
                          {n === 0 && (
                            <ConfirmDelete
                              action={deleteReportType}
                              hidden={{ id: x.id }}
                              description={
                                <>
                                  <span className="font-semibold text-ink">«{x.name}»</span> {t("төрөл устна.")}
                                </>
                              }
                            />
                          )}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </aside>
      </div>
    </>
  );
}

function EditReportForm({ report: r, types, back, t }: { report: Report; types: ReportType[]; back: string; t: T }) {
  return (
    <ActionForm action={updateReport} className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      <input type="hidden" name="id" value={r.id} />
      <input type="hidden" name="back" value={back} />
      <AField label="Гарчиг" className="sm:col-span-2 xl:col-span-4">
        <AInput name="title" required maxLength={200} defaultValue={r.title} />
      </AField>
      <AField label="Тайлангийн төрөл">
        <ASelect name="type_id" defaultValue={r.type_id}>
          {types
            .filter((x) => x.is_active || x.id === r.type_id)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {t(x.name)}
              </option>
            ))}
        </ASelect>
      </AField>
      <ReportPeriodFields defaultKind={r.period_kind} defaultYear={Number(r.period_start.slice(0, 4))} defaultPeriod={periodNumber(r.period_kind, r.period_start)} />
      <AField label="Тэмдэглэл" className="sm:col-span-2 xl:col-span-4">
        <ATextarea name="note" maxLength={1000} rows={2} defaultValue={r.note ?? ""} />
      </AField>
      <p className="text-xs text-muted sm:col-span-2 xl:col-span-4">
        {t("Файл")}: {r.name}
      </p>
      <span className="flex gap-2 sm:col-span-2 xl:col-span-4">
        <SubmitButton>Хадгалах</SubmitButton>
        <Link href={back} className={btn.outline}>
          {t("Болих")}
        </Link>
      </span>
    </ActionForm>
  );
}
