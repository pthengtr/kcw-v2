"use client";

import { useCallback, useContext, useEffect } from "react";
import { ExpenseContext, ExpenseContextType } from "../ExpenseProvider";
import { createClient } from "@/lib/supabase/client";
import { DataTable } from "@/components/common/DataTable";
import {
  defaultReceiptEntryColumnVisibility,
  expenseEntryColumn,
} from "./ExpenseEntryColumn";
import ExpenseUpdateReceiptButton from "./ExpenseUpdateReceiptButton";
import ExpenseDeleteReceiptButton from "./ExpenseDeleteReceiptButton";
import ExpenseIssuePvButton from "./ExpenseIssuePvButton";
import ExpenseWaivePvButton from "./ExpenseWaivePvButton";
import ExpenseCancelPvButton from "./ExpenseCancelPvButton";
import CommonImageManagerDialog from "@/components/common/CommonImageManagerDialog";
import { Button } from "@/components/ui/button";

type ExpenseEntryTableProps = {
  columnVisibility: typeof defaultReceiptEntryColumnVisibility | undefined;
  paginationPageSize: number | undefined;
  canIssuePv?: boolean;
};

export default function ExpenseEntryTable({
  columnVisibility,
  paginationPageSize,
  canIssuePv = false,
}: ExpenseEntryTableProps) {
  const {
    totalEntry,
    setTotalEntry,
    receiptEntries,
    setReceiptEntries,
    selectedReceipt,
    setSelectedEntry,
  } = useContext(ExpenseContext) as ExpenseContextType;

  const supabase = createClient();

  const getExpenseEntry = useCallback(
    async function () {
      const query = supabase
        .from("expense_entry")
        .select("*, expense_item(*, expense_category(*))", { count: "exact" })
        .eq("receipt_uuid", selectedReceipt?.receipt_uuid)
        .order("entry_uuid", { ascending: true })
        .limit(500);

      const { data, error, count } = await query;

      if (error) {
        console.log(error);
        return;
      }

      if (data) {
        setReceiptEntries(data);
      }
      if (count !== null && count !== undefined) setTotalEntry(count);
    },
    [selectedReceipt, setReceiptEntries, setTotalEntry, supabase]
  );

  useEffect(() => {
    if (selectedReceipt) {
      getExpenseEntry();
    }
  }, [getExpenseEntry, selectedReceipt, setReceiptEntries]);

  return (
    <div className="h-full">
      {selectedReceipt && (
        <DataTable
          tableName="receiptEntries"
          columns={expenseEntryColumn}
          data={receiptEntries}
          total={totalEntry}
          setSelectedRow={setSelectedEntry}
          initialState={{
            columnVisibility: columnVisibility,
            pagination: { pageIndex: 0, pageSize: paginationPageSize },
          }}
          totalAmountKey={[]}
        >
          <h2 className="flex-1">
            <div className="flex gap-4 items-center">
              <div>
                <div
                  className={`flex gap-3 items-center ${
                    selectedReceipt.receipt_number ? "text-sm" : "text-xl"
                  }`}
                >
                  <div className="font-bold">
                    {selectedReceipt.party?.party_code}
                  </div>
                  <div>{selectedReceipt.party?.party_name}</div>
                </div>
                <div className="text-xl italic">
                  {selectedReceipt.receipt_number}
                </div>
                {selectedReceipt.pv_number ? (
                  <div className="text-sm text-muted-foreground">
                    {selectedReceipt.pv_cancelled_at ? (
                      <>
                        <div className="font-medium text-red-600">
                          ใบสำคัญจ่าย {selectedReceipt.pv_number} (ยกเลิก)
                        </div>
                        <div className="text-xs text-red-600">
                          ยกเลิกเมื่อ{" "}
                          {new Date(
                            selectedReceipt.pv_cancelled_at
                          ).toLocaleString("th-TH", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                        {selectedReceipt.pv_cancel_reason ? (
                          <div className="text-xs">
                            เหตุผล: {selectedReceipt.pv_cancel_reason}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      `ใบสำคัญจ่าย ${selectedReceipt.pv_number}`
                    )}
                  </div>
                ) : selectedReceipt.pv_waived_at ? (
                  <div className="text-sm text-muted-foreground">
                    ไม่ออกใบสำคัญจ่าย
                  </div>
                ) : null}
              </div>
              <CommonImageManagerDialog
                receiptUuid={selectedReceipt.receipt_uuid}
                folder="public/expense_receipts"
                bucket="pictures"
                makePublicUrl
                trigger={
                  <Button variant="outline" size="sm">
                    อัปโหลด/ดูรูป
                  </Button>
                }
              />
              <ExpenseUpdateReceiptButton
                size="sm"
                receipt_uuid={selectedReceipt.receipt_uuid}
              />
              <ExpenseIssuePvButton canIssuePv={canIssuePv} />
              <ExpenseWaivePvButton canIssuePv={canIssuePv} />
              <ExpenseCancelPvButton canIssuePv={canIssuePv} />
              <ExpenseDeleteReceiptButton />
            </div>
          </h2>
        </DataTable>
      )}
    </div>
  );
}
