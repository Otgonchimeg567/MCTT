import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";

/** Short-lived signed link, issued as the signed-in user: RLS on files/storage decides whether it's allowed. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: file } = await supabase.from("files").select("name, storage_path").eq("id", id).maybeSingle();
  const t = await getT();
  if (!file) return new NextResponse(t("Файл олдсонгүй эсвэл танд үзэх эрх байхгүй."), { status: 404 });

  // ?inline=1 — open in the browser (preview) instead of forcing a download.
  const inline = new URL(request.url).searchParams.get("inline") === "1";
  const { data, error } = inline
    ? await supabase.storage.from("work-files").createSignedUrl(file.storage_path, 300)
    : await supabase.storage.from("work-files").createSignedUrl(file.storage_path, 60, { download: file.name });
  if (error || !data) return new NextResponse(t("Татах холбоос үүсгэж чадсангүй."), { status: 500 });
  return NextResponse.redirect(data.signedUrl);
}
