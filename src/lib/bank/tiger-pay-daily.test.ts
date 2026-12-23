import { describe, expect, it } from "vitest";

import {
  isExternalTransferFlagged,
  parseDenomList,
  paymentCashList,
  paymentChangeList,
  paymentObject,
} from "@/lib/bank/tiger-pay-format";
import {
  bangkokMonthWindow,
  classifyVoucherCash,
  formatThaiMonth,
  hopperItemCounts,
  isExpenseCashReturnAttempt,
  isExpenseCashVoucher,
  mapCashSnapshot,
  mergeKbankQrMonthPaid,
  rollupTigerPayDay,
  sumKbankQrPaid,
  voucherCashMoved,
} from "@/lib/bank/tiger-pay-daily";
import type { TigerPayTransaction } from "@/lib/bank/tiger-pay-types";

function txn(
  overrides: Partial<TigerPayTransaction> & { payload: unknown }
): TigerPayTransaction {
  return {
    tiger_payment_id: 1,
    payment_no: "PA1",
    payment_type: "cash",
    status: "success",
    amount: 0,
    total_pay: 0,
    change_amount: 0,
    ref_no_1: null,
    ref_no_2: null,
    note: null,
    remark: null,
    shop_code: "1",
    shop_name: "HQ",
    branch_name: "HeadOffice",
    tiger_created_at: "2026-09-20T09:30:47+07:00",
    tiger_updated_at: "2026-09-20T09:31:24+07:00",
    first_received_at: "2026-09-20T02:31:24Z",
    last_received_at: "2026-09-20T02:31:24Z",
    last_event_id: null,
    ...overrides,
  };
}

describe("Tiger Pay denom parsers", () => {
  it("reads live webhook cashList and change.cashList", () => {
    const payload = {
      payment: {
        cashList: [{ value: 1000, amount: 1, createdAt: "2026-09-20T09:31:07" }],
        change: {
          amount: 780,
          cashList: [
            { type: "Banknote", value: 500, amount: 1, currency: "THB" },
            { type: "Banknote", value: 100, amount: 2, currency: "THB" },
            { type: "Banknote", value: 50, amount: 1, currency: "THB" },
            { type: "Banknote", value: 20, amount: 1, currency: "THB" },
            { type: "Coin", value: 10, amount: 1, currency: "THB" },
          ],
        },
      },
    };
    const payment = paymentObject(payload);
    expect(paymentCashList(payment)).toEqual([
      { value: 1000, amount: 1, kind: "Banknote" },
    ]);
    expect(paymentChangeList(payment).map((row) => `${row.value}x${row.amount}`)).toEqual([
      "500x1",
      "100x2",
      "50x1",
      "20x1",
      "10x1",
    ]);
    expect(parseDenomList([{ denomination: 20, quantity: 2 }])).toEqual([
      { value: 20, amount: 2, kind: "Banknote" },
    ]);
  });
});

