"use client";

import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { FileX2, Undo2 } from "lucide-react";
import { useContext, useState } from "react";
import { ExpenseContext, ExpenseContextType } from "../ExpenseProvider";
import { toast } from "sonner";
import {
  canToggleExpensePvWaived,
  isExpensePvWaived,
} from "@/lib/expense/pv-issue";
import { setExpensePvWaived } from "@/lib/expense/pv-number-api";
import { ExpenseReceiptType } from "@/lib/types/models";

type ExpenseWaivePvButtonProps = {
  canIssuePv?: boolean;
  size?: "default" | "sm" | "lg" | "icon" | null | undefined;
  receipt?: ExpenseReceiptType | null;
};

/** Toggle between รอออก and ไม่ออกใบสำคัญจ่าย for bills without a PV number. */
export default function ExpenseWaivePvButton({
  canIssuePv = false,
  size = "sm",
  receipt,
}: ExpenseWaivePvButtonProps) {
  const {
    selectedReceipt,
    setSelectedReceipt,
    selectedVoucher,
    setSelectedVoucher,
    expenseVouchers,
    setExpenseVouchers,
    expenseReceipts,
    setExpenseReceipts,
  } = useContext(ExpenseContext) as ExpenseContextType;
  const target = receipt ?? selectedReceipt ?? selectedVoucher;
  const [busy, setBusy] = useState(false);

  if (!canIssuePv || !target) return null;
  if (!canToggleExpensePvWaived(target)) return null;

  const waived = isExpensePvWaived(target);

  async function handleToggle() {
    if (!target) return;
    setBusy(true);
    try {
      const { pv_waived_at, error } = await setExpensePvWaived(
        createClient(),
        target.receipt_uuid,
        !waived
      );
      if (error) {
        toast.error(error);
        return;
      }

      const updated = { ...target, pv_waived_at };
      if (selectedReceipt?.receipt_uuid === updated.receipt_uuid) {
        setSelectedReceipt(updated);
        setExpenseReceipts(
          expenseReceipts.map((r) =>
            r.receipt_uuid === updated.receipt_uuid ? updated : r
          )
        );
      }
      if (selectedVoucher?.receipt_uuid === updated.receipt_uuid) {
        setSelectedVoucher(updated);
        setExpenseVouchers(
          expenseVouchers.map((r) =>
            r.receipt_uuid === updated.receipt_uuid ? updated : r
          )
        );
      }
      toast.success(
        waived ? "เปลี่ยนกลับเป็นรอออกใบสำคัญจ่ายแล้ว" : "ตั้งเป็นไม่ออกใบสำคัญจ่ายแล้ว"
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      variant="outline"
      size={size}
      onClick={handleToggle}
      disabled={busy}
      title={
        waived
          ? "เปลี่ยนกลับเป็นรอออกใบสำคัญจ่าย"
          : "ไม่ต้องออกใบสำคัญจ่ายสำหรับรายการนี้"
      }
    >
      {waived ? <Undo2 /> : <FileX2 />}
      {waived ? "เปลี่ยนเป็นรอออก" : "ไม่ออกใบสำคัญจ่าย"}
    </Button>
  );
}
