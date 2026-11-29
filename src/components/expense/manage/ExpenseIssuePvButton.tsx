"use client";

import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { FilePlus2 } from "lucide-react";
import { useContext, useState } from "react";
import { ExpenseContext, ExpenseContextType } from "../ExpenseProvider";
import { toast } from "sonner";
import { canManuallyIssueExpensePv } from "@/lib/expense/pv-issue";
import { forceIssueExpensePvNumber } from "@/lib/expense/pv-number-api";
import { useParams } from "next/navigation";
import { UUID } from "@/lib/types/models";

type ExpenseIssuePvButtonProps = {
  canIssuePv?: boolean;
  size?: "default" | "sm" | "lg" | "icon" | null | undefined;
};

export default function ExpenseIssuePvButton({
  canIssuePv = false,
  size = "sm",
}: ExpenseIssuePvButtonProps) {
  const { selectedReceipt, setSelectedReceipt, getExpense, expenseReceipts, setExpenseReceipts } =
    useContext(ExpenseContext) as ExpenseContextType;
  const { branch }: { branch: UUID } = useParams();
  const [busy, setBusy] = useState(false);

  if (!canIssuePv || !selectedReceipt) return null;
  if (!canManuallyIssueExpensePv(selectedReceipt)) return null;

  async function handleIssue() {
    if (!selectedReceipt) return;
    setBusy(true);
    try {
      const supabase = createClient();
      const { pv_number, error } = await forceIssueExpensePvNumber(
        supabase,
        selectedReceipt.receipt_uuid
      );
      if (error || !pv_number) {
        toast.error(error ?? "ออกใบสำคัญจ่ายไม่สำเร็จ");
        return;
      }

      const updated = { ...selectedReceipt, pv_number };
      setSelectedReceipt(updated);
      setExpenseReceipts(
        expenseReceipts.map((r) =>
          r.receipt_uuid === updated.receipt_uuid ? updated : r
        )
      );
      getExpense(branch);
      toast.success(`ออกใบสำคัญจ่าย ${pv_number} สำเร็จ`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      variant="outline"
      size={size}
      disabled={busy}
      onClick={handleIssue}
      title="ออกใบสำคัญจ่ายสำหรับกรณีพิเศษ"
    >
      <FilePlus2 /> ออกใบสำคัญจ่าย
    </Button>
  );
}
