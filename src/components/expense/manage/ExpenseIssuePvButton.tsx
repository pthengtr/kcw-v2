"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { createClient } from "@/lib/supabase/client";
import { FilePlus2 } from "lucide-react";
import { useContext, useState } from "react";
import { ExpenseContext, ExpenseContextType } from "../ExpenseProvider";
import { toast } from "sonner";
import {
  canManuallyIssueExpensePv,
  defaultExpenseVoucherDate,
  displayedExpensePaymentDay,
  isPvSeriesAllowed,
} from "@/lib/expense/pv-issue";
import { issueExpensePvNumber } from "@/lib/expense/pv-number-api";
import { useParams } from "next/navigation";
import { ExpenseReceiptType, UUID } from "@/lib/types/models";

type ExpenseIssuePvButtonProps = {
  canIssuePv?: boolean;
  size?: "default" | "sm" | "lg" | "icon" | null | undefined;
  /** Selected table row. The voucher list passes this so the dialog uses that bill. */
  receipt?: ExpenseReceiptType | null;
};

export default function ExpenseIssuePvButton({
  canIssuePv = false,
  size = "sm",
  receipt,
}: ExpenseIssuePvButtonProps) {
  const {
    selectedReceipt,
    setSelectedReceipt,
    selectedVoucher,
    setSelectedVoucher,
    expenseVouchers,
    setExpenseVouchers,
    getExpense,
    expenseReceipts,
    setExpenseReceipts,
  } = useContext(ExpenseContext) as ExpenseContextType;
  const { branch }: { branch: UUID } = useParams();
  const target = receipt ?? selectedReceipt ?? selectedVoucher;
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [voucherDate, setVoucherDate] = useState(() =>
    defaultExpenseVoucherDate(target?.payment_date, new Date(), target?.receipt_date)
  );

  if (!canIssuePv || !target) return null;
  if (!canManuallyIssueExpensePv(target)) return null;

  async function handleIssue() {
    if (!target) return;
    if (!isPvSeriesAllowed(voucherDate)) {
      toast.error("ออกใบสำคัญจ่ายได้ตั้งแต่ชุด 6911 (พ.ย. 2569) เป็นต้นไป");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { pv_number, error } = await issueExpensePvNumber(
        supabase,
        target.receipt_uuid,
        voucherDate
      );
      if (error || !pv_number) {
        toast.error(error ?? "ออกใบสำคัญจ่ายไม่สำเร็จ");
        return;
      }

      const updated = {
        ...target,
        pv_number,
        payment_date: voucherDate,
        pv_cancelled_at: null,
      };
      if (selectedReceipt?.receipt_uuid === updated.receipt_uuid) {
        setSelectedReceipt(updated);
        setExpenseReceipts(
          expenseReceipts.map((r) =>
            r.receipt_uuid === updated.receipt_uuid ? updated : r
          )
        );
        getExpense(branch);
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
      toast.success(`ออกใบสำคัญจ่าย ${pv_number} สำเร็จ`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setVoucherDate(
            defaultExpenseVoucherDate(
              target?.payment_date,
              new Date(),
              target?.receipt_date
            )
          );
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size={size}
          title="ออกใบสำคัญจ่ายสำหรับคืนเงินสำรองจ่ายกรรมการ"
        >
          <FilePlus2 /> ออกใบสำคัญจ่าย
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>ออกใบสำคัญจ่าย</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2 py-2">
          <Label htmlFor="pv-voucher-date">วันที่ใบสำคัญจ่าย</Label>
          <Input
            id="pv-voucher-date"
            type="date"
            value={voucherDate}
            onChange={(e) => setVoucherDate(e.target.value)}
          />
          <p className="text-muted-foreground text-xs">
            {displayedExpensePaymentDay(target.payment_date, target.receipt_date)
              ? "ค่าเริ่มต้นคือวันที่ชำระ — แก้ได้ถ้าวันในใบสำคัญต่างจากวันชำระ"
              : "ยังไม่มีวันที่ชำระ — ค่าเริ่มต้นคือวันนี้ แก้ได้ก่อนยืนยัน"}
          </p>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
            ยกเลิก
          </Button>
          <Button onClick={handleIssue} disabled={busy || !voucherDate}>
            {busy ? "กำลังออก…" : "ยืนยันออกใบสำคัญ"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
