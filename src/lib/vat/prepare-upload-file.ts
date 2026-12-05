/**
 * Client-side prep for VAT evidence uploads (invoice / receipt photos).
 * Handles mobile quirks: empty MIME, HEIC from iPhone, oversized camera shots.
 * Does not change tax-month logic — only normalizes the File before POST.
 */

import {
  VAT_UPLOAD_MAX_BYTES,
  sniffVatUploadBytes,
  sniffVatUploadFromMeta,
  vatUploadNameLower,
  vatUploadTypeLower,
  type VatSniffedKind,
} from "@/lib/vat/upload-sniff";

export {
  VAT_UPLOAD_MAX_BYTES,
  isHeicUpload,
  isPdfUpload,
  sniffVatUploadBytes,
} from "@/lib/vat/upload-sniff";

/** Long edge for docs — keeps invoice text readable on phone photos. */
export const VAT_IMAGE_MAX_EDGE = 2400;
export const VAT_JPEG_QUALITY = 0.85;
/** Skip recompress when already small enough and not HEIC. */
export const VAT_IMAGE_SKIP_COMPRESS_BYTES = 1.5 * 1024 * 1024;

export const VAT_FILE_ACCEPT_ATTR =
  "image/*,image/heic,image/heif,.heic,.heif,.jpg,.jpeg,.png,.webp,application/pdf,.pdf";

export class VatUploadPrepareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VatUploadPrepareError";
  }
}

const REJECT_EXT =
  /\.(docx?|xlsx?|pptx?|zip|rar|7z|exe|apk|mp4|mov|avi|mkv|mp3|wav|txt|csv|json|html?)$/i;

/**
 * Broad mobile-friendly acceptance before prepare.
 * Empty MIME is allowed when the name has no bad extension (Android/LINE).
 */
export function isVatUploadCandidate(file: File): boolean {
  if (file.size <= 0) return false;
  const type = vatUploadTypeLower(file);
  const name = vatUploadNameLower(file);
  if (REJECT_EXT.test(name)) return false;
  if (type === "application/pdf") return true;
  if (type.startsWith("image/")) return true;
  if (
    name.endsWith(".jpg") ||
    name.endsWith(".jpeg") ||
    name.endsWith(".png") ||
    name.endsWith(".webp") ||
    name.endsWith(".pdf") ||
    name.endsWith(".heic") ||
    name.endsWith(".heif") ||
    name.endsWith(".gif") ||
    name.endsWith(".bmp") ||
    name.endsWith(".tif") ||
    name.endsWith(".tiff")
  ) {
    return true;
  }
  // Android / LINE often omit type and use IMG_… with no extension.
  return type === "" || type === "application/octet-stream";
}

export async function sniffVatUploadFile(file: File): Promise<VatSniffedKind> {
  const fromMeta = sniffVatUploadFromMeta(file);
  if (fromMeta) return fromMeta;
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  return sniffVatUploadBytes(head);
}

function replaceExt(name: string, ext: string): string {
  const base = name.replace(/\.[^.]+$/, "") || "document";
  return `${base}.${ext}`;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("decode"));
    img.src = url;
  });
}

async function decodeToBitmap(
  blob: Blob
): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(blob);
    } catch {
      // fall through — HEIC often fails here outside Safari
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    return await loadImageElement(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasFromSource(
  source: ImageBitmap | HTMLImageElement,
  maxEdge: number
): HTMLCanvasElement {
  const width =
    "naturalWidth" in source
      ? source.naturalWidth || source.width
      : source.width;
  const height =
    "naturalHeight" in source
      ? source.naturalHeight || source.height
      : source.height;
  if (!width || !height) {
    throw new VatUploadPrepareError("ไม่สามารถอ่านขนาดรูปได้");
  }
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new VatUploadPrepareError("เบราว์เซอร์ไม่รองรับการแปลงรูป");
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  return canvas;
}

function canvasToJpegFile(
  canvas: HTMLCanvasElement,
  fileName: string,
  quality: number
): Promise<File> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new VatUploadPrepareError("แปลงรูปไม่สำเร็จ"));
          return;
        }
        resolve(
          new File([blob], replaceExt(fileName, "jpg"), {
            type: "image/jpeg",
            lastModified: Date.now(),
          })
        );
      },
      "image/jpeg",
      quality
    );
  });
}

async function heicToJpegBlob(file: File, quality: number): Promise<Blob> {
  // Prefer native decode (Safari / some iOS WebViews) before loading heic2any.
  try {
    const bitmap = await decodeToBitmap(file);
    try {
      const canvas = canvasFromSource(bitmap, VAT_IMAGE_MAX_EDGE);
      return await canvasToJpegFile(canvas, file.name || "photo.jpg", quality);
    } finally {
      if (typeof ImageBitmap !== "undefined" && bitmap instanceof ImageBitmap) {
        bitmap.close();
      }
    }
  } catch {
    // continue to heic2any
  }

  const mod = await import("heic2any");
  const heic2any = mod.default;
  const result = await heic2any({
    blob: file,
    toType: "image/jpeg",
    quality,
  });
  const blob = Array.isArray(result) ? result[0] : result;
  if (!(blob instanceof Blob)) {
    throw new VatUploadPrepareError(
      "แปลงไฟล์ HEIC ไม่สำเร็จ กรุณาบันทึกเป็น JPG แล้วลองใหม่"
    );
  }
  return blob;
}

