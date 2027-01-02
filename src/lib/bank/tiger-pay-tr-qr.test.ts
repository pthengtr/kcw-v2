import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  rollupTigerPayDay,
  type TigerPayExternalTransferRow,
} from "@/lib/bank/tiger-pay-daily";
import {
  externalTransferCategory,
  formatExternalTransferCategory,
  formatPaymentType,
} from "@/lib/bank/tiger-pay-format";
import {
  getTigerPayExternalTransfersForWindow,
  getTigerPayPendingTrQrForWindow,
  searchTigerPayExternalTransfers,
} from "@/lib/bank/tiger-pay-queries";
import { TIGER_PAY_REPORT_NOTES } from "@/lib/bank/tiger-pay-report";
import type {
  TigerPayTransaction,
  TigerPayTrTransferQr,
} from "@/lib/bank/tiger-pay-types";

type Call = { table: string; columns: string; filters: [string, string, unknown][] };
type Result = {
  data: unknown[] | null;
  error: { code?: string; message: string } | null;
  count?: number | null;
};

const state = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/auth/requirePermission", () => ({
  requirePermission: async () => ({ ok: true }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => state.client,
}));

import { GET as getDaily } from "@/app/api/bank/tiger-pay/daily/route";
import { GET as getTransfers } from "@/app/api/bank/tiger-pay/external-transfers/route";

const LABEL = "QR โอนบิล TR (K SHOP)";
const DAY = "2027-01-02";
const WINDOW = {
  fromIso: "2027-01-01T00:00:00+07:00",
  toIso: "2027-01-04T00:00:00+07:00",
};
const NO_COLUMN = {
  code: "42703",
  message: "column external_transfer.category does not exist",
};

