import { NextResponse } from "next/server";
import { z } from "zod";

import { requireExpenseCashViewer } from "@/lib/expense/cash-request-api";
import {
  computeExpenseCashClearance,
  expenseCashRelinkError,
  formatExpenseCashOverClearDetails,
  loadExpenseCashClearanceMap,
  normalizeExpenseCashExpenseLink,
  projectExpenseCashAllocationExcess,
  roundExpenseCashMoney,
  syncExpenseCashAccountingForRequests,
} from "@/lib/expense/cash-request-clearance";

export const maxDuration = 60;

const AllocationSchema = z.object({
  cash_request_id: z.string().uuid(),
  allocated_amount: z.number().positive(),
});

const BodySchema = z
  .object({
    kind: z.enum(["general", "company"]),
    general_uuid: z.string().uuid().nullable().optional(),
    receipt_uuid: z.string().uuid().nullable().optional(),
    allocations: z.array(AllocationSchema).min(1).max(100),
    allow_over_clear: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.kind === "general") {
      if (!data.general_uuid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "ต้องระบุ general_uuid",
          path: ["general_uuid"],
        });
      }
      if (data.receipt_uuid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "general link ต้องไม่มี receipt_uuid",
          path: ["receipt_uuid"],
        });
      }
    } else {
      if (!data.receipt_uuid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "ต้องระบุ receipt_uuid",
          path: ["receipt_uuid"],
        });
      }
      if (data.general_uuid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "company link ต้องไม่มี general_uuid",
          path: ["general_uuid"],
        });
      }
    }
    const ids = data.allocations.map((a) => a.cash_request_id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "มีคำขอซ้ำในรายการจัดสรร",
        path: ["allocations"],
      });
    }
  });

/**
 * Link many paid cash advances to one expense bill (e.g. monthly ค่าแรงโกว).
 * Creates one expense_cash_expense_link row per allocation; each request
 * auto-flips to recorded when its own remaining hits zero.
 */
