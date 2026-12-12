"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

import { formatCount } from "@/lib/bi/sales-format";
import {
  stockWorkAccuracyPct,
  type StockWorkOperator,
} from "@/lib/stock-audit/work-types";
import { cn } from "@/lib/utils";

type SortKey =
  | "display_name"
  | "completed_counts"
  | "count_correct"
  | "count_variance"
  | "unique_bcodes"
  | "accuracy_pct"
  | "count_edit"
  | "audit_approve"
  | "audit_reject"
  | "total_actions";

type Props = {
  rows: StockWorkOperator[];
  rangeLabel?: string;
};

function SortIcon({
  active,
  dir,
}: {
  active: boolean;
  dir: "asc" | "desc";
}) {
  if (!active) return <ArrowUpDown className="ml-1 inline h-3 w-3 opacity-40" />;
  return dir === "asc" ? (
    <ArrowUp className="ml-1 inline h-3 w-3" />
  ) : (
    <ArrowDown className="ml-1 inline h-3 w-3" />
  );
}

function sortOperators(
  rows: StockWorkOperator[],
  key: SortKey,
  dir: "asc" | "desc"
): StockWorkOperator[] {
  const mul = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === "display_name") {
      return mul * a.display_name.localeCompare(b.display_name, "th");
    }
    if (key === "accuracy_pct") {
      const av = stockWorkAccuracyPct(a) ?? -1;
      const bv = stockWorkAccuracyPct(b) ?? -1;
      return mul * (av - bv);
    }
    return mul * ((a[key] as number) - (b[key] as number));
  });
}

export default function StockAuditOperatorTable({
  rows,
  rangeLabel = "ช่วงที่เลือก",
}: Props) {
  const [sortKey, setSortKey] = useState<SortKey>("completed_counts");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const sorted = useMemo(
    () => sortOperators(rows, sortKey, sortDir),
    [rows, sortKey, sortDir]
  );

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "display_name" ? "asc" : "desc");
    }
  }

  const columns: { key: SortKey; label: string; align: "left" | "right" }[] = [
    { key: "display_name", label: "ชื่อ", align: "left" },
    { key: "completed_counts", label: "นับเสร็จ", align: "right" },
    { key: "count_correct", label: "นับตรง", align: "right" },
    { key: "count_variance", label: "นับคลาด", align: "right" },
    { key: "unique_bcodes", label: "รหัส", align: "right" },
    { key: "accuracy_pct", label: "%ตรง", align: "right" },
    { key: "count_edit", label: "แก้", align: "right" },
    { key: "audit_approve", label: "อนุมัติ", align: "right" },
    { key: "audit_reject", label: "ปฏิเสธ", align: "right" },
    { key: "total_actions", label: "รวม", align: "right" },
  ];

  return (
    <div className="min-w-0 w-full rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
      <div className="mb-3">
        <h2 className="text-sm font-semibold text-slate-900">ผู้ปฏิบัติงาน</h2>
        <p className="text-xs text-muted-foreground">
          {rangeLabel} · กดหัวคอลัมน์เพื่อเรียง · รหัส = ไม่ซ้ำในช่วง · แก้/อนุมัติ/ปฏิเสธ
          เป็นการกระทำรอง
        </p>
      </div>
      {sorted.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          ยังไม่มีงานตรวจในช่วงนี้
        </p>
      ) : (
        <div className="-mx-1 max-w-full min-w-0 overflow-x-auto overscroll-x-contain px-1 touch-pan-x">
          <table className="w-max min-w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs text-muted-foreground">
                {columns.map(({ key, label, align }) => (
                  <th
                    key={key}
                    className={cn(
                      "whitespace-nowrap pb-2 font-medium",
                      align === "right" ? "pr-2 text-right" : "pr-3",
                      key === "total_actions" && "pr-0"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(key)}
                      className={cn(
                        "inline-flex items-center hover:text-slate-900",
                        align === "right" && "flex-row-reverse"
                      )}
                    >
                      {label}
                      <SortIcon active={sortKey === key} dir={sortDir} />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => {
                const accuracy = stockWorkAccuracyPct(row);
                return (
                  <tr
                    key={row.line_user_id}
                    className="border-b border-slate-50 last:border-0"
                  >
                    <td className="whitespace-nowrap py-2.5 pr-3 font-medium text-slate-800">
                      {row.display_name}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-2 text-right font-semibold tabular-nums text-slate-800">
                      {formatCount(row.completed_counts)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-700">
                      {formatCount(row.count_correct)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-700">
                      {formatCount(row.count_variance)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-700">
                      {formatCount(row.unique_bcodes)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-700">
                      {accuracy == null ? "—" : `${accuracy}%`}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-500">
                      {formatCount(row.count_edit)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-500">
                      {formatCount(row.audit_approve)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-500">
                      {formatCount(row.audit_reject)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 text-right tabular-nums text-slate-700">
                      {formatCount(row.total_actions)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
