import { beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH } from "@/app/api/bank/statement-lines/[id]/route";
import { AGENT_INPUT_MATCH_STATUSES, BANK_MATCHED_REF_TYPE_OPTIONS } from "@/lib/bank/match-status";
import {
  statementExpenseReceipts,
  statementPurchaseBills,
  statementSalesBills,
  statementVoucherNos,
} from "@/lib/bank/statement-doc-links";
import { toReportStatementLine } from "@/lib/bank/statement-line-labels";
import { enrichStatementRows, formatLoanSplitLine, parseLoanSplit } from "@/lib/bank/statement-report-format";
import { applyLoanCashflow, normalizeCashflowOverview } from "@/lib/bi/cashflow-queries";

const db = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  writes: [] as { table: string; patch: Record<string, unknown> }[],
}));

vi.mock("@/lib/auth/requirePermission", () => ({
  requirePermission: async () => ({ ok: true, userEmail: "op@example.com" }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    schema: (schema: string) => ({
      from: (table: string) => {
        let patch: Record<string, unknown> | null = null;
        const q = {
          select: () => q,
          eq: () => q,
          update: (p: Record<string, unknown>) => {
            patch = p;
            db.writes.push({ table: `${schema}.${table}`, patch: p });
            return q;
          },
          maybeSingle: async () => ({ data: { ...db.row, ...patch }, error: null }),
        };
        return q;
      },
    }),
  }),
}));

const given = {
  id: "l1",
  account_no: "233-1-18475-9",
  bank_name: "KBANK",
  txn_date: "2026-12-02",
  description: "โอนเงิน",
  amount: 40350,
  direction: "out",
  match_status: "unmatched",
  match_reason: "ยังไม่พบบิลค่าใช้จ่าย",
  match_notes: null,
  matched_ref_type: null,
  matched_ref_id: null,
};
const repaid = { ...given, id: "l2", txn_date: "2026-12-20", amount: 10000, direction: "in" };
const base = { match_status: "manual", match_reason: "ตามสัญญา", matched_ref_id: "LOAN-001" };

function patch(body: Record<string, unknown>) {
  return PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: "l1" }),
  });
}

beforeEach(() => {
  db.row = { ...given };
  db.writes = [];
});