describe("Tiger Pay daily rollup", () => {
  it("rolls up cash-in, change, unspecified exact cash, and QR", () => {
    const rows = [
      txn({
        tiger_payment_id: 29,
        payment_no: "PA2609200029",
        amount: 220,
        total_pay: 1000,
        change_amount: 780,
        payload: {
          payment: {
            cashList: [{ value: 1000, amount: 1 }],
            change: {
              cashList: [
                { type: "Banknote", value: 500, amount: 1 },
                { type: "Banknote", value: 100, amount: 2 },
                { type: "Banknote", value: 50, amount: 1 },
                { type: "Banknote", value: 20, amount: 1 },
                { type: "Coin", value: 10, amount: 1 },
              ],
            },
          },
        },
      }),
      txn({
        tiger_payment_id: 28,
        payment_no: "PA2609200028",
        amount: 2188,
        total_pay: 2188,
        change_amount: 0,
        payload: { payment: { cashList: [] } },
      }),
      txn({
        tiger_payment_id: 30,
        payment_no: "PA2609200030",
        payment_type: "qr",
        amount: 490,
        total_pay: 490,
        change_amount: 0,
        payload: { payment: { cashList: [] } },
      }),
    ];

    const rollup = rollupTigerPayDay({
      date: "2026-09-20",
      shopCode: "1",
      transactions: rows,
      attempts: [
        {
          tiger_payment_id: 29,
          pos_bill_number: "6K69-0011200",
          submitted_by_name: "Aon",
          amount: "220.00",
        },
        {
          tiger_payment_id: 28,
          pos_bill_number: "TR6909-039",
          submitted_by_name: "Aon",
          amount: "2188.10",
        },
      ],
      vouchers: [
        {
          id: "v-used",
          pos_bill_number: "KCN6908-0282",
          voucher_num: "922676492477",
          amount: 180,
          status: "used",
          submitted_by_name: "หนุ่ย",
          created_at: "2026-09-20T10:41:40+07:00",
          updated_at: "2026-09-20T10:44:25+07:00",
        },
        {
          id: "v-cancel",
          pos_bill_number: "KCN6908-0280",
          voucher_num: "527032262695",
          amount: 95,
          status: "cancelled",
          created_at: "2026-09-20T09:32:11+07:00",
        },
      ],
    });

    expect(rollup.billed).toBe(2898);
    expect(rollup.billedNet).toBe(2718);
    expect(rollup.posBilled).toBe(2898.1);
    expect(rollup.cashFloorRemainder).toBe(0.1);
    expect(rollup.flooredBills).toEqual([
      {
        posBillNumber: "TR6909-039",
        paymentNo: "PA2609200028",
        posAmount: 2188.1,
        tigerAmount: 2188,
        remainder: 0.1,
      },
    ]);
    expect(rollup.cashIn).toBe(3188);
    expect(rollup.changeOut).toBe(780);
    expect(rollup.cashNet).toBe(2228);
    expect(rollup.qrPromptpayIn).toBe(490);
    expect(rollup.settledNet).toBe(2718);
    expect(rollup.cashSuccessCount).toBe(2);
    expect(rollup.qrSuccessCount).toBe(1);
    expect(rollup.denomIn["1000"]).toBe(1);
    expect(rollup.denomOut["100"]).toBe(2);
    expect(rollup.unspecifiedIn).toBe(2188);
    expect(rollup.successCount).toBe(3);
    expect(rollup.bills[0]?.posBillNumber ?? rollup.bills.find((b) => b.paymentNo === "PA2609200029")?.posBillNumber).toBe(
      "6K69-0011200"
    );
    expect(rollup.bills.find((b) => b.posBillNumber === "TR6909-039")).toMatchObject({
      amount: 2188,
      posAmount: 2188.1,
      cashFloorRemainder: 0.1,
    });
    expect(rollup.exceptions.some((row) => row.paymentNo === "PA2609200028")).toBe(
      true
    );
    expect(rollup.voucherUsedCount).toBe(1);
    expect(rollup.voucherUsedAmount).toBe(180);
    expect(rollup.voucherCancelledCount).toBe(1);
    expect(rollup.vouchers.find((row) => row.voucherNum === "527032262695")).toMatchObject({
      cashMoved: 0,
      cashDirection: "none",
    });
    expect(rollup.vouchers.find((row) => row.voucherNum === "922676492477")).toMatchObject({
      cashMoved: 180,
      cashDirection: "out",
    });
    expect(rollup.vouchers.map((row) => row.posBillNumber)).toEqual([
      "KCN6908-0282",
      "KCN6908-0280",
    ]);
  });

  it("merges successful cloud QR into qrPromptpayIn and settledNet", () => {
    const rollup = rollupTigerPayDay({
      date: "2026-09-20",
      shopCode: "1",
      transactions: [
        txn({
          tiger_payment_id: 50,
          payment_no: "PA50",
          payment_type: "qr",
          amount: 100,
          total_pay: 100,
          payload: { payment: { cashList: [] } },
        }),
      ],
      cloudQrRows: [
        {
          id: "cloud1",
          pos_bill_number: "8K69-0001",
          amount: 250,
          paid_amount: 250,
          status: "C",
          ref1: "QRTS1",
          ref2: "QRTS1",
          submitted_by_name: "Aon",
          created_at: "2026-09-20T11:00:00+07:00",
          paid_at: "2026-09-20T11:05:00+07:00",
        },
        {
          id: "cloud-open",
          pos_bill_number: "8K69-0002",
          amount: 99,
          paid_amount: null,
          status: "I",
          ref1: "QRTS2",
          ref2: "QRTS2",
          submitted_by_name: null,
          created_at: "2026-09-20T12:00:00+07:00",
          paid_at: null,
        },
      ],
    });

    expect(rollup.qrPromptpayIn).toBe(350);
    expect(rollup.qrSuccessCount).toBe(2);
    expect(rollup.successCount).toBe(2);
    expect(rollup.settledNet).toBe(350);
    expect(rollup.bills.find((b) => b.paymentType === "cloud_qr")).toMatchObject({
      paymentNo: "QRTS1",
      totalPay: 250,
      posBillNumber: "8K69-0001",
      status: "success",
    });
    expect(rollup.methodMix.find((m) => m.key === "cloud_qr")).toMatchObject({
      count: 1,
      baht: 250,
    });
  });

  it("does not net +cancel then −redeem on the same CN", () => {
    const rollup = rollupTigerPayDay({
      date: "2026-09-20",
      shopCode: "1",
      transactions: [],
      vouchers: [
        {
          id: "v-cancel-95",
          pos_bill_number: "KCN6908-0280",
          voucher_num: "527032262695",
          amount: 95,
          status: "cancelled",
          raw_status: "cancelled",
          raw_last_show: {
            voucher: { note: "cancelled", used: 1, amount: 95, balance: 95 },
          },
          created_at: "2026-09-20T09:32:11+07:00",
          updated_at: "2026-09-20T09:37:56+07:00",
        },
        {
          id: "v-used-95",
          pos_bill_number: "KCN6908-0280",
          voucher_num: "554434252406",
          amount: 95,
          status: "used",
          raw_status: "1",
          raw_last_show: {
            voucher: {
              note: "CN bill KCN6908-0280",
              used: 1,
              amount: 95,
              balance: 0,
            },
          },
          created_at: "2026-09-20T09:39:20+07:00",
          updated_at: "2026-09-20T10:49:59+07:00",
        },
        {
          id: "v-used-650",
          pos_bill_number: "KCN6908-0281",
          voucher_num: "919306979112",
          amount: 650,
          status: "used",
          created_at: "2026-09-20T09:46:18+07:00",
          updated_at: "2026-09-20T10:59:08+07:00",
        },
        {
          id: "v-used-180",
          pos_bill_number: "KCN6908-0282",
          voucher_num: "922676492477",
          amount: 180,
          status: "used",
          created_at: "2026-09-20T10:41:40+07:00",
          updated_at: "2026-09-20T10:44:25+07:00",
        },
      ],
    });

    expect(rollup.voucherUsedCount).toBe(3);
    expect(rollup.voucherUsedAmount).toBe(925);
    expect(rollup.voucherCancelledCount).toBe(0);
    expect(rollup.billed).toBe(0);
    expect(rollup.billedNet).toBe(-925);
    expect(rollup.cashNet).toBe(-925);
    expect(rollup.vouchers.find((row) => row.voucherNum === "527032262695")).toMatchObject({
      cashMoved: 0,
      superseded: true,
    });
    expect(rollup.vouchers.find((row) => row.voucherNum === "554434252406")).toMatchObject({
      cashMoved: 95,
      superseded: false,
    });
  });

  it("counts only cash-moving CN / cancel CN from today's live rows", () => {
    const rollup = rollupTigerPayDay({
      date: "2026-09-20",
      shopCode: "1",
      transactions: [
        txn({
          tiger_payment_id: 40,
          payment_no: "PA40",
          amount: 1000,
          total_pay: 1000,
          payload: { payment: { cashList: [{ value: 1000, amount: 1 }] } },
        }),
      ],
      vouchers: [
        {
          id: "v-0279",
          pos_bill_number: "KCN6908-0279",
          amount: 620,
          status: "cancelled",
          raw_status: "cancelled",
          raw_last_show: {
            voucher: { note: "cancelled", used: 1, amount: 620, balance: 620 },
          },
          created_at: "2026-09-20T07:06:13+07:00",
        },
        {
          id: "v-8k",
          pos_bill_number: "8K69-0017076",
          amount: 400,
          status: "cancelled",
          raw_status: "cancelled",
          raw_last_show: {
            voucher: { note: "cancelled", used: 1, amount: 400, balance: 400 },
          },
          created_at: "2026-09-20T08:10:36+07:00",
        },
        {
          id: "v-0280-cancel",
          pos_bill_number: "KCN6908-0280",
          amount: 95,
          status: "cancelled",
          raw_status: "cancelled",
          raw_last_show: {
            voucher: { note: "cancelled", used: 1, amount: 95, balance: 95 },
          },
          created_at: "2026-09-20T09:32:11+07:00",
        },
        {
          id: "v-0280-used",
          pos_bill_number: "KCN6908-0280",
          amount: 95,
          status: "used",
          raw_status: "1",
          raw_last_show: {
            voucher: {
              note: "CN bill KCN6908-0280",
              used: 1,
              amount: 95,
              balance: 0,
            },
          },
          created_at: "2026-09-20T09:39:20+07:00",
        },
        {
          id: "v-0281",
          pos_bill_number: "KCN6908-0281",
          amount: 650,
          status: "used",
          raw_status: "1",
          raw_last_show: {
            voucher: {
              note: "CN bill KCN6908-0281",
              used: 1,
              amount: 650,
              balance: 0,
            },
          },
          created_at: "2026-09-20T09:46:18+07:00",
        },
        {
          id: "v-0282",
          pos_bill_number: "KCN6908-0282",
          amount: 180,
          status: "used",
          created_at: "2026-09-20T10:41:40+07:00",
        },
        {
          id: "v-0283",
          pos_bill_number: "KCN6908-0283",
          amount: 840,
          status: "used",
          raw_status: "1",
          raw_last_show: {
            voucher: {
              note: "CN bill KCN6908-0283",
              used: 1,
              amount: 840,
              balance: 0,
            },
          },
          created_at: "2026-09-20T12:32:38+07:00",
        },
      ],
    });

    expect(rollup.voucherUsedCount).toBe(4);
    expect(rollup.voucherUsedAmount).toBe(1765);
    expect(rollup.voucherCancelledCount).toBe(2);
    expect(rollup.billedNet).toBe(-765);
    expect(rollup.cashNet).toBe(-765);
  });

  it("never treats a cancelled CN as cash back into the machine", () => {
    const rollup = rollupTigerPayDay({
      date: "2026-09-20",
      shopCode: "1",
      transactions: [
        txn({
          tiger_payment_id: 40,
          payment_no: "PA40",
          amount: 1000,
          total_pay: 1000,
          payload: { payment: { cashList: [{ value: 1000, amount: 1 }] } },
        }),
      ],
      vouchers: [
        {
          id: "v-cancel-before-voucher",
          pos_bill_number: "KCN6908-0299",
          amount: 200,
          status: "cancelled",
          raw_status: "cancelled",
          raw_last_show: {
            voucher: { note: "cancelled", used: 1, amount: 200, balance: 0 },
          },
          created_at: "2026-09-20T11:00:00+07:00",
        },
      ],
    });
    expect(rollup.voucherUsedAmount).toBe(0);
    expect(rollup.voucherCancelledCount).toBe(1);
    expect(rollup.cashNet).toBe(1000);
    expect(rollup.billedNet).toBe(1000);
    expect(rollup.vouchers[0]).toMatchObject({
      cashMoved: 0,
      cashDirection: "none",
    });
  });

  it("does not move the day total when a CN voucher is only cancelled", () => {
    const rollup = rollupTigerPayDay({
      date: "2026-09-20",
      shopCode: "1",
      transactions: [
        txn({
          tiger_payment_id: 40,
          payment_no: "PA40",
          amount: 1000,
          total_pay: 1000,
          payload: { payment: { cashList: [{ value: 1000, amount: 1 }] } },
        }),
      ],
      vouchers: [
        {
          id: "v-cancel-only",
          pos_bill_number: "KCN6908-0279",
          amount: 620,
          status: "cancelled",
          created_at: "2026-09-20T07:06:13+07:00",
        },
      ],
    });
    expect(rollup.billed).toBe(1000);
    expect(rollup.billedNet).toBe(1000);
    expect(rollup.voucherUsedAmount).toBe(0);
    expect(rollup.voucherCancelledCount).toBe(1);
    expect(rollup.vouchers[0]?.cashMoved).toBe(0);
  });
});

