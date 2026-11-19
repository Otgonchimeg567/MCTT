import "server-only";
import { getDb } from "@/lib/server/db";
import { storageQuotaBytes } from "./limits";

export type StorageUsage = { used: number; quota: number; files: number; parts: { label: string; bytes: number; count: number }[] };

/** Sum size_bytes of a table in pages (PostgREST caps a response at 1000 rows). */
async function sumTable(table: string): Promise<{ bytes: number; count: number }> {
  const db = getDb();
  let bytes = 0;
  let count = 0;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select("size_bytes").range(from, from + 999);
    if (error) throw error;
    for (const r of data ?? []) bytes += Number(r.size_bytes) || 0;
    count += data?.length ?? 0;
    if (!data || data.length < 1000) break;
  }
  return { bytes, count };
}

/** Admin-only overview of how much of the Storage quota the work files and HR documents use. */
export async function getStorageUsage(): Promise<StorageUsage> {
  const none = () => ({ bytes: 0, count: 0 }); // optional tables may not exist yet
  const [work, hr, reports] = await Promise.all([sumTable("files"), sumTable("employee_documents").catch(none), sumTable("reports").catch(none)]);
  const parts = [
    { label: "Ажлын файл", ...work },
    { label: "Хувийн хэрэг", ...hr },
    { label: "Тайлан", ...reports },
  ];
  return { used: work.bytes + hr.bytes + reports.bytes, quota: storageQuotaBytes(), files: work.count + hr.count + reports.count, parts };
}
