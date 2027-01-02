import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { requirePermission } from "@/lib/auth/requirePermission";
import {
  BANK_PAGE_KEYS,
  BANK_STATEMENT_READ_PAGE_KEYS,
} from "@/lib/auth/rbac-pages";
import { decorateStatementLineLabels, type LineForLabel } from "@/lib/bank/statement-line-labels";
import {
  canOperatorEditMatchFields,
  canOperatorTransitionMatchStatus,
  operatorMatchBy,
} from "@/lib/bank/match-status";
import { loanRefType } from "@/lib/bank/statement-report-format";
import {
  applyLoanPatchRules,
  statementLinePatchError,
  statementLinePatchSchema,
} from "@/lib/bank/statement-line-patch";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const permCheck = await requirePermission(BANK_STATEMENT_READ_PAGE_KEYS);
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .schema("bank")
    .from("statement_lines")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Query failed", details: error.message },
      { status: 500 }
    );
  }

  if (!data) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const [labeled] = await decorateStatementLineLabels(
    [data as LineForLabel],
    supabase,
  );
  return NextResponse.json({ row: labeled });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const permCheck = await requirePermission(BANK_PAGE_KEYS.statementSync);
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const parsed = statementLinePatchSchema.safeParse(
    await req.json().catch(() => ({}))
  );
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: statementLinePatchError(parsed.error),
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();
  const { data: existing, error: existingError } = await supabase
    .schema("bank")
    .from("statement_lines")
    .select(
      "id, amount, direction, match_status, match_reason, match_notes, report_remark, matched_ref_type, matched_ref_id"
    )
    .eq("id", id)
    .maybeSingle();

  if (existingError) {
    return NextResponse.json(
      { error: "Query failed", details: existingError.message },
      { status: 500 }
    );
  }
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const currentStatus = String(existing.match_status ?? "");
  if (!canOperatorEditMatchFields(currentStatus)) {
    return NextResponse.json(
      { error: `สถานะ ${currentStatus} แก้ไม่ได้` },
      { status: 400 }
    );
  }

  const nextStatus = parsed.data.match_status ?? currentStatus;
  // Operators may correct an agent match directly into a loan type.
  const loanOverride =
    currentStatus === "matched" &&
    nextStatus === "manual" &&
    loanRefType(parsed.data.matched_ref_type) !== null;
  if (!loanOverride && !canOperatorTransitionMatchStatus(currentStatus, nextStatus)) {
    return NextResponse.json(
      {
        error: `เปลี่ยนสถานะจาก ${currentStatus} เป็น ${nextStatus} ไม่ได้`,
      },
      { status: 400 }
    );
  }

  const requeueForAgent =
    nextStatus === "pending" && currentStatus !== "pending";

  const patch: Record<string, unknown> = {
    match_status: nextStatus,
  };

  if (requeueForAgent) {
    patch.match_reason = null;
    patch.match_notes = null;
    patch.match_confidence = null;
    patch.matched_ref_type = null;
    patch.matched_ref_id = null;
    patch.matched_at = null;
    patch.matched_by = null;
  } else {
    patch.matched_at = new Date().toISOString();
    patch.matched_by = operatorMatchBy(permCheck.userEmail);
  }

  if (parsed.data.match_reason !== undefined && !requeueForAgent) {
    patch.match_reason = parsed.data.match_reason;
  }
  if (parsed.data.match_notes !== undefined && !requeueForAgent) {
    patch.match_notes = parsed.data.match_notes;
  }
  // report_remark is report annotation — always writable (including on requeue).
  if (parsed.data.report_remark !== undefined) {
    patch.report_remark = parsed.data.report_remark;
  }
  if (parsed.data.matched_ref_type !== undefined && !requeueForAgent) {
    const refType = parsed.data.matched_ref_type;
    patch.matched_ref_type =
      typeof refType === "string" && refType.trim() ? refType.trim() : null;
  }
  if (parsed.data.matched_ref_id !== undefined && !requeueForAgent) {
    patch.matched_ref_id = parsed.data.matched_ref_id;
  }

  // Require a short reason when closing review/unmatched queues.
  if (
    (nextStatus === "resolved" || nextStatus === "manual") &&
    !(
      (typeof patch.match_reason === "string" && patch.match_reason.trim()) ||
      (typeof existing.match_reason === "string" &&
        existing.match_reason.trim())
    )
  ) {
    return NextResponse.json(
      { error: "กรุณาระบุเหตุผลก่อนบันทึกเป็นตรวจแล้ว/จับคู่ด้วยมือ" },
      { status: 400 }
    );
  }

  // Cashflow BI buckets by matched_ref_type — require it for finished operator rows.
  if (
    (nextStatus === "resolved" || nextStatus === "manual") &&
    !requeueForAgent &&
    !(
      (typeof patch.matched_ref_type === "string" &&
        patch.matched_ref_type.trim()) ||
      (parsed.data.matched_ref_type === undefined &&
        typeof existing.matched_ref_type === "string" &&
        existing.matched_ref_type.trim())
    )
  ) {
    return NextResponse.json(
      {
        error:
          "กรุณาระบุประเภทการจับคู่ (matched_ref_type) ก่อนบันทึกเป็นตรวจแล้ว/จับคู่ด้วยมือ",
      },
      { status: 400 }
    );
  }

  if (!requeueForAgent) {
    const loanError = applyLoanPatchRules(existing, patch, parsed.data);
    if (loanError) {
      return NextResponse.json({ error: loanError }, { status: 400 });
    }
  }

  const { data, error } = await supabase
    .schema("bank")
    .from("statement_lines")
    .update(patch)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Update failed", details: error.message },
      { status: 500 }
    );
  }

  const [labeled] = data
    ? await decorateStatementLineLabels([data as LineForLabel], supabase)
    : [];
  return NextResponse.json({ ok: true, row: labeled ?? data });
}
