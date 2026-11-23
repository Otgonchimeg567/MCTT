"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dbError, fail, field, ok, optional, type ActionState } from "@/lib/work/action";
import { uploadProblem } from "@/lib/storage/limits";
import { getT } from "@/lib/i18n/server";

const BUCKET = "work-files";

/** Storage keys must be ASCII; the original (e.g. Cyrillic) name is kept in files.name. */
function storageSafe(name: string) {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot).replace(/[^A-Za-z0-9.]/g, "").slice(0, 12) : "";
  const base = (dot > 0 ? name.slice(0, dot) : name).replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
  return `${base || "file"}${ext}`;
}

export type UploadMeta = {
  name: string;
  size: number;
  type: string;
  folderId: string | null;
  taskId: string | null;
  workLogId: string | null;
  project: string | null;
};

/**
 * Step 1 of an upload: create the metadata row (Storage read access goes through it) and a one-time signed
 * upload URL for "<my id>/<uuid>-<name>". Both run as the user, so RLS on files and storage.objects decides.
 * The browser then sends the bytes straight to Storage — they never pass through this server.
 */
export async function prepareUpload(meta: UploadMeta): Promise<{ ok: false; message: string } | { ok: true; id: string; signedUrl: string }> {
  const me = await requireMe();
  const problem = uploadProblem(meta.name, meta.size);
  if (problem) return { ok: false, message: problem };

  const path = `${me.id}/${randomUUID()}-${storageSafe(meta.name)}`;
  const supabase = await createClient();
  const { data: row, error } = await supabase
    .from("files")
    .insert({
      name: meta.name.slice(0, 255),
      storage_path: path,
      mime_type: meta.type || null,
      size_bytes: Math.round(meta.size),
      folder_id: meta.folderId || null,
      task_id: meta.taskId || null,
      work_log_id: meta.workLogId || null,
      project: meta.project?.trim().slice(0, 120) || null,
    })
    .select("id")
    .single();
  if (error) return { ok: false, message: dbError(error) };

  const { data, error: signErr } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (signErr || !data) {
    await supabase.from("files").delete().eq("id", row.id);
    return { ok: false, message: "Байршуулах эрх авахад алдаа гарлаа. Дахин оролдоно уу." };
  }
  return { ok: true, id: row.id, signedUrl: data.signedUrl };
}

/** Step 2: keep the row if the bytes arrived, otherwise remove it so no empty entry is left behind. */
export async function finishUpload(id: string, uploaded: boolean): Promise<void> {
  await requireMe();
  const supabase = await createClient();
  if (!uploaded) await supabase.from("files").delete().eq("id", id);
  revalidatePath("/admin/files");
}

