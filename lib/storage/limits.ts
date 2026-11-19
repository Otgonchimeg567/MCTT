/** Upload limits shared by the work-files and HR uploaders (client and server). */

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
/** PDFs larger than this get a "scan at a lower resolution" hint (still allowed). */
export const LARGE_PDF_BYTES = 10 * 1024 * 1024;

/** Office documents, PDFs, images, archives and plain text — nothing executable or video. */
export const ALLOWED_EXTENSIONS = [
  "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "rtf", "txt", "csv",
  "jpg", "jpeg", "png", "gif", "webp", "heic", "tif", "tiff",
  "zip", "rar", "7z",
] as const;

/** For <input accept>. */
export const ACCEPT_ATTR = ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(",");

export function extOf(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Error message when the file can't be uploaded, otherwise null. */
export function uploadProblem(name: string, size: number): string | null {
  if (!name || !(size > 0)) return "Файлаа сонгоно уу.";
  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(extOf(name)))
    return "Энэ төрлийн файл зөвшөөрөгдөхгүй (PDF, Word, Excel, зураг, ZIP л болно).";
  if (size > MAX_UPLOAD_BYTES) return "Файлын хэмжээ 50 MB-аас ихгүй байна.";
  return null;
}

/** Storage quota in bytes — Supabase Free = 1 GB; set STORAGE_QUOTA_MB after upgrading. Server only. */
export function storageQuotaBytes() {
  const mb = Number(process.env.STORAGE_QUOTA_MB);
  return (Number.isFinite(mb) && mb > 0 ? mb : 1024) * 1024 * 1024;
}

const COMPRESS_FROM = 1024 * 1024;
const MAX_SIDE = 2000;

/**
 * Browser only: shrink large photos (JPG/PNG/WebP over 1 MB) to ≤2000px JPEG 80% before upload.
 * Returns the original file when it isn't a large photo or compression doesn't help.
 */
export async function compressImage(file: File): Promise<File> {
  if (file.size < COMPRESS_FROM || !/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff"; // PNG transparency → white instead of black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.8));
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  }
}
