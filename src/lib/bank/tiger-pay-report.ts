import { formatBaht } from "@/lib/bi/sales-format";
import { TR_QR_LABEL } from "@/lib/bank/tiger-pay-format";
import type { TigerPayDailyRollup } from "@/lib/bank/tiger-pay-daily";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const TIGER_PAY_REPORT_NOTES = [
  {
    term: "เงินสดรับเข้า",
    meaning: "เงินลูกค้าที่ชำระเป็นเงินสดผ่านเครื่อง Tiger (นับจากยอดเงินในเครื่อง)",
  },
  {
    term: "QR / PromptPay",
    meaning: "เงินลูกค้าที่ชำระออนไลน์ (ไม่ผ่าน hopper)",
  },
  {
    term: "โอนนอกระบบ",
    meaning:
      "บิลที่ลูกค้าโอนเข้าบัญชีโดยตรง (ไม่ผ่านเครื่อง/QR ออนไลน์) แนบสลิปที่ Companion — นับในยอดบิล แต่ไม่รวมในเงินสดและยอดสุทธิของเครื่อง",
  },
  {
    term: TR_QR_LABEL,
    meaning:
      "บิล TR ที่ลูกค้าโอนผ่าน QR K SHOP และพนักงานแนบหลักฐานที่ Companion แล้ว — นับในยอดบิลและยอดเทียบ PARTS9 แต่ไม่รวมในเงินสด, QR / PromptPay และยอดสุทธิของเครื่อง (QR ที่รอชำระไม่นับในยอดใด)",
  },
  {
    term: "เงินถอนออก",
    meaning: "เงินที่จ่ายออกให้ลูกค้าจากการทอน",
  },
  {
    term: "ถอนเงินจากเครื่อง",
    meaning:
      "เงินที่ผู้จัดการถอนออกจาก hopper ถ้าอ้างอิงรายการเงินสดที่ยกเลิกการขาย ยอดบิลจะไม่นับเงินสดนั้นซ้ำ แต่เงินเข้าและเงินทอนยังอยู่ในยอดเครื่อง",
  },
  {
    term: "จ่ายคืนลูกค้า (CN)",
    meaning: "เงินที่จ่ายออกจากเครื่อง เพื่อคืนลูกค้า (ยกเลิก / คืนสินค้า)",
  },
  {
    term: "เบิกเงิน (แชทบอท)",
    meaning: "เงินที่จ่ายออกจากเครื่องตามคำขอเบิกเงินจากแชทบอท (ไม่ใช่รายการ POS)",
  },
  {
    term: "คืนเงินเข้าตู้",
    meaning:
      "เงินเหลือจากคำขอเบิกที่นำกลับเข้าเครื่อง Tiger (EXR) — นับในเงินสดของเครื่อง แต่ไม่ใช่ยอดขาย PARTS9",
  },
  {
    term: "เงินสดรับสุทธิวันนี้",
    meaning: "เงินสดจากการขายวันนี้ หักเงินถอนและที่จ่ายคืนในเครื่อง (เทียบ POS ไม่หักเบิกเงิน)",
  },
  {
    term: "ยอดรับชำระสุทธิ",
    meaning: "ยอดเงินที่รับเข้าทั้งหมด หักถอนและจ่ายคืนลูกค้า (เทียบ POS ไม่หักเบิกเงิน)",
  },
  {
    term: "หลังหักเบิกเงิน",
    meaning: "ยอดสุทธิในเครื่องจริง หลังหักเงินที่เบิกออกผ่านแชทบอท",
  },
  {
    term: "ยอดเทียบ PARTS9",
    meaning:
      `ยอดรับชำระสุทธิ + โอนนอกระบบ + ${TR_QR_LABEL} − คืนเงินเข้าตู้ (เบิกเงินแชทบอทไม่รวมอยู่แล้ว)`,
  },
] as const;

export function formatReportDate(iso: string): string {
  const match = ISO_DATE.exec(iso);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function isoDateToLocalDate(iso: string): Date | undefined {
  const match = ISO_DATE.exec(iso);
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function localDateToIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatReportBaht(value: number, precise = true): string {
  return formatBaht(value, precise);
}

export type TigerPayReportChartRow = {
  key: "cashIn" | "changeOut" | "withdraw" | "qr" | "cn" | "expense";
  label: string;
  value: number;
  fill: string;
};

export function tigerPayReportChartRows(
  today: Pick<
    TigerPayDailyRollup,
    | "cashIn"
    | "changeOut"
    | "withdrawOut"
    | "qrPromptpayIn"
    | "voucherUsedAmount"
    | "expenseCashOutAmount"
  >
): TigerPayReportChartRow[] {
  return [
    {
      key: "cashIn",
      label: "เงินสดรับเข้า",
      value: today.cashIn,
      fill: "#22c55e",
    },
    {
      key: "changeOut",
      label: "เงินถอนออก",
      value: today.changeOut,
      fill: "#fb7185",
    },
    {
      key: "withdraw",
      label: "ถอนเงินจากเครื่อง",
      value: today.withdrawOut,
      fill: "#e11d48",
    },
    {
      key: "qr",
      label: "QR / PromptPay",
      value: today.qrPromptpayIn,
      fill: "#3b82f6",
    },
    {
      key: "cn",
      label: "จ่ายคืนลูกค้า (CN)",
      value: today.voucherUsedAmount,
      fill: "#6366f1",
    },
    {
      key: "expense",
      label: "เบิกเงิน (แชทบอท)",
      value: today.expenseCashOutAmount,
      fill: "#f59e0b",
    },
  ];
}