function fakeDb(handler: (call: Call) => Result) {
  const calls: Call[] = [];
  const client = {
    schema: () => ({
      from: (table: string) => {
        const call: Call = { table, columns: "", filters: [] };
        calls.push(call);
        const builder: Record<string, unknown> = {
          select: (columns: string) => {
            call.columns = columns;
            return builder;
          },
          then: (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
            Promise.resolve(handler(call)).then(resolve, reject),
        };
        for (const op of ["eq", "gte", "lt", "lte", "gt", "in", "or", "order", "limit", "range", "neq", "not", "is"]) {
          builder[op] = (a: string, b: unknown) => {
            call.filters.push([op, a, b]);
            return builder;
          };
        }
        builder.maybeSingle = async () => ({ data: null, error: null });
        return builder;
      },
    }),
  } as unknown as SupabaseClient;
  state.client = client;
  return { client, calls };
}

function legacyDb() {
  return fakeDb((call) => {
    if (call.table === "tr_transfer_qr") {
      return {
        data: null,
        error: {
          code: "PGRST205",
          message: "Could not find the table 'tiger_pay.tr_transfer_qr' in the schema cache",
        },
      };
    }
    if (call.table !== "external_transfer") return { data: [], error: null };
    if (call.columns.includes("category")) return { data: null, error: NO_COLUMN };
    return { data: [transfer()], error: null, count: 1 };
  });
}

function transfer(
  overrides: Partial<TigerPayExternalTransferRow> = {}
): TigerPayExternalTransferRow {
  return {
    id: "t1",
    pos_bill_number: "TR7001-001",
    bill_amount: 500,
    slip_amount: 500,
    amount_match: true,
    ai_status: "ok",
    slip_path: "public/slip.jpg",
    status: "recorded",
    submitted_by_name: "M",
    created_at: "2027-01-02T10:00:00+07:00",
    ...overrides,
  };
}

function qr(overrides: Partial<TigerPayTrTransferQr> = {}): TigerPayTrTransferQr {
  return {
    id: "q1",
    pos_bill_id: "b1",
    pos_bill_number: "TR7001-009",
    amount: "250.50",
    status: "pending",
    submitted_by_name: "N",
    created_at: "2027-01-01T18:00:00Z", // 01:00 Bangkok on DAY
    ...overrides,
  };
}

function txn(overrides: Partial<TigerPayTransaction> = {}): TigerPayTransaction {
  return {
    tiger_payment_id: 1,
    payment_no: "PA1",
    payment_type: "cash",
    status: "success",
    amount: 100,
    total_pay: 100,
    change_amount: 0,
    ref_no_1: null,
    ref_no_2: null,
    note: null,
    remark: null,
    shop_code: "1",
    shop_name: "HQ",
    branch_name: "HQ",
    tiger_created_at: "2027-01-02T09:00:00+07:00",
    tiger_updated_at: "2027-01-02T09:00:00+07:00",
    first_received_at: "2027-01-02T02:00:00Z",
    last_received_at: "2027-01-02T02:00:00Z",
    last_event_id: null,
    payload: {},
    ...overrides,
  };
}

describe("tr_qr rollup", () => {
  it("splits tr_qr from external transfers and keeps it in billed totals", () => {
    const transactions = [
      txn(),
      txn({ tiger_payment_id: 2, payment_no: "PA2", payment_type: "qr" }),
      txn({ tiger_payment_id: 3, payment_no: "PA3", amount: 40, total_pay: 40 }),
    ];
    const base = {
      date: DAY,
      shopCode: "1",
      transactions,
      expenseCashReturns: [
        { id: "r1", status: "returned", tiger_payment_id: 3, amount: 40 },
      ],
    };
    const before = rollupTigerPayDay(base);
    const rollup = rollupTigerPayDay({
      ...base,
      externalTransferRows: [
        transfer({ id: "legacy", bill_amount: 200 }),
        transfer({ id: "ext", category: "external", bill_amount: 50, amount_match: false }),
        transfer({ id: "a", category: "tr_qr", tr_qr_id: "q7" }),
        transfer({ id: "b", category: "tr_qr", bill_amount: "20.5", ai_status: "unreadable" }),
        transfer({ id: "c", category: "tr_qr", status: "cancelled" }),
      ],
    });

    expect(rollup.externalTransferIn).toBe(250);
    expect(rollup.externalTransferCount).toBe(2);
    expect(rollup.externalTransferFlaggedCount).toBe(1);
    expect(rollup.trQrIn).toBe(520.5);
    expect(rollup.trQrCount).toBe(2);
    expect(rollup.trQrFlaggedCount).toBe(1);
    expect(rollup.methodMix).toContainEqual({ key: "tr_qr", count: 2, baht: 520.5 });
    expect(rollup.billed).toBe(before.billed + 770.5);
    expect(rollup.posBilled).toBe(before.posBilled + 770.5);
    expect(rollup.successCount).toBe(before.successCount + 4);
    expect(rollup.hourly[10]).toEqual({ hour: 10, billed: 770.5, count: 4 });
    expect(rollup.expenseCashReturnIn).toBe(40);
    expect(rollup.parts9AdjustmentNet).toBe(730.5);
    expect(rollup.parts9ComparableNet).toBe(before.settledNet + 730.5);
    for (const key of ["cashIn", "qrPromptpayIn", "cashNet", "settledNet"] as const) {
      expect(rollup[key]).toBe(before[key]);
    }
    const bill = rollup.bills.find((row) => row.paymentNo === "a");
    expect(bill?.paymentType).toBe("tr_qr");
    expect(bill?.externalTransfer).toEqual({
      id: "a",
      slipPath: "public/slip.jpg",
      flagged: false,
      slipAmount: 500,
      trQrId: "q7",
    });
  });

  it("still reverses withdrawn cash when the bill is repaid by tr_qr", () => {
    const rollup = rollupTigerPayDay({
      date: DAY,
      shopCode: "1",
      transactions: [txn({ amount: 500, total_pay: 500 })],
      externalTransferRows: [transfer({ category: "tr_qr" })],
      withdrawRows: [
        {
          tiger_transaction_id: 9,
          transaction_no: "TX1",
          amount: 500,
          status: "success",
          ref_no: "PA1",
          note: null,
          submitted_by_name: null,
          tiger_created_at: "2027-01-02T11:00:00+07:00",
        },
      ],
    });
    expect(rollup.reversedCashCount).toBe(1);
    expect(rollup.billed).toBe(500);
    expect(rollup.parts9ComparableNet).toBe(500);
  });

  it("lists only pending QRs of that Bangkok day and excludes them from totals", () => {
    const base = { date: DAY, shopCode: "1", transactions: [txn()] };
    const rollup = rollupTigerPayDay({
      ...base,
      trQrRows: [
        qr(),
        qr({ id: "paid", status: "paid" }),
        qr({ id: "gone", status: "cancelled" }),
        qr({ id: "prev", created_at: "2027-01-01T16:59:00Z" }),
      ],
    });
    expect(rollup.trQrPending).toEqual([
      {
        id: "q1",
        posBillNumber: "TR7001-009",
        amount: 250.5,
        submittedByName: "N",
        at: "2027-01-01T18:00:00Z",
      },
    ]);
    expect({ ...rollup, trQrPending: [] }).toEqual(rollupTigerPayDay(base));
  });
});

describe("tr_qr labels", () => {
  it("uses the shared label and defaults to external", () => {
    expect(formatPaymentType("tr_qr")).toBe(LABEL);
    expect(formatExternalTransferCategory("tr_qr")).toBe(LABEL);
    expect(formatExternalTransferCategory(undefined)).toBe("โอนนอกระบบ");
    expect(externalTransferCategory(null)).toBe("external");
    expect(TIGER_PAY_REPORT_NOTES.some((n) => n.term === LABEL)).toBe(true);
    expect(
      TIGER_PAY_REPORT_NOTES.find((n) => n.term === "ยอดเทียบ PARTS9")?.meaning
    ).toContain(`โอนนอกระบบ + ${LABEL} − คืนเงินเข้าตู้`);
  });
});

describe("tr_qr queries", () => {
  beforeEach(() => {
    state.client = null;
  });

  it("selects category and pending QRs after migration", async () => {
    const { client, calls } = fakeDb(() => ({ data: [], error: null, count: 0 }));
    await getTigerPayExternalTransfersForWindow(client, WINDOW);
    expect(calls[0].columns).toContain("category,tr_qr_id");
    await getTigerPayPendingTrQrForWindow(client, WINDOW);
    expect(calls[1].table).toBe("tr_transfer_qr");
    expect(calls[1].filters).toContainEqual(["eq", "status", "pending"]);
    await searchTigerPayExternalTransfers(client, { category: "tr_qr" });
    expect(calls[2].filters).toContainEqual(["eq", "category", "tr_qr"]);
    await searchTigerPayExternalTransfers(client, { category: "all" });
    expect(calls[3].filters.some((f) => f[1] === "category")).toBe(false);
  });

  it("falls back before the migration", async () => {
    const { client, calls } = legacyDb();
    expect(await getTigerPayExternalTransfersForWindow(client, WINDOW)).toHaveLength(1);
    expect(calls).toHaveLength(2);
    expect(await getTigerPayPendingTrQrForWindow(client, WINDOW)).toEqual([]);
    for (const category of ["all", "external"] as const) {
      const result = await searchTigerPayExternalTransfers(client, { category });
      expect(result.rows[0].category).toBe("external");
      expect(calls.at(-1)?.filters.some((f) => f[1] === "category")).toBe(false);
    }
    expect(
      await searchTigerPayExternalTransfers(client, { category: "tr_qr" })
    ).toMatchObject({ rows: [], count: 0 });
  });

  it("rethrows unrelated errors", async () => {
    const { client } = fakeDb(() => ({
      data: null,
      error: { code: "42501", message: "permission denied" },
    }));
    await expect(getTigerPayExternalTransfersForWindow(client, WINDOW)).rejects.toThrow();
    await expect(getTigerPayPendingTrQrForWindow(client, WINDOW)).rejects.toThrow();
    await expect(searchTigerPayExternalTransfers(client)).rejects.toThrow();
  });
});

describe("tr_qr routes", () => {
  it("filters external transfers by category", async () => {
    const { calls } = fakeDb(() => ({
      data: [transfer({ category: "tr_qr" })],
      error: null,
      count: 1,
    }));
    const url = "http://x/api/bank/tiger-pay/external-transfers";
    const res = await getTransfers(new Request(`${url}?category=tr_qr`));
    expect(res.status).toBe(200);
    expect((await res.json()).rows[0].category).toBe("tr_qr");
    expect(calls[0].filters).toContainEqual(["eq", "category", "tr_qr"]);
    expect((await getTransfers(new Request(`${url}?category=nope`))).status).toBe(400);
  });

  it("includes tr_qr totals and pending QRs in the daily report", async () => {
    fakeDb((call) => ({
      data:
        call.table === "external_transfer"
          ? [transfer({ category: "tr_qr" })]
          : call.table === "tr_transfer_qr"
            ? [qr()]
            : [],
      error: null,
    }));
    const res = await getDaily(new Request(`http://x/api?date=${DAY}`));
    const body = await res.json();
    expect(body.today.trQrIn).toBe(500);
    expect(body.today.trQrPending).toHaveLength(1);
    expect(body.previous.trQrPending).toHaveLength(0);
  });

  it("serves the daily report before the migration", async () => {
    legacyDb();
    const res = await getDaily(new Request(`http://x/api?date=${DAY}`));
    const body = await res.json();
    expect(body.today.externalTransferIn).toBe(500);
    expect(body.today.trQrIn).toBe(0);
    expect(body.today.trQrPending).toEqual([]);
  });
});
