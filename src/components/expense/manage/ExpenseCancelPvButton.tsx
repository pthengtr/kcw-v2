"use client";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { createClient } from "@/lib/supabase/client";
import { Ban } from "lucide-react";
import { useContext, useState } from "react";
import { ExpenseContext, ExpenseContextType } from "../ExpenseProvider";
import { toast } from "sonner";
import { canCancelExpensePv } from "@/lib/expense/pv-issue";
import { cancelExpensePvNumber } from "@/lib/expense/pv-number-api";
import { ExpenseReceiptType } from "@/lib/types/models";

type ExpenseCancelPvButtonProps = {
  canIssuePv?: boolean;
  size?: "default" | "sm" | "lg" | "icon" | null | undefined;
  receipt?: ExpenseReceiptType | null;
};

/** Soft-cancel an active PV; keeps the number for history / no-reuse. */
export default function ExpenseCancelPvButton({
  canIssuePv = false,
  size = "sm",
  receipt,
}: ExpenseCancelPvButtonProps) {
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
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");

  if (!canIssuePv || !target) return null;
  if (!canCancelExpensePv(target)) return null;

  async function handleCancel() {
    if (!target) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      toast.error("ต้องระบุเหตุผลการยกเลิกใบสำคัญจ่าย");
      return;
    }

    setBusy(true);
    try {
      const { pv_cancelled_at, pv_cancel_reason, pv_cancelled_by, error } =
        await cancelExpensePvNumber(
          createClient(),
          target.receipt_uuid,
          trimmed
        );
      if (error || !pv_cancelled_at) {
        toast.error(error ?? "ยกเลิกใบสำคัญจ่ายไม่สำเร็จ");
        return;
      }

      const updated = {
        ...target,
        pv_cancelled_at,
        pv_cancel_reason,
        pv_cancelled_by,
      };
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
      setOpen(false);
      setReason("");
      toast.success(`ยกเลิกใบสำคัญจ่าย ${target.pv_number} แล้ว`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setReason("");
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size={size}
          title="ยกเลิกใบสำคัญจ่าย — เก็บเลข PV เป็นประวัติ ไม่ใช้ซ้ำ"
        >
          <Ban /> ยกเลิกใบสำคัญจ่าย
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>ยกเลิกใบสำคัญจ่าย {target.pv_number}</DialogTitle>
          <DialogDescription>
            ยกเลิกเฉพาะใบสำคัญจ่าย — บิลค่าใช้จ่าย ใบลดหนี้ เอกสารแนบ รายงานภาษี
            และ BI ไม่เปลี่ยน เลข PV เดิมเก็บเป็นประวัติและไม่นำกลับมาใช้ซ้ำ
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 py-2">
          <Label htmlFor="pv-cancel-reason">เหตุผลการยกเลิก</Label>
          <Textarea
            id="pv-cancel-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="เช่น มีใบลดหนี้เต็มจำนวน ทำให้ค่าใช้จ่ายสุทธิเป็น 0 บาท"
            rows={3}
          />
        </div>
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={busy}
          >
            ปิด
          </Button>
          <Button
            variant="destructive"
            onClick={handleCancel}
            disabled={busy || !reason.trim()}
          >
            {busy ? "กำลังยกเลิก…" : "ยืนยันยกเลิกใบสำคัญ"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