describe("voucher cashbox payout", () => {
  it("treats Tiger used=1 + note=cancelled + leftover balance as no cash moved", () => {
    expect(
      classifyVoucherCash({
        amount: 95,
        status: "cancelled",
        raw_status: "cancelled",
        raw_last_show: {
          voucher: { note: "cancelled", used: 1, amount: 95, balance: 95 },
        },
      })
    ).toEqual({ direction: "none", amount: 0 });
    expect(
      voucherCashMoved({
        amount: 95,
        status: "cancelled",
        raw_status: "cancelled",
        raw_last_show: {
          voucher: { note: "cancelled", used: 1, amount: 95, balance: 95 },
        },
      })
    ).toBe(0);
  });

  it("treats used=1 and balance 0 as cash paid", () => {
    expect(
      classifyVoucherCash({
        amount: 95,
        status: "used",
        raw_status: "1",
        raw_last_show: {
          voucher: { note: "CN bill KCN6908-0280", used: 1, amount: 95, balance: 0 },
        },
      })
    ).toEqual({ direction: "out", amount: 95 });
  });

  it("counts a used correction when Tiger still says cancelled", () => {
    expect(
      classifyVoucherCash({
        amount: 1600,
        status: "used",
        raw_status: "used",
        raw_last_show: {
          voucher: {
            note: "cancelled",
            used: 1,
            amount: 1600,
            balance: 1600,
          },
        },
      })
    ).toEqual({ direction: "out", amount: 1600 });
  });

  it("treats any cancelled CN as no cash, including used=1 leftovers", () => {
    expect(
      classifyVoucherCash({
        amount: 200,
        status: "cancelled",
        raw_last_show: {
          voucher: { note: "cancelled", used: 1, amount: 200, balance: 0 },
        },
      })
    ).toEqual({ direction: "none", amount: 0 });
  });
});

