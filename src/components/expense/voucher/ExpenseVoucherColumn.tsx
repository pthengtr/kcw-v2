"use client";

import { DataTableColumnHeader } from "@/components/common/DataTableColumnHeader";
import { ExtendedExpenseReceiptType } from "@/lib/types/models";
import {
  CellContext,
  ColumnDef,
  HeaderContext,
  Row,
} from "@tanstack/react-table";
import { Check } from "lucide-react";

// This type is used to define the shape of our data.
// You can use a Zod schema here if you want.

export const defaultExpenseVoucherColumnVisibility = {
  เลขที่ใบสำคัญจ่าย: true,
  สถานะใบสำคัญจ่าย: true,
  เลขที่เอกสาร: true,
  วันที่: true,
  รายละเอียด: true,
  จำนวนเงินสุทธิ: true,
  ประเภท: false,
};

export const expenseVoucherFieldLabel = {
  receipt_number: "เลขที่เอกสาร",
  receipt_date: "วันที่เอกสาร",
  voucher_description: "รายละเอียด",
  voucherId: "เลขที่ใบสำคัญจ่าย",
  pvStatusLabel: "สถานะใบสำคัญจ่าย",
  totalNet: "จำนวนเงินสุทธิ",
  doc_type: "ประเภท",
  voucher_date: "วันที่ชำระ",
  "payment_method.payment_description": "วิธีการชำระ",
};

export const expenseVoucherColumn: ColumnDef<ExtendedExpenseReceiptType>[] = [
  simpleText("voucherId"),
  pvStatusColumn(),
  simpleText("receipt_number"),
  dateThai("receipt_date"),
  dateThai("voucher_date"),
  simpleTextFullWidth("voucher_description"),
  numberFloat("totalNet"),
  simpleText("doc_type"),
  {
    id: "มีรูป",
    accessorKey: "has_images",
    header: ({
      column,
    }: HeaderContext<ExtendedExpenseReceiptType, unknown>) => (
      <DataTableColumnHeader column={column} title="มีรูป" />
    ),
    cell: ({ getValue }) => (
      <div className="text-right">
        {getValue() ? (
          <div className="flex justify-center">
            <Check className="h-4 w-4" />
          </div>
        ) : (
          ""
        )}
      </div>
    ),
  },
  simpleText("payment_method.payment_description"),
];

function pvStatusColumn(): ColumnDef<ExtendedExpenseReceiptType> {
  const title = expenseVoucherFieldLabel.pvStatusLabel;
  return {
    id: title,
    accessorKey: "pvStatusLabel",
    header: ({
      column,
    }: HeaderContext<ExtendedExpenseReceiptType, unknown>) => (
      <DataTableColumnHeader column={column} title={title} />
    ),
    cell: ({ getValue }) => {
      const label = (getValue() as string) ?? "";
      const cancelled = label === "ยกเลิก";
      return (
        <div className={cancelled ? "font-medium text-red-600" : undefined}>
          {label}
        </div>
      );
    },
  };
}

function simpleText(key: keyof typeof expenseVoucherFieldLabel) {
  return {
    id: expenseVoucherFieldLabel[key],
    accessorKey: key,
    header: ({
      column,
    }: HeaderContext<ExtendedExpenseReceiptType, unknown>) => (
      <DataTableColumnHeader
        column={column}
        title={expenseVoucherFieldLabel[key]}
      />
    ),
  };
}

function dateThai(
  key: keyof typeof expenseVoucherFieldLabel,
  withTime: boolean = false
) {
  return {
    id: expenseVoucherFieldLabel[key],
    accessorKey: key,
    header: ({
      column,
    }: HeaderContext<ExtendedExpenseReceiptType, unknown>) => (
      <DataTableColumnHeader
        column={column}
        title={expenseVoucherFieldLabel[key]}
      />
    ),
    cell: (row: Row<ExtendedExpenseReceiptType>) => {
      return (
        <div className="text-right">
          {!!row.getValue(expenseVoucherFieldLabel[key]) &&
            new Date(
              row.getValue(expenseVoucherFieldLabel[key]) as string
            ).toLocaleString("th-TH", {
              day: "2-digit",
              month: "2-digit",
              year: "2-digit",
              ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
            })}
        </div>
      );
    },
    filterFn: (
      row: Row<ExtendedExpenseReceiptType>,
      columnId: string,
      filterValue: string
    ) => dateFilterFn(row, columnId, filterValue),
  };
}

function dateFilterFn(
  row: Row<ExtendedExpenseReceiptType>,
  columnId: string,
  filterValue: string
) {
  return new Date(row.getValue(columnId) as string)
    .toLocaleString("th-TH", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
    })
    .includes(filterValue);
}

function numberFloat(key: keyof typeof expenseVoucherFieldLabel) {
  return {
    id: expenseVoucherFieldLabel[key],
    accessorKey: key,
    header: ({
      column,
    }: HeaderContext<ExtendedExpenseReceiptType, unknown>) => (
      <DataTableColumnHeader
        column={column}
        title={expenseVoucherFieldLabel[key]}
      />
    ),
    cell: (row: Row<ExtendedExpenseReceiptType>) => {
      return (
        <div className="text-right">
          {(
            row.getValue(expenseVoucherFieldLabel[key]) as number
          ).toLocaleString("th-TH", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </div>
      );
    },
    filterFn: (
      row: Row<ExtendedExpenseReceiptType>,
      columnId: string,
      filterValue: string
    ) => {
      return (row.getValue(expenseVoucherFieldLabel[key]) as number)
        .toString()
        .includes(filterValue);
    },
  };
}

function simpleTextFullWidth(key: keyof typeof expenseVoucherFieldLabel) {
  return {
    id: expenseVoucherFieldLabel[key],
    accessorKey: key,
    header: ({
      column,
    }: HeaderContext<ExtendedExpenseReceiptType, unknown>) => (
      <DataTableColumnHeader
        column={column}
        title={expenseVoucherFieldLabel[key]}
      />
    ),
    cell: (row: CellContext<ExtendedExpenseReceiptType, unknown>) => {
      return <div className="min-w-0 w-full max-w-96 break-words sm:min-w-48">{row.getValue() as string}</div>;
    },
  };
}