async function compressImageFile(
  file: File,
  kind: VatSniffedKind
): Promise<File> {
  const quality = VAT_JPEG_QUALITY;
  let sourceBlob: Blob = file;

  if (kind === "heic") {
    sourceBlob = await heicToJpegBlob(file, quality);
    // Native path already returns a resized JPEG File.
    if (sourceBlob instanceof File && sourceBlob.type === "image/jpeg") {
      if (sourceBlob.size > VAT_UPLOAD_MAX_BYTES) {
        throw new VatUploadPrepareError(
          `ไฟล์ใหญ่เกินไป (สูงสุด ${Math.floor(VAT_UPLOAD_MAX_BYTES / (1024 * 1024))} MB หลังลดขนาด)`
        );
      }
      return sourceBlob;
    }
  } else if (
    file.size <= VAT_IMAGE_SKIP_COMPRESS_BYTES &&
    (kind === "jpeg" || kind === "png" || kind === "webp") &&
    file.size <= VAT_UPLOAD_MAX_BYTES
  ) {
    const type =
      kind === "jpeg"
        ? "image/jpeg"
        : kind === "png"
          ? "image/png"
          : "image/webp";
    if (file.type === type) return file;
    return new File(
      [file],
      replaceExt(file.name || "photo", kind === "jpeg" ? "jpg" : kind),
      {
        type,
        lastModified: file.lastModified,
      }
    );
  }

  let bitmap: ImageBitmap | HTMLImageElement;
  try {
    bitmap = await decodeToBitmap(sourceBlob);
  } catch {
    throw new VatUploadPrepareError(
      kind === "heic"
        ? "แปลงไฟล์ HEIC ไม่สำเร็จ กรุณาบันทึกเป็น JPG แล้วลองใหม่"
        : "ไม่สามารถอ่านไฟล์รูปได้ กรุณาลองเป็น JPG หรือ PDF"
    );
  }

  try {
    const canvas = canvasFromSource(bitmap, VAT_IMAGE_MAX_EDGE);
    const out = await canvasToJpegFile(
      canvas,
      file.name || "photo.jpg",
      quality
    );
    if (out.size > VAT_UPLOAD_MAX_BYTES) {
      const canvas2 = canvasFromSource(bitmap, 1800);
      const out2 = await canvasToJpegFile(
        canvas2,
        file.name || "photo.jpg",
        0.72
      );
      if (out2.size > VAT_UPLOAD_MAX_BYTES) {
        throw new VatUploadPrepareError(
          `ไฟล์ใหญ่เกินไป (สูงสุด ${Math.floor(VAT_UPLOAD_MAX_BYTES / (1024 * 1024))} MB หลังลดขนาด)`
        );
      }
      return out2;
    }
    return out;
  } finally {
    if (typeof ImageBitmap !== "undefined" && bitmap instanceof ImageBitmap) {
      bitmap.close();
    }
  }
}

/**
 * Normalize a user-picked file for `/api/vat/register/.../files`.
 * PDFs pass through; images become JPEG (HEIC converted) and are resized.
 */
export async function prepareVatUploadFile(file: File): Promise<File> {
  if (!file || file.size <= 0) {
    throw new VatUploadPrepareError("ไม่พบไฟล์ที่เลือก");
  }
  if (!isVatUploadCandidate(file)) {
    throw new VatUploadPrepareError(
      "รองรับเฉพาะรูปภาพ (JPG, PNG, WEBP, HEIC) หรือ PDF"
    );
  }

  const kind = await sniffVatUploadFile(file);

  if (kind === "pdf") {
    if (file.size > VAT_UPLOAD_MAX_BYTES) {
      throw new VatUploadPrepareError(
        `ไฟล์ PDF ใหญ่เกินไป (สูงสุด ${Math.floor(VAT_UPLOAD_MAX_BYTES / (1024 * 1024))} MB)`
      );
    }
    if (file.type === "application/pdf") return file;
    return new File([file], replaceExt(file.name || "document", "pdf"), {
      type: "application/pdf",
      lastModified: file.lastModified,
    });
  }

  if (kind === "unknown") {
    try {
      return await compressImageFile(file, "jpeg");
    } catch {
      throw new VatUploadPrepareError(
        "ไม่รองรับไฟล์นี้ รองรับรูปภาพหรือ PDF เท่านั้น"
      );
    }
  }

  if (kind === "jpeg" || kind === "png" || kind === "webp" || kind === "heic") {
    try {
      return await compressImageFile(file, kind);
    } catch (err) {
      if (err instanceof VatUploadPrepareError) throw err;
      throw new VatUploadPrepareError(
        kind === "heic"
          ? "แปลงไฟล์ HEIC ไม่สำเร็จ กรุณาบันทึกเป็น JPG แล้วลองใหม่"
          : "เตรียมไฟล์รูปไม่สำเร็จ กรุณาลองใหม่"
      );
    }
  }

  throw new VatUploadPrepareError(
    "รองรับเฉพาะรูปภาพ (JPG, PNG, WEBP, HEIC) หรือ PDF"
  );
}