describe("expense cash vouchers", () => {
  it("detects chatbot expense vouchers by bill id or EXC number", () => {
    expect(
      isExpenseCashVoucher({
        pos_bill_id: "expense-cash:abc",
        pos_bill_number: "EXC12",
      })
    ).toBe(true);
    expect(isExpenseCashVoucher({ pos_bill_number: "EXC3" })).toBe(true);
    expect(isExpenseCashVoucher({ pos_bill_number: "KCN6908-0280" })).toBe(
      false
    );
    expect(
      isExpenseCashVoucher({
        pos_bill_id: "expense-cash-return:abc",
        pos_bill_number: "EXR7",
      })
    ).toBe(false);
  });

  it("detects cash returns by expense-cash-return id or EXR number", () => {
    expect(
      isExpenseCashReturnAttempt({
        pos_bill_id: "expense-cash-return:abc",
        pos_bill_number: "EXR7",
      })
    ).toBe(true);
    expect(isExpenseCashReturnAttempt({ pos_bill_number: "EXR8" })).toBe(true);
    expect(
      isExpenseCashReturnAttempt({
        pos_bill_id: "expense-cash:abc",
        pos_bill_number: "EXC3",
      })
    ).toBe(false);
  });

  it("splits expense cash out of CN and subtracts both from cash net", () => {
    const rollup = rollupTigerPayDay({
      date: "2026-09-20",
      shopCode: "1",
      transactions: [
        txn({
          tiger_payment_id: 1,
          payment_no: "PA1",
          payment_type: "cash",
          status: "success",
          amount: 5000,
          total_pay: 5000,
          change_amount: 0,
          tiger_created_at: "2026-09-20T10:00:00+07:00",
          tiger_updated_at: "2026-09-20T10:00:00+07:00",
          payload: {},
        }),
      ],
      vouchers: [
        {
          id: "cn-1",
          pos_bill_number: "KCN6908-0282",
          voucher_num: "111",
          amount: 200,
          status: "used",
          created_at: "2026-09-20T11:00:00+07:00",
          updated_at: "2026-09-20T11:05:00+07:00",
        },
        {
          id: "exc-1",
          pos_bill_id: "expense-cash:req-1",
          pos_bill_number: "EXC7",
          voucher_num: "222",
          amount: 500,
          status: "used",
          created_at: "2026-09-20T12:00:00+07:00",
          updated_at: "2026-09-20T12:10:00+07:00",
        },
      ],
      expenseCashRequests: [
        {
          id: "req-1",
          short_code: 7,
          reason: "ค่าน้ำมัน",
          requester_name: "สมชาย",
          reviewed_by_name: "Peung",
          voucher_attempt_id: "exc-1",
          amount: 500,
          status: "paid",
        },
      ],
    });

    expect(rollup.voucherUsedCount).toBe(1);
    expect(rollup.voucherUsedAmount).toBe(200);
    expect(rollup.expenseCashOutCount).toBe(1);
    expect(rollup.expenseCashOutAmount).toBe(500);
    expect(rollup.cashNet).toBe(4800);
    expect(rollup.cashNetAfterExpense).toBe(4300);
    expect(rollup.settledNet).toBe(4800);
    expect(rollup.settledNetAfterExpense).toBe(4300);
    expect(rollup.billedNet).toBe(4800);
    expect(rollup.vouchers).toHaveLength(1);
    expect(rollup.expenseCash).toEqual([
      expect.objectContaining({
        id: "exc-1",
        shortCode: 7,
        reason: "ค่าน้ำมัน",
        requesterName: "สมชาย",
        reviewedByName: "Peung",
        cashMoved: 500,
        posBillNumber: "EXC7",
      }),
    ]);
    expect(rollup.expenseCashReturnIn).toBe(0);
    expect(rollup.parts9ComparableNet).toBe(rollup.settledNet);
    expect(rollup.parts9MachineDiff).toBe(rollup.expenseCashOutAmount);
  });

  it("keeps cash returns in machine totals but strips them for PARTS9", () => {
    const rollup = rollupTigerPayDay({
      date: "2026-12-09",
      shopCode: "1",
      transactions: [
        txn({
          tiger_payment_id: 1,
          payment_no: "PA-SALE",
          payment_type: "cash",
          status: "success",
          amount: 1000,
          total_pay: 1000,
          change_amount: 0,
          tiger_created_at: "2026-12-09T10:00:00+07:00",
          tiger_updated_at: "2026-12-09T10:00:00+07:00",
          payload: {},
        }),
        txn({
          tiger_payment_id: 10072,
          payment_no: "PA2612090069",
          payment_type: "cash",
          status: "success",
          amount: 84,
          total_pay: 84,
          change_amount: 0,
          tiger_created_at: "2026-12-09T14:10:00+07:00",
          tiger_updated_at: "2026-12-09T14:10:00+07:00",
          payload: {},
        }),
        txn({
          tiger_payment_id: 10091,
          payment_no: "PA2612090088",
          payment_type: "cash",
          status: "success",
          amount: 209,
          total_pay: 209,
          change_amount: 0,
          tiger_created_at: "2026-12-09T16:17:00+07:00",
          tiger_updated_at: "2026-12-09T16:17:00+07:00",
          payload: {},
        }),
      ],
      attempts: [
        {
          tiger_payment_id: 10072,
          pos_bill_id: "expense-cash-return:ret-7",
          pos_bill_number: "EXR7",
          amount: 84,
          submitted_by_name: "Staff",
        },
        {
          tiger_payment_id: 10091,
          pos_bill_id: "expense-cash-return:ret-8",
          pos_bill_number: "EXR8",
          amount: 209,
          submitted_by_name: "Staff",
        },
      ],
      vouchers: [
        {
          id: "exc-1",
          pos_bill_id: "expense-cash:req-139",
          pos_bill_number: "EXC139",
          voucher_num: "1",
          amount: 1000,
          status: "used",
          created_at: "2026-12-09T13:00:00+07:00",
          updated_at: "2026-12-09T13:05:00+07:00",
        },
      ],
      expenseCashRequests: [
        {
          id: "req-139",
          short_code: 139,
          reason: "ค่าของใช้ภายในร้าน",
          voucher_attempt_id: "exc-1",
          amount: 1000,
          status: "paid",
        },
      ],
      externalTransferRows: [
        {
          id: "x1",
          pos_bill_number: "B1",
          bill_amount: 1140,
          amount_match: true,
          ai_status: "ok",
          status: "recorded",
          submitted_by_name: "Ops",
          created_at: "2026-12-09T11:00:00+07:00",
        },
      ],
      expenseCashReturns: [
        {
          id: "ret-7",
          short_code: 7,
          amount: 84,
          status: "returned",
          source_request_id: "req-139",
          request_short_code: 139,
          request_reason: "ค่าของใช้ภายในร้าน",
          tiger_payment_id: 10072,
          tiger_payment_no: "PA2612090069",
          returned_at: "2026-12-09T14:10:55+07:00",
          returner_name: "Staff",
        },
        {
          id: "ret-8",
          short_code: 8,
          amount: 209,
          status: "returned",
          source_request_id: "req-140",
          request_short_code: 140,
          request_reason: "ส่งเอกสารบัญชี",
          tiger_payment_id: 10091,
          tiger_payment_no: "PA2612090088",
          returned_at: "2026-12-09T16:18:01+07:00",
          returner_name: "Staff",
        },
      ],
    });

    // Machine truth still includes the 84+209 cash returns.
    expect(rollup.cashIn).toBe(1293);
    expect(rollup.settledNet).toBe(1293);
    expect(rollup.expenseCashOutAmount).toBe(1000);
    expect(rollup.settledNetAfterExpense).toBe(293);

    expect(rollup.expenseCashReturnIn).toBe(293);
    expect(rollup.expenseCashReturnCount).toBe(2);
    expect(rollup.externalTransferIn).toBe(1140);
    expect(rollup.parts9AdjustmentNet).toBe(847); // 1140 - 293
    expect(rollup.parts9ComparableNet).toBe(2140); // 1293 + 1140 - 293
    expect(rollup.parts9MachineDiff).toBe(1847); // 2140 - 293
    expect(rollup.parts9MachineDiff).toBe(
      rollup.externalTransferIn -
        rollup.expenseCashReturnIn +
        rollup.expenseCashOutAmount
    );
    expect(rollup.expenseCashReturns).toEqual([
      expect.objectContaining({
        requestShortCode: 140,
        amount: 209,
      }),
      expect.objectContaining({
        requestShortCode: 139,
        amount: 84,
      }),
    ]);
    expect(
      rollup.bills.find((b) => b.tigerPaymentId === 10072)?.expenseCashReturn
    ).toEqual(
      expect.objectContaining({
        requestShortCode: 139,
        returnShortCode: 7,
      })
    );
  });
});