export async function POST(req: Request) {
  const auth = await requireExpenseCashViewer();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return NextResponse.json(
      {
        error: firstIssue?.message || "Invalid body",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { kind, allocations, allow_over_clear } = parsed.data;
  const general_uuid =
    kind === "general" ? parsed.data.general_uuid ?? null : null;
  const receipt_uuid =
    kind === "company" ? parsed.data.receipt_uuid ?? null : null;
  const requestIds = allocations.map((a) => a.cash_request_id);

  if (kind === "general" && general_uuid) {
    const { data: bill, error } = await auth.admin
      .from("expense_general")
      .select("general_uuid")
      .eq("general_uuid", general_uuid)
      .maybeSingle();
    if (error || !bill) {
      return NextResponse.json(
        { error: "ไม่พบบิลค่าใช้จ่ายทั่วไป" },
        { status: 404 }
      );
    }
  }
  if (kind === "company" && receipt_uuid) {
    const { data: bill, error } = await auth.admin
      .from("expense_receipt")
      .select("receipt_uuid")
      .eq("receipt_uuid", receipt_uuid)
      .maybeSingle();
    if (error || !bill) {
      return NextResponse.json(
        { error: "ไม่พบบิลค่าใช้จ่ายบริษัท" },
        { status: 404 }
      );
    }
  }

  const { data: requests, error: reqError } = await auth.admin
    .from("expense_cash_request")
    .select("id,amount,status,accounting_status,short_code")
    .in("id", requestIds);

  if (reqError) {
    console.error("expense cash batch link load", reqError);
    return NextResponse.json(
      { error: "Unable to load requests" },
      { status: 500 }
    );
  }

  const rows = requests ?? [];
  if (rows.length !== requestIds.length) {
    return NextResponse.json(
      { error: "บางคำขอไม่พบหรือไม่มีสิทธิ์" },
      { status: 404 }
    );
  }

  const notPaid = rows.filter((r) => r.status !== "paid");
  if (notPaid.length > 0) {
    return NextResponse.json(
      {
        error: "เชื่อมบิลได้เฉพาะคำขอที่ถอนเงินแล้ว",
        invalid_ids: notPaid.map((r) => r.id),
      },
      { status: 400 }
    );
  }

  const skipped = rows.filter((r) => r.accounting_status === "skipped");
  if (skipped.length > 0) {
    return NextResponse.json(
      {
        error: "บางคำขอถูกทำเครื่องหมายว่าไม่ลงค่าใช้จ่ายแล้ว",
        invalid_ids: skipped.map((r) => r.id),
      },
      { status: 400 }
    );
  }

  let clearanceMap;
  let linkedToBill: Set<string>;
  try {
    const [map, existing] = await Promise.all([
      loadExpenseCashClearanceMap(auth.admin, requestIds),
      auth.admin
        .from("expense_cash_expense_link")
        .select("cash_request_id")
        .in("cash_request_id", requestIds)
        .eq(
          kind === "general" ? "general_uuid" : "receipt_uuid",
          (general_uuid ?? receipt_uuid)!
        ),
    ]);
    if (existing.error) throw existing.error;
    clearanceMap = map;
    linkedToBill = new Set(
      (existing.data ?? []).map((row) => String(row.cash_request_id))
    );
  } catch (err) {
    console.error("expense cash batch clearance", err);
    return NextResponse.json(
      { error: "Unable to load clearance" },
      { status: 500 }
    );
  }

  const relinkError = expenseCashRelinkError(
    rows.map((row) => ({
      short_code: Number(row.short_code) || 0,
      remaining:
        clearanceMap.get(String(row.id))?.remaining ??
        (Number(row.amount) || 0),
      linked_to_bill: linkedToBill.has(String(row.id)),
    }))
  );
  if (relinkError) {
    return NextResponse.json({ error: relinkError }, { status: 409 });
  }

  // Compare allocation to ค้างเคลียร์ only — never rebuild/re-sum link rows.
  const overCleared: Array<{
    cash_request_id: string;
    short_code: number;
    excess: number;
    remaining_before: number;
    allocated_amount: number;
    clearance: ReturnType<typeof computeExpenseCashClearance>;
  }> = [];

  for (const alloc of allocations) {
    const row = rows.find((r) => String(r.id) === alloc.cash_request_id)!;
    const current =
      clearanceMap.get(alloc.cash_request_id) ??
      computeExpenseCashClearance({
        cash_request_id: alloc.cash_request_id,
        amount: Number(row.amount) || 0,
      });

    const allocated = roundExpenseCashMoney(alloc.allocated_amount);
    const excess = projectExpenseCashAllocationExcess(
      current.remaining,
      allocated
    );
    if (excess > 0) {
      const linkedAfter = roundExpenseCashMoney(current.linked_sum + allocated);
      const next = computeExpenseCashClearance({
        cash_request_id: alloc.cash_request_id,
        amount: current.amount,
        returned_sum: current.returned_sum,
        links: [
          {
            allocated_amount: linkedAfter,
            expense_kind: kind,
          },
        ],
      });
      overCleared.push({
        cash_request_id: alloc.cash_request_id,
        short_code: Number(row.short_code) || 0,
        excess,
        remaining_before: current.remaining,
        allocated_amount: allocated,
        clearance: {
          ...next,
          excess,
          over_cleared: true,
          expense_kinds: [...new Set([...current.expense_kinds, kind])].sort(),
        },
      });
    }
  }

  if (overCleared.length > 0 && !allow_over_clear) {
    const detail = formatExpenseCashOverClearDetails(overCleared);
    return NextResponse.json(
      {
        error: detail
          ? `บางคำขอยอดที่ลงเกินยอดค้างเคลียร์ (${detail}) — ยืนยันอีกครั้งหากต้องการลงเกิน`
          : "บางคำขอยอดที่ลงเกินยอดค้างเคลียร์ — ยืนยันอีกครั้งหากต้องการลงเกิน",
        over_cleared: overCleared,
        requires_over_clear_confirm: true,
      },
      { status: 409 }
    );
  }

  const insertRows = allocations.map((alloc) => ({
    cash_request_id: alloc.cash_request_id,
    expense_kind: kind,
    general_uuid,
    receipt_uuid,
    allocated_amount: roundExpenseCashMoney(alloc.allocated_amount),
    linked_by: auth.userId,
    linked_by_name: auth.userEmail,
  }));

  const { data: inserted, error: insertError } = await auth.admin
    .from("expense_cash_expense_link")
    .insert(insertRows)
    .select("*");

  if (insertError) {
    console.error("expense cash batch link insert", insertError);
    const dup =
      insertError.code === "23505" ||
      /duplicate|unique/i.test(insertError.message || "");
    return NextResponse.json(
      {
        error: dup
          ? "บางคำขอเชื่อมกับบิลนี้อยู่แล้ว"
          : "เชื่อมบิลเป็นชุดไม่สำเร็จ",
      },
      { status: dup ? 409 : 500 }
    );
  }

  // The links are saved: a failed re-read must not be reported as a failed link.
  // The client reloads the list either way.
  const synced = await syncExpenseCashAccountingForRequests(
    auth.admin,
    requestIds,
    { userId: auth.userId, userEmail: auth.userEmail }
  ).catch((err) => {
    console.error("expense cash batch link sync", err);
    return null;
  });
  const results = [...(synced ?? [])].map(([cash_request_id, result]) => ({
    cash_request_id,
    ...result,
  }));

  return NextResponse.json({
    links: (inserted ?? []).map((row) =>
      normalizeExpenseCashExpenseLink({
        ...row,
        id: String(row.id),
        cash_request_id: String(row.cash_request_id),
        allocated_amount: Number(row.allocated_amount) || 0,
      })
    ),
    results,
    linked: (inserted ?? []).length,
  });
}
