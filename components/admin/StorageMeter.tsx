import type { StorageUsage } from "@/lib/storage/usage";
import { fmtBytes } from "@/lib/work/format";
import { getT } from "@/lib/i18n/server";

/** Storage quota bar: green < 80%, amber 80–95%, red ≥ 95%. */
export async function StorageMeter({ usage }: { usage: StorageUsage }) {
  const t = await getT();
  const pct = usage.quota ? (usage.used / usage.quota) * 100 : 0;
  const tone = pct >= 95 ? "red" : pct >= 80 ? "amber" : "ok";
  const bar = { ok: "from-brand-blue to-brand-violet", amber: "from-amber-400 to-amber-500", red: "from-red-500 to-red-600" }[tone];

  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-ink">{t("Хадгалах сан")}</p>
        <p className="text-sm text-muted">
          <span className="font-semibold text-ink">{fmtBytes(usage.used)}</span> / {fmtBytes(usage.quota)} · {pct < 1 && usage.used > 0 ? "<1" : Math.round(pct)}%
        </p>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-track" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={t("Хадгалах сангийн ашиглалт")}>
        <div className={`h-full rounded-full bg-gradient-to-r ${bar}`} style={{ width: `${Math.min(100, Math.max(pct, usage.used ? 1 : 0))}%` }} />
      </div>
      <p className="mt-2 text-xs text-muted">
        {usage.parts.map((p) => `${t(p.label)}: ${fmtBytes(p.bytes)} (${p.count})`).join(" · ")}
      </p>
      {tone !== "ok" && (
        <p className={`mt-2 rounded-lg px-3 py-2 text-xs font-medium ${tone === "red" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
          {tone === "red"
            ? t("Хадгалах сан бараг дүүрсэн — шинэ файл байршуулж чадахгүй болно. Хэрэггүй файлаа устгах эсвэл Supabase Pro (100 GB) руу шилжинэ үү.")
            : t("Хадгалах сангийн 80%-иас их ашиглагдсан. Том файлуудаа шалгаж, давхардсан, хэрэггүйг нь устгана уу.")}
        </p>
      )}
    </div>
  );
}