describe("Tiger Pay snapshot mapping", () => {
  it("maps hopper snapshot rows and piece counts", () => {
    const snapshot = mapCashSnapshot({
      id: "snap-1",
      captured_at: "2026-09-20T10:00:00+07:00",
      biz_day: "2026-09-20",
      trigger: "webhook",
      change_ready: true,
      change_level: "orange",
      change_reasons: ["ธนบัตร 20 เหลือ 5 ใบ"],
      items: [
        { type: "Banknote", value: 20, amount: 5 },
        { type: "Coin", value: 10, amount: 12 },
      ],
      total_baht: 220,
      cash_box_items: [{ type: "Banknote", value: 1000, amount: 228 }],
      cash_box_total_baht: 228000,
      shop_code: "1",
    });
    expect(snapshot?.change_level).toBe("orange");
    expect(hopperItemCounts(snapshot?.items)["20"]).toBe(5);
    expect(snapshot?.items.find((item) => item.value === 20)?.enabled).toBeUndefined();
    expect(hopperItemCounts(snapshot?.items)["10"]).toBe(12);
    expect(snapshot?.cash_box_total_baht).toBe(228000);
    expect(hopperItemCounts(snapshot?.cash_box_items)["1000"]).toBe(228);
  });

  it("defaults missing cash_box fields to empty", () => {
    const snapshot = mapCashSnapshot({
      id: "snap-2",
      captured_at: "2026-09-20T10:00:00+07:00",
      biz_day: "2026-09-20",
      trigger: "manual",
      change_ready: true,
      change_level: "green",
      change_reasons: [],
      items: [],
      total_baht: 0,
      shop_code: "1",
    });
    const disabled = mapCashSnapshot({
      id: "snap-disabled",
      captured_at: "2026-11-04T10:00:00+07:00",
      biz_day: "2026-11-04",
      trigger: "manual",
      change_ready: true,
      change_level: "orange",
      change_reasons: ["ธนบัตร 100 ถูกปิด เหลือ 95 ใบ"],
      items: [{ type: "Banknote", value: 100, amount: 95, enabled: false }],
      total_baht: 9500,
      shop_code: "1",
    });
    expect(disabled?.items).toEqual([
      { type: "Banknote", value: 100, amount: 95, enabled: false },
    ]);
    expect(snapshot?.cash_box_items).toEqual([]);
    expect(snapshot?.cash_box_total_baht).toBe(0);
  });
});

