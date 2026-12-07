import { useContext, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import ExpenseGeneralFormDialog from "./ExpenseGeneralCreateFormDialog";
import ExpenseGeneralTable from "./ExpenseGeneralTable";
import { ExpenseContext, ExpenseContextType } from "../ExpenseProvider";
import { Pencil, Plus } from "lucide-react";
import { expenseGeneralFormDefaultValues } from "./ExpenseGeneralCreateForm";
import { Button } from "@/components/ui/button";
import ExpenseGeneralDeleteDialog from "./ExpenseGeneralDeleteDialog";
import ExpenseGeneralSearchForm from "./ExpenseGeneralSearchForm";
import BackButton from "@/components/common/BackButton";
import {
  EXPENSE_HQ_BRANCH_UUID,
  EXPENSE_SYP_BRANCH_UUID,
} from "@/lib/expense/pv-number";

export default function ExpenseGeneralPage() {
  const {
    openCreateExpenseGeneralDialog,
    setOpenCreateExpenseGeneralDialog,
    openUpdateExpenseGeneralDialog,
    setOpenUpdateExpenseGeneralDialog,
    selectedGeneralEntry,
  } = useContext(ExpenseContext) as ExpenseContextType;

  const searchParams = useSearchParams();
  const cashRequestId = searchParams.get("cashRequestId");
  const prefillAmount = Number(searchParams.get("amount") || 0);
  const prefillDesc = searchParams.get("desc") || "";
  const prefillBranch = searchParams.get("branch");

  const createDefaults = useMemo(() => {
    if (!cashRequestId) return expenseGeneralFormDefaultValues;
    return {
      ...expenseGeneralFormDefaultValues,
      description: prefillDesc || expenseGeneralFormDefaultValues.description,
      unit_price: prefillAmount > 0 ? prefillAmount : 0,
      quantity: prefillAmount > 0 ? 1 : 0,
      branch_uuid:
        prefillBranch === "SYP"
          ? EXPENSE_SYP_BRANCH_UUID
          : prefillBranch === "HQ"
            ? EXPENSE_HQ_BRANCH_UUID
            : expenseGeneralFormDefaultValues.branch_uuid,
      remark: `เบิกเงินสด ${cashRequestId.slice(0, 8)}`,
    };
  }, [cashRequestId, prefillAmount, prefillBranch, prefillDesc]);

  useEffect(() => {
    if (cashRequestId) {
      setOpenCreateExpenseGeneralDialog(true);
    }
  }, [cashRequestId, setOpenCreateExpenseGeneralDialog]);

  return (
    <section className="flex w-full flex-col items-center justify-center">
      <div className="h-auto w-full min-w-0 p-2 sm:h-[90vh] sm:p-8">
        <ExpenseGeneralTable>
          <div className="flex w-full min-w-0 flex-col items-stretch justify-start gap-2 sm:flex-row sm:items-center">
            <BackButton href="/expense" />
            <h2 className="px-2 text-lg font-semibold sm:px-4 sm:text-xl">
              ค่าใช้จ่ายทั่วไป
            </h2>
            <div className="min-w-0">
              <ExpenseGeneralSearchForm
                defaultValues={{
                  general_entries_month: "",
                }}
              />
            </div>
          </div>
          <ExpenseGeneralFormDialog
            open={openCreateExpenseGeneralDialog}
            setOpen={setOpenCreateExpenseGeneralDialog}
            dialogTrigger={
              <Button size="sm" variant="outline">
                <Plus /> เพิ่มบิลทั่วไป
              </Button>
            }
            dialogHeader="เพิ่มบิลค่าใชัจ่ายทั่วไป"
            defaultValues={createDefaults}
          />
          {selectedGeneralEntry && (
            <>
              <ExpenseGeneralFormDialog
                open={openUpdateExpenseGeneralDialog}
                setOpen={setOpenUpdateExpenseGeneralDialog}
                dialogTrigger={
                  <Button size="sm" variant="outline">
                    <Pencil /> แก้ไขบิล
                  </Button>
                }
                dialogHeader="แก้ไขบิลค่าใชัจ่ายทั่วไป"
                update
                defaultValues={{
                  entry_date: new Date(selectedGeneralEntry.entry_date),
                  branch_uuid: selectedGeneralEntry.branch_uuid,
                  item_uuid: selectedGeneralEntry.item_uuid,
                  description: selectedGeneralEntry.description,
                  unit_price: selectedGeneralEntry.ref_receipt_uuid
                    ? Math.abs(
                        selectedGeneralEntry.unit_price *
                          selectedGeneralEntry.quantity
                      )
                    : selectedGeneralEntry.unit_price,
                  quantity: selectedGeneralEntry.ref_receipt_uuid
                    ? 1
                    : selectedGeneralEntry.quantity,
                  payment_uuid: selectedGeneralEntry.payment_uuid,
                  remark: selectedGeneralEntry.remark,
                  is_offset: Boolean(selectedGeneralEntry.ref_receipt_uuid),
                  ref_receipt_uuid:
                    selectedGeneralEntry.ref_receipt_uuid ?? "",
                }}
              />
              <ExpenseGeneralDeleteDialog />
            </>
          )}
        </ExpenseGeneralTable>
      </div>
    </section>
  );
}
