import { NextResponse } from "next/server";
import { z } from "zod";

import { requireExpenseCashViewer } from "@/lib/expense/cash-request-api";
import {
  computeExpenseCashClearance,
  expenseCashRelinkError,
  formatExpenseCashMoney,
  normalizeExpenseCashExpenseLink,
  projectExpenseCashAllocationExcess,
  roundExpenseCashMoney,
  syncExpenseCashAccountingFromLinks,
  type ExpenseCashExpenseLink,
} from "@/lib/expense/cash-request-clearance";

export const maxDuration = 60;

type RouteContext = { params: Promise<{ id: string }> };

const CreateLinkSchema = z
  .object({
    kind: z.enum(["general", "company"]),
    general_uuid: z.string().uuid().nullable().optional(),
    receipt_uuid: z.string().uuid().nullable().optional(),
    allocated_amount: z.number().positive(),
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
  });

async function enrichLinks(
  admin: ReturnType<
    typeof import("@/lib/expense/cash-request-api").requireExpenseCashViewer
  > extends Promise<infer R>
    ? R extends { ok: true; admin: infer A }
      ? A
      : never
    : never,
  links: ExpenseCashExpenseLink[]
): Promise<ExpenseCashExpenseLink[]> {
  const generalIds = links
    .map((l) => l.general_uuid)
    .filter((id): id is string => Boolean(id));
  const receiptIds = links
    .map((l) => l.receipt_uuid)
    .filter((id): id is string => Boolean(id));

  const generalRef = new Map<string, { ref: string; total: number }>();
  const receiptRef = new Map<string, { ref: string; total: number }>();

  if (generalIds.length) {
    const { data } = await admin
      .from("expense_general")
      .select("general_uuid,description,unit_price,quantity")
      .in("general_uuid", generalIds);
    for (const row of data ?? []) {
      generalRef.set(String(row.general_uuid), {
        ref: String(row.description || row.general_uuid).slice(0, 80),
        total:
          (Number(row.unit_price) || 0) * (Number(row.quantity) || 0),
      });
    }
  }

  if (receiptIds.length) {
    const { data } = await admin
      .from("expense_receipt")
      .select("receipt_uuid,receipt_number,total_amount")
      .in("receipt_uuid", receiptIds);
    for (const row of data ?? []) {
      receiptRef.set(String(row.receipt_uuid), {
        ref: String(row.receipt_number || row.receipt_uuid),
        total: Number(row.total_amount) || 0,
      });
    }
  }

  return links.map((link) => {
    if (link.general_uuid && generalRef.has(link.general_uuid)) {
      const info = generalRef.get(link.general_uuid)!;
      return { ...link, bill_ref: info.ref, bill_total: info.total };
    }
    if (link.receipt_uuid && receiptRef.has(link.receipt_uuid)) {
      const info = receiptRef.get(link.receipt_uuid)!;
      return { ...link, bill_ref: info.ref, bill_total: info.total };
    }
    return link;
  });
}

export async function GET(_req: Request, context: RouteContext) {
  const auth = await requireExpenseCashViewer();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const { data: request, error: reqError } = await auth.admin
    .from("expense_cash_request")
    .select("id,amount,status,accounting_status")
    .eq("id", id)
    .maybeSingle();

  if (reqError) {
    console.error("expense cash links get request", reqError);
    return NextResponse.json({ error: "Unable to load request" }, { status: 500 });
  }
  if (!request) {
    return NextResponse.json({ error: "ไม่พบคำขอ" }, { status: 404 });
  }

  // Sync-on-read so returns booked via LINE refresh accounting without a V2 write.
  const synced = await syncExpenseCashAccountingFromLinks(auth.admin, id, {
    userId: auth.userId,
    userEmail: auth.userEmail,
  });

  const { data: linkRows, error: linkError } = await auth.admin
    .from("expense_cash_expense_link")
    .select("*")
    .eq("cash_request_id", id)
    .order("created_at", { ascending: true });

  if (linkError) {
    console.error("expense cash links list", linkError);
    return NextResponse.json({ error: "Unable to list links" }, { status: 500 });
  }

  const links = await enrichLinks(
    auth.admin,
    (linkRows ?? []).map((row) =>
      normalizeExpenseCashExpenseLink({
        ...row,
        id: String(row.id),
        cash_request_id: String(row.cash_request_id),
        allocated_amount: Number(row.allocated_amount) || 0,
      })
    )
  );

  const clearance =
    synced.clearance ??
    computeExpenseCashClearance({
      cash_request_id: id,
      amount: Number(request.amount) || 0,
      links,
    });

  const { data: returnRows } = await auth.admin
    .from("expense_cash_return")
    .select("id,short_code,amount,status,returned_at,created_at")
    .eq("source_request_id", id)
    .order("created_at", { ascending: false });

  return NextResponse.json({
    links,
    clearance,
    returns: returnRows ?? [],
    accounting_status: synced.accounting_status,
  });
}

