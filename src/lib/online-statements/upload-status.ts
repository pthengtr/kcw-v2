export type OnlineUploadStatus = "pending" | "applied" | "rejected" | string;

export type OnlineUploadAlertRow = {
  format: string;
  shop: string | null;
  original_filename: string;
  status: string;
  created_at: string;
};

export function uploadStatusLabel(status: OnlineUploadStatus): string {
  if (status === "pending") return "รอเครื่อง HQ";
  if (status === "applied") return "เข้ารายงานแล้ว";
  if (status === "rejected") return "ไม่เข้ารายงาน";
  return status;
}

function uploadIdentity(row: OnlineUploadAlertRow): string {
  return `${row.format}\0${row.shop ?? ""}\0${row.original_filename}`;
}

function uploadedAt(row: OnlineUploadAlertRow): number {
  return Date.parse(row.created_at);
}

/**
 * Keep failed or pending uploads on the warning list unless a later upload
 * of the same shop file already entered the report. History rows stay in
 * the table; this only decides what the page still needs to warn about.
 */
export function uploadAlertsStillOpen<T extends OnlineUploadAlertRow>(
  uploads: T[],
  replacements: readonly OnlineUploadAlertRow[] = uploads
): T[] {
  const latestApplied = new Map<string, number>();
  for (const row of replacements) {
    if (row.status !== "applied") continue;
    const at = uploadedAt(row);
    if (!Number.isFinite(at)) continue;
    const key = uploadIdentity(row);
    const previous = latestApplied.get(key);
    if (previous == null || at > previous) latestApplied.set(key, at);
  }

  return uploads.filter((row) => {
    if (row.status === "applied") return false;
    const replacedAt = latestApplied.get(uploadIdentity(row));
    if (replacedAt == null) return true;
    const at = uploadedAt(row);
    return !Number.isFinite(at) || replacedAt <= at;
  });
}

/** Worker message when the temp file was named `*.upload` and openpyxl refused it. */
export function describeUploadFailure(error: string | null | undefined): string | null {
  const text = error?.trim() ?? "";
  if (!text) return null;
  if (text.includes(".upload file format")) {
    return "รับไฟล์แล้ว แต่เครื่อง HQ เปิดไฟล์ไม่สำเร็จ จึงยังไม่ขึ้นในรายงาน";
  }
  if (text.includes("decimal.ConversionSyntax")) {
    return "รับไฟล์แล้ว แต่เครื่อง HQ อ่านยอดในไฟล์ TikTok ไม่สำเร็จ จึงยังไม่ขึ้นในรายงาน";
  }
  return text;
}
