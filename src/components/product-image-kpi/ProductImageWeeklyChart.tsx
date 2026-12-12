"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatCount } from "@/lib/bi/sales-format";
import type { ProductImageWeeklyProgress } from "@/lib/product-image-kpi/types";

type Props = {
  series: ProductImageWeeklyProgress[];
  stockedProducts: number;
};

function shortWeek(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${Number(parts[2])}/${Number(parts[1])}`;
}

export default function ProductImageWeeklyChart({
  series,
  stockedProducts,
}: Props) {
  const data = series.map((d) => ({
    ...d,
    label: shortWeek(d.week_start),
  }));
  const hasAny = data.some((d) => d.cumulative_covered > 0 || d.newly_covered > 0);

  return (
    <div className="min-w-0 w-full rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
      <div className="mb-3">
        <h2 className="text-sm font-semibold text-slate-900">
          ความคืบหน้ารายสัปดาห์
        </h2>
        <p className="text-xs text-muted-foreground">
          สินค้ามีสต็อกที่มีรูปสะสม · เป้าหมาย{" "}
          {formatCount(stockedProducts)} รหัส (HQ∪SYP)
        </p>
      </div>
      {!hasAny ? (
        <div className="flex h-48 flex-col items-center justify-center gap-1 text-center">
          <p className="text-sm font-medium text-slate-800">ยังไม่มีข้อมูล</p>
          <p className="max-w-xs text-xs text-muted-foreground">
            เมื่อมีรูปใน Storage กราฟนี้จะโชว์ความครอบคลุมรายสัปดาห์
          </p>
        </div>
      ) : (
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data}
              margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
            >
              <defs>
                <linearGradient id="productImageCoverage" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#e11d48" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#e11d48" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "#64748b" }}
                interval="preserveStartEnd"
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "#64748b" }}
                width={40}
              />
              <Tooltip
                formatter={(value, name) => {
                  const n = typeof value === "number" ? value : Number(value);
                  if (name === "progress_pct") {
                    return [`${Number.isFinite(n) ? n : 0}%`, "% ความคืบหน้า"];
                  }
                  return [
                    formatCount(Number.isFinite(n) ? n : 0),
                    name === "newly_covered" ? "รหัสใหม่ในสัปดาห์" : "สะสมมีรูป",
                  ];
                }}
                labelFormatter={(_, payload) => {
                  const row = payload?.[0]?.payload as
                    | { week_start?: string; week_end?: string }
                    | undefined;
                  if (!row?.week_start) return "";
                  return `${row.week_start} – ${row.week_end ?? ""}`;
                }}
              />
              <Area
                type="monotone"
                dataKey="cumulative_covered"
                stroke="#e11d48"
                strokeWidth={2}
                fill="url(#productImageCoverage)"
                name="cumulative_covered"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