describe("KBANK QR month total", () => {
  it("uses the Bangkok month of the selected day", () => {
    expect(bangkokMonthWindow("2026-09-25")).toEqual({
      yearMonth: "2026-09",
      fromIso: "2026-09-01T00:00:00+07:00",
      toIso: "2026-10-01T00:00:00+07:00",
    });
    expect(bangkokMonthWindow("2026-12-01").toIso).toBe(
      "2027-01-01T00:00:00+07:00"
    );
  });

  it("sums successful paid amounts and ignores missing total_pay", () => {
    expect(
      sumKbankQrPaid([
        { total_pay: "100.50", amount: "1" },
        { total_pay: null, amount: "20" },
        { total_pay: "0.10", amount: "9" },
      ])
    ).toEqual({ total: 120.6, count: 3 });
    expect(formatThaiMonth("2026-09")).toContain("2569");
  });

  it("merges cloud QR paid amounts and skips refs already on Tiger QR", () => {
    expect(
      mergeKbankQrMonthPaid({
        tigerRows: [
          {
            total_pay: "100",
            amount: "100",
            payment_no: "PA-TIGER",
            ref_no_1: "REF-SHARED",
            ref_no_2: null,
          },
        ],
        cloudRows: [
          {
            paid_amount: "250.35",
            amount: "250.35",
            ref1: "QRTS-CLOUD",
            ref2: "QRTS-CLOUD",
          },
          {
            paid_amount: "999",
            amount: "999",
            ref1: "REF-SHARED",
            ref2: "REF-SHARED",
          },
          {
            paid_amount: null,
            amount: "40",
            ref1: "QRTS-FALLBACK",
            ref2: null,
          },
        ],
      })
    ).toEqual({ total: 390.35, count: 3 });
  });
});

