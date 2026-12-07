"use client";

import { useCallback, useContext, useEffect, useState } from "react";
import { ExpenseContext, ExpenseContextType } from "../ExpenseProvider";
import { useParams } from "next/navigation";
import { DataTable } from "@/components/common/DataTable";

import { ExtendedExpenseReceiptType, UUID } from "@/lib/types/models";
import {
  defaultExpenseVoucherColumnVisibility,
  expenseVoucherColumn,
} from "./ExpenseVoucherColumn";
import { createClient } from "@/lib/supabase/client";
import {
  EXPENSE_PV_STATUS_FILTER_OPTIONS,
  EXPENSE_PV_STATUS_LABEL,
  ExpensePvStatusFilter,
  canPrintExpensePv,
  getExpensePvStatus,
  isShownOnExpenseVoucherList,
  matchesExpensePvStatusFilter,
} from "@/lib/expense/pv-issue";
import { BILL_CYCLE_DATE, getMonthBasedOn10th } from "@/lib/utils";
import ExpenseVoucherSearchForm from "./ExpenseVoucherSearchForm";
import ExpenseVoucherPrintDialog from "./ExpenseVoucherPrintDialog";
import ExpenseUpdateReceiptButton from "../manage/ExpenseUpdateReceiptButton";
import ExpenseIssuePvButton from "../manage/ExpenseIssuePvButton";
import ExpenseWaivePvButton from "../manage/ExpenseWaivePvButton";
import ExpenseCancelPvButton from "../manage/ExpenseCancelPvButton";
import CommonImageManagerDialog from "@/components/common/CommonImageManagerDialog";
import { Button } from "@/components/ui/button";
import { ImageIcon } from "lucide-react";

type ExpenseReceiptTableProps = {
  children?: React.ReactNode;
  columnVisibility: typeof defaultExpenseVoucherColumnVisibility | undefined;
  paginationPageSize: number | undefined;
};

