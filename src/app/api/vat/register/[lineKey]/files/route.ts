import { NextResponse } from "next/server";
import { z } from "zod";

import { requireVatRegisterRead, requireVatRegisterWrite } from "@/lib/vat/access";
import { isIssuedToBill, monthStartIso } from "@/lib/vat/register";
import {
  findVatRegisterLine,
  healVatLineEvidenceIfOrphaned,
} from "@/lib/vat/register-queries";
import type { VatExpenseImage, VatFileKind, VatRegisterFile } from "@/lib/vat/register";
import {
  VAT_UPLOAD_MAX_BYTES,
  sniffVatUploadBytes,
  sniffVatUploadFromMeta,
  vatSniffedContentType,
  vatSniffedExt,
  vatUploadRejectMessage,
  type VatSniffedKind,
} from "@/lib/vat/upload-sniff";
import { createAdminClient } from "@/lib/supabase/admin";

const LINE_KEY = /^[a-f0-9]{32}$/;
const BUCKET = "vat-documents";
const EXPENSE_BUCKET = "pictures";

async function resolveUploadKind(file: File): Promise<VatSniffedKind> {
  const fromMeta = sniffVatUploadFromMeta(file);
  if (fromMeta) return fromMeta;
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  return sniffVatUploadBytes(head);
}

async function ensureEvidence(
  supabase: ReturnType<typeof createAdminClient>,
  line: NonNullable<Awaited<ReturnType<typeof findVatRegisterLine>>>,
  userId: string
) {
  const { error } = await supabase.schema("ops").from("vat_line_evidence").upsert(
    {
      line_key: line.line_key,
      branch: line.branch,
      side: line.side,
      doc_type: line.sheet,
      bill_no: line.bill_no,
      bill_date: line.bill_date,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "line_key", ignoreDuplicates: true }
  );
  if (error) throw error;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ lineKey: string }> }
) {
  const permCheck = await requireVatRegisterRead();
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  const { lineKey } = await context.params;
  if (!LINE_KEY.test(lineKey)) {
    return NextResponse.json({ error: "รายการไม่ถูกต้อง" }, { status: 400 });
  }

  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "เดือนไม่ถูกต้อง" }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const line = await findVatRegisterLine(supabase, lineKey, month);
    if (!line) {
      return NextResponse.json({ error: "ไม่พบรายการ" }, { status: 404 });
    }

    // Bill edits change line_key; pull orphaned uploads onto this key when empty.
    await healVatLineEvidenceIfOrphaned(supabase, line);

    const { data, error } = await supabase
      .schema("ops")
      .from("vat_line_files")
      .select("id, kind, storage_path, content_type, uploaded_at")
      .eq("line_key", lineKey)
      .order("uploaded_at", { ascending: true });
    if (error) throw error;

    const files: VatRegisterFile[] = [];
    for (const row of data ?? []) {
      const record = row as {
        id: string;
        kind: VatFileKind;
        storage_path: string;
        content_type: string | null;
        uploaded_at: string;
      };
      const signed = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(record.storage_path, 60 * 60);
      if (signed.error || !signed.data?.signedUrl) continue;
      files.push({
        id: record.id,
        kind: record.kind,
        url: signed.data.signedUrl,
        content_type: record.content_type,
        uploaded_at: record.uploaded_at,
      });
    }

    const expenseFiles: VatExpenseImage[] = [];
    if (line.source_ref) {
      const folder = `public/expense_receipts/${line.source_ref}`;
      const listed = await supabase.storage.from(EXPENSE_BUCKET).list(folder);
      if (!listed.error) {
        for (const item of listed.data ?? []) {
          if (!item.name || item.name.endsWith("/")) continue;
          const path = `${folder}/${item.name}`;
          const pub = supabase.storage.from(EXPENSE_BUCKET).getPublicUrl(path);
          if (pub.data.publicUrl) {
            expenseFiles.push({ name: item.name, url: pub.data.publicUrl });
          }
        }
      }
    }

    // Original images staff picked as the tax invoice (general expense only).
    let expenseInvoiceNames: string[] = [];
    if (line.source === "expense") {
      const picks = await supabase
        .schema("ops")
        .from("vat_line_expense_invoice_images")
        .select("image_name")
        .eq("line_key", lineKey);
      if (picks.error) {
        console.error("vat register expense invoice picks", picks.error);
      } else {
        const present = new Set(expenseFiles.map((file) => file.name));
        expenseInvoiceNames = ((picks.data ?? []) as { image_name: string }[])
          .map((pick) => pick.image_name)
          .filter((name) => present.has(name));
      }
    }

    return NextResponse.json({ files, expenseFiles, expenseInvoiceNames });
  } catch (error) {
    console.error("vat register files", error);
    return NextResponse.json(
      { error: "โหลดไฟล์ไม่สำเร็จ" },
      { status: 500 }
    );
  }
}