export async function updateFile(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe();
  const name = field(fd, "name");
  if (!name) return fail("Файлын нэрийг оруулна уу.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("files")
    .update({ name: name.slice(0, 255), folder_id: optional(fd, "folder_id"), project: optional(fd, "project") })
    .eq("id", field(fd, "id"))
    .select("id");
  if (error) return fail(dbError(error));
  if (!data?.length) return fail("Танд энэ файлыг засах эрх байхгүй.");
  revalidatePath("/admin/files");
  return ok("Хадгаллаа.");
}

/** Object first (its delete policy needs the files row to still exist), then the row. */
export async function deleteFile(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe();
  const id = field(fd, "id");
  const supabase = await createClient();
  const { data: file } = await supabase.from("files").select("storage_path").eq("id", id).maybeSingle();
  if (!file) return fail("Файл олдсонгүй.");

  const { data: removed, error: rmErr } = await supabase.storage.from(BUCKET).remove([file.storage_path]);
  if (rmErr || !removed?.length) return fail("Танд энэ файлыг устгах эрх байхгүй.");

  const { error } = await supabase.from("files").delete().eq("id", id);
  if (error) return fail(dbError(error));
  revalidatePath("/admin/files");
  return ok("Файл устгагдлаа.");
}

export type Duplicate = { name: string; size: number; createdAt: string; folderName: string | null };

/** Files the user can already see with the same name and size as ones about to be uploaded. */
export async function findDuplicates(items: { name: string; size: number }[]): Promise<Duplicate[]> {
  await requireMe();
  const names = [...new Set(items.map((i) => i.name.slice(0, 255)))].slice(0, 100);
  if (!names.length) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("files")
    .select("name, size_bytes, created_at, folders(name)")
    .in("name", names)
    .order("created_at", { ascending: false })
    .returns<{ name: string; size_bytes: number; created_at: string; folders: { name: string } | null }[]>();
  return (data ?? [])
    .filter((f) => items.some((i) => i.name === f.name && i.size === Number(f.size_bytes)))
    .map((f) => ({ name: f.name, size: Number(f.size_bytes), createdAt: f.created_at, folderName: f.folders?.name ?? null }));
}

const cleanIds = (ids: string[]) => [...new Set(ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 200);

export type BulkResult = { ok: boolean; message: string };

/** RLS silently skips rows the user may not change; the count tells them how many actually moved. */
export async function moveFiles(ids: string[], folderId: string | null): Promise<BulkResult> {
  await requireMe();
  const list = cleanIds(ids);
  if (!list.length) return { ok: false, message: "Файл сонгоно уу." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("files").update({ folder_id: folderId || null }).in("id", list).select("id");
  if (error) return { ok: false, message: dbError(error) };
  revalidatePath("/admin/files");
  const n = data?.length ?? 0;
  const t = await getT();
  return {
    ok: n > 0,
    message: n === list.length ? t("{n} файл зөөгдлөө.", { n }) : t("{total}-аас {n} файл зөөгдлөө (бусдад нь эрх байхгүй).", { total: list.length, n }),
  };
}

export async function deleteFiles(ids: string[]): Promise<BulkResult> {
  await requireMe();
  const list = cleanIds(ids);
  if (!list.length) return { ok: false, message: "Файл сонгоно уу." };
  const supabase = await createClient();
  const { data: rows } = await supabase.from("files").select("id, storage_path").in("id", list);
  let n = 0;
  for (const f of rows ?? []) {
    const { data: removed, error: rmErr } = await supabase.storage.from(BUCKET).remove([f.storage_path]);
    if (rmErr || !removed?.length) continue;
    const { error } = await supabase.from("files").delete().eq("id", f.id);
    if (!error) n++;
  }
  revalidatePath("/admin/files");
  const t = await getT();
  return {
    ok: n > 0,
    message: n === list.length ? t("{n} файл устгагдлаа.", { n }) : t("{total}-аас {n} файл устгагдлаа (бусдад нь эрх байхгүй).", { total: list.length, n }),
  };
}

/** Short-lived signed links for a browser-side ZIP. */
export async function getDownloadUrls(ids: string[]): Promise<{ name: string; url: string }[]> {
  await requireMe();
  const list = cleanIds(ids);
  if (!list.length) return [];
  const supabase = await createClient();
  const { data: rows } = await supabase.from("files").select("name, storage_path").in("id", list);
  if (!rows?.length) return [];
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(rows.map((r) => r.storage_path), 300);
  const byPath = new Map((data ?? []).filter((d) => d.signedUrl && !d.error).map((d) => [d.path, d.signedUrl]));
  return rows.flatMap((r) => (byPath.get(r.storage_path) ? [{ name: r.name as string, url: byPath.get(r.storage_path)! }] : []));
}

export async function createFolder(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe();
  const name = field(fd, "name");
  if (!name) return fail("Хавтасны нэрийг оруулна уу.");
  const supabase = await createClient();
  const { error } = await supabase.from("folders").insert({ name: name.slice(0, 120) });
  if (error) return fail(dbError(error));
  revalidatePath("/admin/files");
  return ok("Хавтас үүслээ.");
}

export async function renameFolder(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe();
  const name = field(fd, "name");
  if (!name) return fail("Хавтасны нэрийг оруулна уу.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("folders").update({ name: name.slice(0, 120) }).eq("id", field(fd, "id")).select("id");
  if (error) return fail(dbError(error));
  if (!data?.length) return fail("Зөвхөн хавтас үүсгэгч эсвэл админ нэрийг солино.");
  revalidatePath("/admin/files");
  return ok("Хавтасны нэр солигдлоо.");
}

/** Files in the folder are kept and simply become unfiled (folder_id → null). */
export async function deleteFolder(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.from("folders").delete().eq("id", field(fd, "id")).select("id");
  if (error) return fail(dbError(error));
  if (!data?.length) return fail("Зөвхөн хавтас үүсгэгч эсвэл админ устгана.");
  revalidatePath("/admin/files");
  redirect("/admin/files");
}