export async function POST(req: Request, context: RouteContext) {
  const auth = await requireExpenseCashViewer();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = CreateLinkSchema.safeParse(body);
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

  const { data: request, error: reqError } = await auth.admin
    .from("expense_cash_request")
    .select("id,amount,status,accounting_status,short_code")
    .eq("id", id)
    .maybeSingle();

  if (reqError) {
    console.error("expense cash link create load", reqError);
    return NextResponse.json({ error: "Unable to load request" }, { status: 500 });
  }
  if (!request) {
    return NextResponse.json({ error: "ไม่พบคำขอ" }, { status: 404 });
  }
  if (request.status !== "paid") {
    return NextResponse.json(
      { error: "เชื่อมบิลได้เฉพาะคำขอที่ถอนเงินแล้ว" },
      { status: 400 }
    );
  }
  if (request.accounting_status === "skipped") {
    return NextResponse.json(
      { error: "คำขอนี้ถูกทำเครื่องหมายว่าไม่ลงค่าใช้จ่ายแล้ว" },
      { status: 400 }
    );
  }

  const { kind, allow_over_clear } = parsed.data;
  const allocated_amount = roundExpenseCashMoney(parsed.data.allocated_amount);
  const general_uuid =
    kind === "general" ? parsed.data.general_uuid ?? null : null;
  const receipt_uuid =
    kind === "company" ? parsed.data.receipt_uuid ?? null : null;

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

  const [before, { data: existingLinks, error: existingError }] =
    await Promise.all([
      syncExpenseCashAccountingFromLinks(auth.admin, id),
      auth.admin
        .from("expense_cash_expense_link")
        .select("id")
        .eq("cash_request_id", id)
        .eq(
          kind === "general" ? "general_uuid" : "receipt_uuid",
          (general_uuid ?? receipt_uuid)!
        ),
    ]);
  if (existingError) {
    console.error("expense cash link create existing", existingError);
    return NextResponse.json({ error: "Unable to load links" }, { status: 500 });
  }
  const current =
    before.clearance ??
    computeExpenseCashClearance({
      cash_request_id: id,
      amount: Number(request.amount) || 0,
    });
  const relinkError = expenseCashRelinkError([
    {
      short_code: Number(request.short_code) || 0,
      remaining: current.remaining,
      linked_to_bill: (existingLinks ?? []).length > 0,
    },
  ]);
  if (relinkError) {
    return NextResponse.json({ error: relinkError }, { status: 409 });
  }
  const excess = projectExpenseCashAllocationExcess(
    current.remaining,
    allocated_amount
  );
  const overCheck = {
    ...computeExpenseCashClearance({
      cash_request_id: id,
      amount: current.amount,
      returned_sum: current.returned_sum,
      links: [
        {
          allocated_amount: roundExpenseCashMoney(
            current.linked_sum + allocated_amount
          ),
          expense_kind: kind,
        },
      ],
    }),
    excess,
    over_cleared: excess > 0,
  };
  if (overCheck.over_cleared && !allow_over_clear) {
    const shortCode = Number(request.short_code) || 0;
    return NextResponse.json(
      {
        error: `ยอดที่ลงเกินยอดค้างเคลียร์ (#${shortCode} เกิน ${formatExpenseCashMoney(overCheck.excess)} บาท) — ยืนยันอีกครั้งหากต้องการลงเกิน`,
        clearance: overCheck,
        short_code: shortCode,
        excess: overCheck.excess,
        remaining_before: current.remaining,
        requires_over_clear_confirm: true,
      },
      { status: 409 }
    );
  }

  const { data: inserted, error: insertError } = await auth.admin
    .from("expense_cash_expense_link")
    .insert({
      cash_request_id: id,
      expense_kind: kind,
      general_uuid,
      receipt_uuid,
      allocated_amount,
      linked_by: auth.userId,
      linked_by_name: auth.userEmail,
    })
    .select("*")
    .single();

  if (insertError) {
    console.error("expense cash link insert", insertError);
    const dup =
      insertError.code === "23505" ||
      /duplicate|unique/i.test(insertError.message || "");
    return NextResponse.json(
      {
        error: dup
          ? "บิลนี้เชื่อมกับคำขอนี้อยู่แล้ว"
          : "เชื่อมบิลไม่สำเร็จ",
      },
      { status: dup ? 409 : 500 }
    );
  }

  // The link is saved: a failed re-read must not be reported as a failed link.
  const synced = await syncExpenseCashAccountingFromLinks(auth.admin, id, {
    userId: auth.userId,
    userEmail: auth.userEmail,
  }).catch((err) => {
    console.error("expense cash link sync", err);
    return null;
  });

  const link = normalizeExpenseCashExpenseLink({
    ...inserted,
    id: String(inserted.id),
    cash_request_id: String(inserted.cash_request_id),
    allocated_amount: Number(inserted.allocated_amount) || 0,
  });

  return NextResponse.json({
    link,
    clearance: synced?.clearance ?? overCheck,
    accounting_status: synced?.accounting_status,
  });
}