const KindSchema = z.enum(["invoice", "receipt"]);

export async function POST(
  req: Request,
  context: { params: Promise<{ lineKey: string }> }
) {
  const permCheck = await requireVatRegisterWrite();
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  const { lineKey } = await context.params;
  if (!LINE_KEY.test(lineKey)) {
    return NextResponse.json({ error: "รายการไม่ถูกต้อง" }, { status: 400 });
  }

  const form = await req.formData().catch(() => null);
  const kindParsed = KindSchema.safeParse(form?.get("kind"));
  const file = form?.get("file");
  const reportMonth = String(form?.get("reportMonth") ?? "");
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(reportMonth)) {
    return NextResponse.json({ error: "เดือนไม่ถูกต้อง" }, { status: 400 });
  }
  if (!kindParsed.success || !(file instanceof File)) {
    return NextResponse.json(
      { error: vatUploadRejectMessage("invalid") },
      { status: 400 }
    );
  }
  if (file.size <= 0) {
    return NextResponse.json(
      { error: vatUploadRejectMessage("empty") },
      { status: 400 }
    );
  }
  if (file.size > VAT_UPLOAD_MAX_BYTES) {
    return NextResponse.json(
      { error: vatUploadRejectMessage("too_large") },
      { status: 400 }
    );
  }

  const sniffed = await resolveUploadKind(file);
  if (sniffed === "heic") {
    return NextResponse.json(
      { error: vatUploadRejectMessage("heic") },
      { status: 400 }
    );
  }
  const ext = vatSniffedExt(sniffed);
  const contentType = vatSniffedContentType(sniffed);
  if (!ext || !contentType) {
    return NextResponse.json(
      { error: vatUploadRejectMessage("invalid") },
      { status: 400 }
    );
  }

  try {
    const supabase = createAdminClient();
    const line = await findVatRegisterLine(
      supabase,
      lineKey,
      reportMonth.length === 7 ? monthStartIso(reportMonth) : reportMonth
    );
    if (!line) {
      return NextResponse.json({ error: "ไม่พบรายการ" }, { status: 404 });
    }
    if (isIssuedToBill(line)) {
      return NextResponse.json(
        { error: "บิล TO ใช้ใบเต็มจากระบบ ไม่ต้องอัปโหลด" },
        { status: 400 }
      );
    }

    await healVatLineEvidenceIfOrphaned(supabase, line);
    await ensureEvidence(supabase, line, permCheck.userId);

    const storagePath = `${lineKey}/${kindParsed.data}/${crypto.randomUUID()}.${ext}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const uploaded = await supabase.storage.from(BUCKET).upload(storagePath, bytes, {
      contentType,
      upsert: false,
    });
    if (uploaded.error) throw uploaded.error;

    const { error } = await supabase.schema("ops").from("vat_line_files").insert({
      line_key: lineKey,
      kind: kindParsed.data,
      storage_path: storagePath,
      content_type: contentType,
      uploaded_by: permCheck.userId,
    });
    if (error) {
      await supabase.storage.from(BUCKET).remove([storagePath]);
      throw error;
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("vat register upload", error);
    return NextResponse.json(
      { error: "อัปโหลดไฟล์ไม่สำเร็จ กรุณาลองใหม่" },
      { status: 500 }
    );
  }
}
