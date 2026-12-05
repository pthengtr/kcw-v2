/**
 * Shared VAT upload sniffing (safe on server and client).
 * Used to accept empty MIME from Android/LINE and map to a storage extension.
 */

export const VAT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

export type VatSniffedKind = "jpeg" | "png" | "webp" | "pdf" | "heic" | "unknown";

export function vatUploadNameLower(file: { name?: string }): string {
  return (file.name || "").toLowerCase();
}

export function vatUploadTypeLower(file: { type?: string }): string {
  return (file.type || "").toLowerCase();
}

export function isHeicUpload(file: { name?: string; type?: string }): boolean {
  const type = vatUploadTypeLower(file);
  if (
    type === "image/heic" ||
    type === "image/heif" ||
    type === "image/heic-sequence" ||
    type === "image/heif-sequence"
  ) {
    return true;
  }
  const name = vatUploadNameLower(file);
  return name.endsWith(".heic") || name.endsWith(".heif");
}

export function isPdfUpload(file: { name?: string; type?: string }): boolean {
  return (
    vatUploadTypeLower(file) === "application/pdf" ||
    vatUploadNameLower(file).endsWith(".pdf")
  );
}

/** Magic-byte sniff for empty MIME (common on Android gallery / LINE). */
export function sniffVatUploadBytes(bytes: Uint8Array): VatSniffedKind {
  if (bytes.length >= 4) {
    if (
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46
    ) {
      return "pdf";
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "jpeg";
    }
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return "png";
    }
  }
  if (bytes.length >= 12) {
    const riff =
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46;
    const webp =
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50;
    if (riff && webp) return "webp";

    const ftyp =
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70;
    if (ftyp) {
      const brand = String.fromCharCode(
        bytes[8] ?? 0,
        bytes[9] ?? 0,
        bytes[10] ?? 0,
        bytes[11] ?? 0
      ).toLowerCase();
      if (
        brand === "heic" ||
        brand === "heif" ||
        brand === "mif1" ||
        brand === "msf1" ||
        brand === "heix" ||
        brand === "hevc" ||
        brand === "heim" ||
        brand === "heis"
      ) {
        return "heic";
      }
    }
  }
  return "unknown";
}

export function sniffVatUploadFromMeta(file: {
  name?: string;
  type?: string;
}): VatSniffedKind | null {
  if (isHeicUpload(file)) return "heic";
  if (isPdfUpload(file)) return "pdf";
  const type = vatUploadTypeLower(file);
  if (type === "image/jpeg") return "jpeg";
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  const name = vatUploadNameLower(file);
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "jpeg";
  if (name.endsWith(".png")) return "png";
  if (name.endsWith(".webp")) return "webp";
  if (name.endsWith(".pdf")) return "pdf";
  if (name.endsWith(".heic") || name.endsWith(".heif")) return "heic";
  return null;
}

export function vatSniffedExt(kind: VatSniffedKind): string | null {
  switch (kind) {
    case "jpeg":
      return "jpg";
    case "png":
      return "png";
    case "webp":
      return "webp";
    case "pdf":
      return "pdf";
    default:
      return null;
  }
}

export function vatSniffedContentType(kind: VatSniffedKind): string | null {
  switch (kind) {
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "pdf":
      return "application/pdf";
    default:
      return null;
  }
}

/** Thai API / UI messages for rejected uploads. */
export function vatUploadRejectMessage(kind: VatSniffedKind | "too_large" | "empty" | "invalid"): string {
  switch (kind) {
    case "too_large":
      return `ไฟล์ใหญ่เกินไป (สูงสุด ${Math.floor(VAT_UPLOAD_MAX_BYTES / (1024 * 1024))} MB)`;
    case "empty":
      return "ไม่พบไฟล์ที่เลือก";
    case "heic":
      return "ไฟล์ HEIC ยังไม่ได้แปลง กรุณาลองใหม่อีกครั้ง หรือบันทึกเป็น JPG ก่อนอัปโหลด";
    case "invalid":
    case "unknown":
      return "รองรับเฉพาะรูปภาพ (JPG, PNG, WEBP) หรือ PDF";
    default:
      return "อัปโหลดไม่สำเร็จ";
  }
}
