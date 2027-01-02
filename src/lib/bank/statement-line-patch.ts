import { z } from "zod";

import {
  BANK_MATCH_STATUSES,
  isBankMatchedRefType,
  normalizeBankMatchedRefType,
} from "@/lib/bank/match-status";
import {
  formatLoanSplitLine,
  isValidLoanSplit,
  loanRefType,
  parseLoanSplit,
  stripLoanSplitLine,
} from "@/lib/bank/statement-report-format";

/**
 * Comma-separated document ids. One HQ receipt-voucher month
 * (`RV69MM-NNN` × ~40 bills) is about 500 characters, so the old 200
 * cap rejected a manual RV match as "Invalid body".
 */
export const STATEMENT_MATCHED_REF_ID_MAX = 4000;

export const statementLinePatchSchema = z
  .object({
    match_status: z.enum(BANK_MATCH_STATUSES).optional(),
    match_reason: z.string().trim().max(500).nullable().optional(),
    match_notes: z.string().trim().max(4000).nullable().optional(),
    report_remark: z.string().trim().max(1000).nullable().optional(),
    matched_ref_type: z
      .string()
      .trim()
      .max(100)
      .nullable()
      .optional()
      .transform((v) => {
        if (v == null || v === "") return v;
        return normalizeBankMatchedRefType(v) ?? v.toLowerCase();
      })
      .refine((v) => v == null || v === "" || isBankMatchedRefType(v), {
        message: "Unknown matched_ref_type",
      }),
    // Explicit split for loan_repayment; persisted in match_notes.
    loan_principal: z.number().finite().nonnegative().optional(),
    loan_interest: z.number().finite().nonnegative().optional(),
    matched_ref_id: z
      .string()
      .trim()
      .max(STATEMENT_MATCHED_REF_ID_MAX)
      .nullable()
      .optional(),
  })
  .refine(
    (body) =>
      body.match_status !== undefined ||
      body.match_reason !== undefined ||
      body.match_notes !== undefined ||
      body.report_remark !== undefined ||
      body.matched_ref_type !== undefined ||
      body.matched_ref_id !== undefined,
    { message: "No match fields to update" }
  );

export function statementLinePatchError(error: z.ZodError): string {
  const flat = error.flatten();
  const refId = flat.fieldErrors.matched_ref_id?.[0];
  if (refId) {
    return `รหัสอ้างอิงยาวเกิน ${STATEMENT_MATCHED_REF_ID_MAX} ตัวอักษร`;
  }
  const refType = flat.fieldErrors.matched_ref_type?.[0];
  if (refType) return "ประเภทการจับคู่ไม่รู้จัก";
  const firstField = Object.values(flat.fieldErrors).find(
    (msgs) => msgs && msgs.length > 0
  )?.[0];
  return firstField || flat.formErrors[0] || "Invalid body";
}

type LoanLineFields = {
  direction?: string | null;
  amount?: number | string | null;
  match_status?: string | null;
  match_reason?: string | null;
  match_notes?: string | null;
  matched_ref_type?: string | null;
  matched_ref_id?: string | null;
};

/**
 * Validate and finalize a patch for loan principal rows (mutates `patch`).
 * Returns an error message, or null when the patch may be saved.
 */
export function applyLoanPatchRules(
  existing: LoanLineFields,
  patch: Record<string, unknown>,
  body: { loan_principal?: number; loan_interest?: number },
): string | null {
  const pick = (key: "match_reason" | "match_notes" | "matched_ref_type" | "matched_ref_id") =>
    String((key in patch ? patch[key] : existing[key]) ?? "").trim();

  const type = loanRefType(pick("matched_ref_type"));
  const status = String(patch.match_status ?? existing.match_status ?? "");
  if (!type) {
    if (loanRefType(existing.matched_ref_type) === "loan_repayment") {
      patch.match_notes = stripLoanSplitLine(pick("match_notes")) || null;
    }
    return null;
  }
  if (status === "ignored") return null;
  if (status !== "manual" && status !== "resolved") {
    return "รายการเงินให้กู้ยืมต้องบันทึกเป็นจับคู่ด้วยมือหรือตรวจแล้ว";
  }

  const direction = String(existing.direction ?? "").trim().toLowerCase();
  if (type === "loan_given" && direction !== "out") {
    return "ประเภทเงินให้กู้ยืมใช้ได้กับรายการเงินออกเท่านั้น";
  }
  if (type === "loan_repayment" && direction !== "in") {
    return "ประเภทรับคืนเงินให้กู้ยืมใช้ได้กับรายการเงินเข้าเท่านั้น";
  }
  if (!pick("match_reason")) return "กรุณาระบุเหตุผลของรายการเงินให้กู้ยืม";
  if (!pick("matched_ref_id")) return "กรุณาระบุรหัสอ้างอิงสัญญากู้ยืม";

  const notes = stripLoanSplitLine(pick("match_notes"));
  if (type === "loan_given") {
    patch.match_notes = notes || null;
    return null;
  }

  const split =
    body.loan_principal !== undefined || body.loan_interest !== undefined
      ? body.loan_principal !== undefined && body.loan_interest !== undefined
        ? { principal: body.loan_principal, interest: body.loan_interest }
        : null
      : parseLoanSplit(pick("match_notes"), existing.amount);
  if (!split) {
    return "กรุณาระบุยอดเงินต้นและดอกเบี้ยรับ (ใส่ 0 ถ้าไม่มีดอกเบี้ย)";
  }
  if (split.principal <= 0) {
    return "เงินต้นต้องมากกว่า 0 (ถ้าเป็นดอกเบี้ยทั้งหมดให้ใช้ประเภทดอกเบี้ยรับ)";
  }
  if (!isValidLoanSplit(split, existing.amount)) {
    return "เงินต้น + ดอกเบี้ยรับ ต้องเท่ากับยอดเงินเข้า";
  }
  patch.match_notes = [formatLoanSplitLine(split), notes].filter(Boolean).join("\n");
  return null;
}
