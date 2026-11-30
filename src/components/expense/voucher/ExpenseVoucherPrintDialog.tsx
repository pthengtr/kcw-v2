"use client";

import { useRef, useState } from "react";
import { useReactToPrint } from "react-to-print";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer } from "lucide-react";
import ExpenseVoucherA4 from "./ExpenseVoucherA4";
import { ExtendedExpenseReceiptType } from "@/lib/types/models";

type ExpenseVoucherPrintDialog = {
  extendedVouchers: ExtendedExpenseReceiptType[];
  disabled?: boolean;
};

export default function ExpenseVoucherPrintDialog({
  extendedVouchers,
  disabled = false,
}: ExpenseVoucherPrintDialog) {
  const [open, setOpen] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: "A4 Document",
    onAfterPrint: () => setOpen(false),
  });

  return (
    <div className="py-4">
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (disabled) return;
          setOpen(next);
        }}
      >
        <DialogTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            disabled={disabled}
            title={
              disabled
                ? "พิมพ์ได้เฉพาะคืนเงินสำรองจ่ายกรรมการที่มีเลขใบสำคัญแล้ว"
                : undefined
            }
          >
            <Printer /> พิมพ์ใบสำคัญจ่าย
          </Button>
        </DialogTrigger>

        <DialogContent className="h-[90dvh] w-[min(90vw,calc(100vw-1rem))] max-w-4xl overflow-auto">
          <DialogHeader>
            <DialogTitle className="text-center">ตัวอย่างก่อนพิมพ์</DialogTitle>
          </DialogHeader>

          <ExpenseVoucherA4
            printRef={printRef}
            extendedVouchers={extendedVouchers}
          />

          <DialogFooter className="mt-6">
            <Button variant="outline" onClick={() => setOpen(false)}>
              ปิด
            </Button>
            <Button onClick={handlePrint}>พิมพ์</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
