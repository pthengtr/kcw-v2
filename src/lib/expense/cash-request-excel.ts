import * as XLSX from "xlsx";

import {
  EXPENSE_CASH_ACCOUNTING_LABEL,
  EXPENSE_CASH_STATUS_LABEL,
  expenseCashAccountingSkipText,
  expenseCashDetailText,
  type ExpenseCashRequest,
} from "@/lib/expense/cash-request";
import {
  expenseCashClearanceKindsLabel,
  type ExpenseCashExpenseKind,
} from "@/lib/expense/cash-request-clearance";
import { formatExpenseCashDateTime } from "@/lib/expense/cash-request-filter";

export type ExpenseCashExcelClearance = {
  returned_sum?: number;
  linked_sum?: number;
  remaining?: number;
  expense_kinds?: string[];
};

function excelRows(
  rows: ExpenseCashRequest[],
  clearanceById: Record<string, ExpenseCashExcelClearance> = {}
) {
  return [
    [
      "เลขที่คำขอ",
      "วันที่สร้าง",
      "วันที่ถอนเงิน",
      "สาขา",
      "ผู้เบิก",
      "รายละเอียดค่าใช้จ่าย",
      "จำนวนเงิน",
      "ยอดคืนแล้ว",
      "ยอดลงค่าใช้จ่าย",
      "ยอดค้างเคลียร์",
      "ประเภทที่ลง",
      "สถานะการเบิกเงิน",
      "สถานะการลงค่าใช้จ่าย",
      "เหตุผลไม่ลงค่าใช้จ่าย",
      "ผู้ลงค่าใช้จ่าย",
      "วันเวลาที่ลงค่าใช้จ่าย",
    ],
    ...rows.map((row) => {
      const clearance = clearanceById[row.id] ?? {};
      const kinds = expenseCashClearanceKindsLabel(
        (clearance.expense_kinds ?? []) as ExpenseCashExpenseKind[]
      );
      return [
        row.short_code,
        formatExpenseCashDateTime(row.created_at),
        formatExpenseCashDateTime(row.paid_at),
        row.branch ?? "",
        row.requester_name || row.requester_line_user_id,
        expenseCashDetailText(row),
        Number(row.amount) || 0,
        Number(clearance.returned_sum) || 0,
        Number(clearance.linked_sum) || 0,
        row.status === "paid"
          ? clearance.remaining != null
            ? Number(clearance.remaining) || 0
            : Number(row.amount) || 0
          : "",
        kinds ?? "",
        EXPENSE_CASH_STATUS_LABEL[row.status] ?? row.status,
        EXPENSE_CASH_ACCOUNTING_LABEL[row.accounting_status] ??
          row.accounting_status,
        expenseCashAccountingSkipText(row) ?? "",
        row.accounting_by_name ?? "",
        formatExpenseCashDateTime(row.accounting_at),
      ];
    }),
  ];
}

export function buildExpenseCashExcelBuffer(
  rows: ExpenseCashRequest[],
  options?: { clearanceById?: Record<string, ExpenseCashExcelClearance> }
): ArrayBuffer {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(
    excelRows(rows, options?.clearanceById)
  );
  XLSX.utils.book_append_sheet(book, sheet, "คำขอเบิกเงินสด");
  return XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

export function expenseCashExcelFilename(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `expense_cash_requests_${y}${m}${d}.xlsx`;
}

export function downloadExpenseCashExcel(
  rows: ExpenseCashRequest[],
  options?: { clearanceById?: Record<string, ExpenseCashExcelClearance> }
): void {
  const buffer = buildExpenseCashExcelBuffer(rows, options);
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = expenseCashExcelFilename();
  a.click();
  URL.revokeObjectURL(url);
}
