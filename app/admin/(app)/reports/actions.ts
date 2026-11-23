"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dbError, fail, field, ok, optional, type ActionState } from "@/lib/work/action";
import { uploadProblem } from "@/lib/storage/limits";
import { isPeriodKind, periodStart, type PeriodKind } from "@/lib/reports/period";
import { getT } from "@/lib/i18n/server";

/** Report archive. Every write runs as the signed-in admin, so RLS also enforces "admin only". */

const BUCKET = "report-files";

function storageSafe(name: string) {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot).replace(/[^A-Za-z0-9.]/g, "").slice(0, 12) : "";
  const base = (dot > 0 ? name.slice(0, dot) : name).replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
  return `${base || "file"}${ext}`;
}

/** Validated period start, or null when the input doesn't describe a real period. */
function readPeriod(kind: string, year: number, n: number): { kind: PeriodKind; start: string } | null {
  if (!isPeriodKind(kind) || !Number.isInteger(year) || year < 2000 || year > 2100) return null;
  const max = kind === "month" ? 12 : kind === "quarter" ? 4 : 1;
  const num = kind === "year" ? 1 : n;
  if (!Number.isInteger(num) || num < 1 || num > max) return null;
  return { kind, start: periodStart(kind, year, num) };
}

const revalidate = () => revalidatePath("/admin/reports");

// ---------------------------------------------------------------- reports

export type ReportUploadMeta = {
  name: string;
  size: number;
  type: string;
  typeId: string;
  /** Used when typeId is empty: find or create a type with this name. */
  newTypeName?: string | null;
  periodKind: string;
  year: number;
  period: number;
  title: string;
  note: string | null;
};

/** Step 1: create the report row and a one-time signed upload URL for "<year>/<uuid>-<name>". */
export async function prepareReportUpload(
  meta: ReportUploadMeta,
): Promise<{ ok: false; message: string } | { ok: true; id: string; signedUrl: string }> {
  await requireMe(["admin"]);
  const problem = uploadProblem(meta.name, meta.size);
  if (problem) return { ok: false, message: problem };
  const newType = meta.newTypeName?.trim().slice(0, 120) ?? "";
  if (!meta.typeId && !newType) return { ok: false, message: "Тайлангийн төрлөө сонгох эсвэл шинэ төрлийн нэр оруулна уу." };
  const period = readPeriod(meta.periodKind, meta.year, meta.period);
  if (!period) return { ok: false, message: "Хугацаагаа зөв сонгоно уу." };
  const title = meta.title.trim() || meta.name.replace(/\.[^.]+$/, "");
  const supabase = await createClient();

  let typeId = meta.typeId;
  if (!typeId) {
    const { data: found } = await supabase.from("report_types").select("id").eq("name", newType).maybeSingle();
    if (found) typeId = found.id;
    else {
      const { data: created, error: typeErr } = await supabase.from("report_types").insert({ name: newType }).select("id").single();
      if (typeErr) return { ok: false, message: dbError(typeErr) };
      typeId = created.id;
    }
  }

  const path = `${period.start.slice(0, 4)}/${randomUUID()}-${storageSafe(meta.name)}`;
  const { data: row, error } = await supabase
    .from("reports")
    .insert({
      type_id: typeId,
      period_kind: period.kind,
      period_start: period.start,
      title: title.slice(0, 200),
      note: meta.note?.trim().slice(0, 1000) || null,
      name: meta.name.slice(0, 255),
      storage_path: path,
      mime_type: meta.type || null,
      size_bytes: Math.round(meta.size),
    })
    .select("id")
    .single();
  if (error) return { ok: false, message: dbError(error) };

  const { data, error: signErr } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (signErr || !data) {
    await supabase.from("reports").delete().eq("id", row.id);
    return { ok: false, message: "Байршуулах эрх авахад алдаа гарлаа. Дахин оролдоно уу." };
  }
  return { ok: true, id: row.id, signedUrl: data.signedUrl };
}

/** Step 2: keep the row if the bytes arrived, otherwise remove it. */
export async function finishReportUpload(id: string, uploaded: boolean): Promise<void> {
  await requireMe(["admin"]);
  const supabase = await createClient();
  if (!uploaded) await supabase.from("reports").delete().eq("id", id);
  revalidate();
}

export async function updateReport(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe(["admin"]);
  const title = field(fd, "title");
  if (!title) return fail("Гарчгийг оруулна уу.");
  const period = readPeriod(field(fd, "period_kind"), Number(field(fd, "year")), Number(field(fd, "period") || 1));
  if (!period) return fail("Хугацаагаа зөв сонгоно уу.");

  const supabase = await createClient();
  const { error } = await supabase
    .from("reports")
    .update({
      title: title.slice(0, 200),
      type_id: field(fd, "type_id"),
      period_kind: period.kind,
      period_start: period.start,
      note: optional(fd, "note"),
    })
    .eq("id", field(fd, "id"));
  if (error) return fail(dbError(error));
  revalidate();
  redirect(field(fd, "back") || "/admin/reports");
}

/** Stored object first, then the row. */
export async function deleteReport(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe(["admin"]);
  const id = field(fd, "id");
  const supabase = await createClient();
  const { data: row } = await supabase.from("reports").select("storage_path").eq("id", id).maybeSingle();
  if (!row) return fail("Тайлан олдсонгүй.");
  const { error: rmErr } = await supabase.storage.from(BUCKET).remove([row.storage_path]);
  if (rmErr) return fail("Файлыг устгаж чадсангүй. Дахин оролдоно уу.");
  const { error } = await supabase.from("reports").delete().eq("id", id);
  if (error) return fail(dbError(error));
  revalidate();
  return ok("Устгагдлаа.");
}

// ---------------------------------------------------------------- report types

export async function createReportType(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe(["admin"]);
  const name = field(fd, "name");
  if (!name) return fail("Төрлийн нэрийг оруулна уу.");
  const supabase = await createClient();
  const { error } = await supabase.from("report_types").insert({ name: name.slice(0, 120) });
  if (error) return fail(dbError(error));
  revalidate();
  return ok((await getT())("«{name}» нэмэгдлээ.", { name }));
}

export async function renameReportType(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe(["admin"]);
  const name = field(fd, "name");
  if (!name) return fail("Төрлийн нэрийг оруулна уу.");
  const supabase = await createClient();
  const { error } = await supabase.from("report_types").update({ name: name.slice(0, 120) }).eq("id", field(fd, "id"));
  if (error) return fail(dbError(error));
  revalidate();
  return ok("Хадгаллаа.");
}

export async function toggleReportType(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe(["admin"]);
  const supabase = await createClient();
  const { error } = await supabase
    .from("report_types")
    .update({ is_active: field(fd, "active") === "1" })
    .eq("id", field(fd, "id"));
  if (error) return fail(dbError(error));
  revalidate();
  return ok("Хадгаллаа.");
}

/** Only a type with no reports can be deleted; otherwise deactivate it. */
export async function deleteReportType(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe(["admin"]);
  const id = field(fd, "id");
  const supabase = await createClient();
  const { count } = await supabase.from("reports").select("id", { count: "exact", head: true }).eq("type_id", id);
  if (count) return fail((await getT())("Энэ төрөлд {n} тайлан байгаа тул устгах боломжгүй. Идэвхгүй болгоно уу.", { n: count }));
  const { error } = await supabase.from("report_types").delete().eq("id", id);
  if (error) return fail(dbError(error));
  revalidate();
  return ok("Устгагдлаа.");
}