describe("external transfer (โอนนอกระบบ)", () => {
  const cashTxn = txn({
    tiger_payment_id: 1,
    payment_no: "PA1",
    payment_type: "cash",
    status: "success",
    amount: 100,
    total_pay: 100,
    tiger_created_at: "2026-12-02T10:00:00+07:00",
    payload: {},
  });

  it("flags mismatch, unreadable and unavailable slips; ignores cancelled", () => {
    expect(
      isExternalTransferFlagged({ status: "recorded", amount_match: true, ai_status: "ok" })
    ).toBe(false);
    expect(
      isExternalTransferFlagged({ status: "recorded", amount_match: false, ai_status: "ok" })
    ).toBe(true);
    expect(
      isExternalTransferFlagged({ status: "recorded", amount_match: false, ai_status: "unavailable" })
    ).toBe(true);
    expect(
      isExternalTransferFlagged({ status: "cancelled", amount_match: false, ai_status: "ok" })
    ).toBe(false);
  });

  it("counts toward billed but not cash, QR or machine net", () => {
    const base = rollupTigerPayDay({
      date: "2026-12-02",
      shopCode: "1",
      transactions: [cashTxn],
    });
    const rollup = rollupTigerPayDay({
      date: "2026-12-02",
      shopCode: "1",
      transactions: [cashTxn],
      externalTransferRows: [
        {
          id: "x1",
          pos_bill_number: "B1",
          bill_amount: 250,
          slip_amount: 250,
          amount_match: true,
          ai_status: "ok",
          slip_path: "public/tiger_pay/external_transfer/2026-12-02/x1.jpg",
          status: "recorded",
          submitted_by_name: "Ops",
          created_at: "2026-12-02T11:00:00+07:00",
        },
        {
          id: "x2",
          pos_bill_number: "B2",
          bill_amount: 40.5,
          slip_amount: 40,
          amount_match: false,
          ai_status: "ok",
          status: "recorded",
          submitted_by_name: "Ops",
          created_at: "2026-12-02T12:00:00+07:00",
        },
        {
          id: "x3",
          pos_bill_number: "B3",
          bill_amount: 999,
          amount_match: true,
          ai_status: "ok",
          status: "cancelled",
          submitted_by_name: "Ops",
          created_at: "2026-12-02T12:30:00+07:00",
        },
        {
          id: "x4",
          pos_bill_number: "B4",
          bill_amount: 500,
          amount_match: true,
          ai_status: "ok",
          status: "recorded",
          submitted_by_name: "Ops",
          created_at: "2026-12-01T12:00:00+07:00",
        },
      ],
    });

    expect(rollup.externalTransferIn).toBe(290.5);
    expect(rollup.externalTransferCount).toBe(2);
    expect(rollup.externalTransferFlaggedCount).toBe(1);
    expect(rollup.billed).toBe(base.billed + 290.5);
    expect(rollup.cashIn).toBe(base.cashIn);
    expect(rollup.qrPromptpayIn).toBe(base.qrPromptpayIn);
    expect(rollup.settledNet).toBe(base.settledNet);
    expect(rollup.methodMix.find((m) => m.key === "external_transfer")).toEqual({
      key: "external_transfer",
      count: 2,
      baht: 290.5,
    });
    const rows = rollup.bills.filter((b) => b.paymentType === "external_transfer");
    expect(rows).toHaveLength(2);
    expect(rows.find((b) => b.externalTransfer?.id === "x2")?.externalTransfer?.flagged).toBe(true);
    expect(rollup.hourly[11].billed).toBe(250);
  });

  it("counts a reversed cash payment once as the confirmed transfer", () => {
    const cash = txn({
      tiger_payment_id: 11148,
      payment_no: "PA2612230016",
      payment_type: "cash",
      status: "success",
      amount: 738,
      total_pay: 2000,
      change_amount: 1262,
      tiger_created_at: "2026-12-23T09:10:07+07:00",
      payload: {
        payment: {
          cashList: [{ value: 1000, amount: 2 }],
          change: { cashList: [{ value: 1000, amount: 1 }, { value: 262, amount: 1 }] },
        },
      },
    });
    const rollup = rollupTigerPayDay({
      date: "2026-12-23",
      shopCode: "1",
      transactions: [cash],
      attempts: [
        {
          tiger_payment_id: 11148,
          pos_bill_number: "TR6912-059",
          submitted_by_name: "Nok Garage (KCW)",
          amount: 738.3,
        },
      ],
      externalTransferRows: [
        {
          id: "f00b9609f942411b9950",
          pos_bill_number: "TR6912-059",
          bill_amount: 738.3,
          slip_amount: 738.3,
          amount_match: true,
          ai_status: "ok",
          status: "recorded",
          submitted_by_name: "M",
          created_at: "2026-12-23T09:10:06+07:00",
        },
      ],
      withdrawRows: [
        {
          tiger_transaction_id: 11964,
          transaction_no: "TX2612230040",
          amount: 738,
          status: "success",
          ref_no: "PA2612230016",
          note: "ส่งเงินผิดบิลค่ะ",
          submitted_by_name: "16002",
          tiger_created_at: "2026-12-23T09:41:53+07:00",
          payload: {
            amount: 738,
            dispenseAmount: 738,
            dispense500: 1,
            dispense100: 2,
            dispense20: 1,
            dispense5: 3,
            dispense2: 1,
            dispense1: 1,
          },
        },
      ],
    });

    expect(rollup.billed).toBe(738.3);
    expect(rollup.posBilled).toBe(738.3);
    expect(rollup.cashIn).toBe(2000);
    expect(rollup.changeOut).toBe(1262);
    expect(rollup.withdrawOut).toBe(738);
    expect(rollup.cashNet).toBe(0);
    expect(rollup.settledNet).toBe(0);
    expect(rollup.parts9ComparableNet).toBe(738.3);
    expect(rollup.reversedCashCount).toBe(1);
    expect(rollup.cashFloorRemainder).toBe(0);
    expect(rollup.methodMix.find((row) => row.key === "cash")).toBeUndefined();
    expect(rollup.methodMix.find((row) => row.key === "external_transfer")?.baht).toBe(738.3);
    expect(rollup.denomOut["500"]).toBe(1);
    expect(rollup.bills.some((bill) => bill.reversedByWithdraw)).toBe(true);
    expect(rollup.bills.find((bill) => bill.paymentType === "withdraw")?.posBillNumber).toBe(
      "TR6912-059"
    );
  });

  it("defaults to zero when no external transfers are passed", () => {
    const rollup = rollupTigerPayDay({
      date: "2026-12-02",
      shopCode: "1",
      transactions: [],
    });
    expect(rollup.externalTransferIn).toBe(0);
    expect(rollup.externalTransferCount).toBe(0);
  });
});