export default function ExpenseVoucherTable({
  columnVisibility,
  paginationPageSize,
}: ExpenseReceiptTableProps) {
  const {
    expenseVouchers,
    setExpenseVouchers,
    totalVouchers,
    setTotalVouchers,
    setSelectedVoucher,
    selectedVoucher,
  } = useContext(ExpenseContext) as ExpenseContextType;

  const { branch }: { branch: UUID } = useParams();

  const supabase = createClient();
  const [pvStatusFilter, setPvStatusFilter] =
    useState<ExpensePvStatusFilter>("all");

  const getVouchers = useCallback(
    async function (branch: UUID) {
      const date = getMonthBasedOn10th();
      // 10th of the same month
      const fromDate = new Date(
        date.getFullYear(),
        date.getMonth(),
        BILL_CYCLE_DATE
      ).toLocaleString("en-US");

      // 10th of the next month
      const toDate = new Date(
        date.getFullYear(),
        date.getMonth() + 1,
        BILL_CYCLE_DATE
      ).toLocaleString("en-US");

      let query = supabase
        .from("expense_receipt")
        .select("*, party(*), branch(*), payment_method(*)", {
          count: "exact",
        })
        .neq("doc_type", "CREDIT_NOTE")
        .order("receipt_date", { ascending: true })
        .order("receipt_number", { ascending: true }) // secondary sort
        .gte("created_at", fromDate)
        .lte("created_at", toDate)
        .limit(500);

      if (branch !== "all") {
        query = query.eq("branch_uuid", branch);
      }

      const { data, error, count } = await query;

      if (error) {
        console.log(error);
        return;
      }

      if (data) {
        setExpenseVouchers(data);
      }
      if (count !== null && count !== undefined) setTotalVouchers(count);
    },
    [setExpenseVouchers, setTotalVouchers, supabase]
  );

  useEffect(() => {
    getVouchers(branch);
  }, [branch, getVouchers]);

  const newVouchers = expenseVouchers
    .filter((voucher) => isShownOnExpenseVoucherList(voucher))
    .filter((voucher) => matchesExpensePvStatusFilter(voucher, pvStatusFilter))
    .map((obj) => {
      const taxOnly =
        (obj.total_amount - obj.discount - obj.tax_exempt) * (obj.vat / 100);
      const withholdingOnly =
        (obj.total_amount - obj.discount - obj.tax_exempt) *
        (obj.withholding / 100);
      const totalNet =
        obj.total_amount - obj.discount + taxOnly - withholdingOnly;

      const voucher_date = obj.payment_date
        ? new Date(obj.payment_date)
        : new Date(obj.receipt_date);

      return {
        ...obj,
        receipt_number: obj.receipt_number.slice(-13),
        totalNet,
        voucherId: obj.pv_number ?? "",
        pvStatusLabel: EXPENSE_PV_STATUS_LABEL[getExpensePvStatus(obj)],
        voucher_date: voucher_date,
      };
    });

  newVouchers.sort((a, b) => {
    const aId = a.voucherId || "\uffff";
    const bId = b.voucherId || "\uffff";
    const byId = aId.localeCompare(bId);
    if (byId !== 0) return byId;
    return String(a.receipt_number).localeCompare(String(b.receipt_number));
  });

  const canPrint = selectedVoucher
    ? canPrintExpensePv(selectedVoucher)
    : false;

  return (
    <div className="h-full">
      {!!expenseVouchers && (
        <DataTable
          tableName="expenseVoucher"
          columns={expenseVoucherColumn}
          data={newVouchers}
          total={totalVouchers}
          setSelectedRow={setSelectedVoucher}
          initialState={{
            columnVisibility: columnVisibility,
            pagination: { pageIndex: 0, pageSize: paginationPageSize },
          }}
          totalAmountKey={[]}
          exportButton
        >
          <div className="flex items-center justify-start w-full">
            <h2 className="p-2 text-xl font-bold tracking-wider">
              ใบสำคัญจ่าย
            </h2>

            <div className="">
              <ExpenseVoucherSearchForm
                defaultValues={{
                  voucher_month: getMonthBasedOn10th().toString(),
                }}
              />
            </div>

            <div className="flex items-center gap-2 pl-4">
              <label htmlFor="pv-status-filter" className="text-sm">
                สถานะ
              </label>
              <select
                id="pv-status-filter"
                className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                value={pvStatusFilter}
                onChange={(e) =>
                  setPvStatusFilter(e.target.value as ExpensePvStatusFilter)
                }
              >
                {EXPENSE_PV_STATUS_FILTER_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 flex items-center justify-end gap-4">
              {selectedVoucher && (
                <>
                  {selectedVoucher.pv_cancelled_at ? (
                    <div className="mr-2 max-w-xs text-right text-xs text-red-600">
                      <div className="font-medium">
                        ยกเลิก{" "}
                        {new Date(
                          selectedVoucher.pv_cancelled_at
                        ).toLocaleString("th-TH", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                      {selectedVoucher.pv_cancel_reason ? (
                        <div className="text-muted-foreground">
                          เหตุผล: {selectedVoucher.pv_cancel_reason}
                        </div>
                      ) : null}
                      {selectedVoucher.pv_cancelled_by ? (
                        <div className="text-muted-foreground">
                          ผู้ยกเลิก: {selectedVoucher.pv_cancelled_by}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <ExpenseUpdateReceiptButton
                    receipt_uuid={selectedVoucher.receipt_uuid}
                    size="sm"
                  />
                  <CommonImageManagerDialog
                    receiptUuid={selectedVoucher.receipt_uuid}
                    folder="public/expense_receipts"
                    bucket="pictures"
                    makePublicUrl
                    trigger={
                      <Button variant="outline" size="sm">
                        <ImageIcon />
                        อัปโหลด/ดูรูป
                      </Button>
                    }
                  />
                  <ExpenseIssuePvButton
                    canIssuePv
                    size="sm"
                    receipt={selectedVoucher}
                  />
                  <ExpenseWaivePvButton
                    canIssuePv
                    size="sm"
                    receipt={selectedVoucher}
                  />
                  <ExpenseCancelPvButton
                    canIssuePv
                    size="sm"
                    receipt={selectedVoucher}
                  />
                  <ExpenseVoucherPrintDialog
                    extendedVouchers={
                      newVouchers as ExtendedExpenseReceiptType[]
                    }
                    disabled={!canPrint}
                  />
                </>
              )}
            </div>
          </div>
        </DataTable>
      )}
    </div>
  );
}