describe("loan principal matching", () => {
  it("offers both types", () => {
    const labels = BANK_MATCHED_REF_TYPE_OPTIONS.map((o) => o.label);
    expect(labels).toContain("เงินให้กู้ยืม");
    expect(labels).toContain("รับคืนเงินให้กู้ยืม");
  });

  it("saves the 40,350 loan as an operator-owned row only", async () => {
    const res = await patch({ ...base, matched_ref_type: "loan_given", match_notes: "สัญญา: drive" });
    expect(res.status).toBe(200);
    expect(db.writes).toHaveLength(1);
    expect(db.writes[0].table).toBe("bank.statement_lines");
    expect(db.writes[0].patch).toMatchObject({
      match_status: "manual",
      matched_ref_type: "loan_given",
      matched_by: "operator:op@example.com",
    });
    expect(db.writes[0].patch).not.toHaveProperty("amount");
    expect(AGENT_INPUT_MATCH_STATUSES as readonly string[]).not.toContain("manual");
  });

  it("rejects wrong direction, missing contract, and agent-writable status", async () => {
    expect((await patch({ ...base, matched_ref_type: "loan_repayment" })).status).toBe(400);
    expect((await patch({ ...base, matched_ref_type: "loan_given", matched_ref_id: null })).status).toBe(400);
    expect((await patch({ ...base, matched_ref_type: "loan_given", match_status: "unmatched" })).status).toBe(400);
    expect(db.writes).toHaveLength(0);
  });

  it("requires an explicit principal/interest split", async () => {
    db.row = { ...repaid };
    const body = { ...base, matched_ref_type: "loan_repayment" };
    expect((await patch(body)).status).toBe(400);
    expect((await patch({ ...body, loan_principal: 9000, loan_interest: 500 })).status).toBe(400);
    expect((await patch({ ...body, loan_principal: 0, loan_interest: 10000 })).status).toBe(400);
    expect((await patch({ ...body, loan_principal: 9500, loan_interest: 500, match_notes: "สลิป" })).status).toBe(200);
    const notes = String(db.writes[0].patch.match_notes);
    expect(parseLoanSplit(notes, 10000)).toEqual({ principal: 9500, interest: 500 });
    expect(notes).toContain("สลิป");
  });

  it("reports one row per movement without trade links", () => {
    const out = { ...given, ...base, matched_ref_type: "loan_given", matched_ref_id: "123456789" };
    const inn = {
      ...repaid,
      ...base,
      description: "รับเงินจากการขายด้วย Thai QR Payment",
      matched_ref_type: "loan_repayment",
      matched_ref_id: "TR6912-001",
      match_notes: formatLoanSplitLine({ principal: 9500, interest: 500 }),
    };
    const rows = enrichStatementRows([out, inn].map(toReportStatementLine));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ ประเภท: "เงินให้กู้ยืม", เลขที่บิล: "123456789", ถอนเงิน: 40350 });
    expect(rows[1]).toMatchObject({ ประเภท: "รับคืนเงินให้กู้ยืม", ฝากเงิน: 10000 });
    expect(rows[1]["รายการ / ชื่อบริษัท"]).not.toContain("ขาย");
    expect(rows[1].หมายเหตุ).toContain("ดอกเบี้ยรับ 500.00");
    for (const r of [out, inn]) {
      expect(statementSalesBills(r)).toBeNull();
      expect(statementVoucherNos(r)).toBeNull();
      expect(statementPurchaseBills(r)).toBeNull();
      expect(statementExpenseReceipts(r)).toBeNull();
    }
  });

  it("moves loans into separate cash flow lines once", () => {
    const m = "2026-12";
    const overview = normalizeCashflowOverview({
      summary: { inflow: 110000, outflow: 90350, net: 19650 },
      report: {
        sales_in: 100000, opex_out: 50000, net_cash: 50000,
        other_in: 10000, other_out: 40350, other_count: 2,
        lines: [
          { key: "sales_in", amount: 100000, kind: "in" },
          { key: "opex_out", amount: 50000, kind: "out" },
          { key: "net_cash", amount: 50000, kind: "net" },
        ],
      },
      by_category: [
        { key: "loan_given", label: "loan_given", inflow: 0, outflow: 40350, net: -40350, line_count: 1 },
        { key: "loan_repayment", label: "loan_repayment", inflow: 10000, outflow: 0, net: 10000, line_count: 1 },
      ],
      month_columns: [m],
      report_by_month: [{ key: "net_cash", kind: "net", total: 50000, months: { [m]: 50000 } }],
    });
    const out = { ...given, ...base, matched_ref_type: "loan_given" };
    const inn = { ...repaid, ...base, matched_ref_type: "loan_repayment" };
    const split = (principal: number, interest: number) => ({
      ...inn,
      match_notes: formatLoanSplitLine({ principal, interest }),
    });

    const partial = applyLoanCashflow(overview, [out, split(10000, 0)]);
    expect(partial.summary).toEqual(overview.summary);
    expect(partial.report).toMatchObject({
      sales_in: 100000, opex_out: 50000, loan_given_out: 40350, loan_repayment_in: 10000,
      net_cash: 19650, other_in: 0, other_out: 0, other_count: 0,
    });
    expect(partial.report_by_month.find((r) => r.key === "net_cash")?.months[m]).toBe(19650);

    const mixed = applyLoanCashflow(overview, [out, split(9500, 500)]);
    expect(mixed.report).toMatchObject({ loan_repayment_in: 9500, other_in: 500 });
    expect(mixed.by_category.reduce((s, c) => s + c.inflow, 0)).toBe(10000);
    expect(mixed.by_category.find((c) => c.key === "interest_income")?.inflow).toBe(500);

    const unknown = applyLoanCashflow(overview, [out, inn]);
    expect(unknown.report).toMatchObject({ loan_repayment_in: 0, other_in: 10000 });
  });
});
