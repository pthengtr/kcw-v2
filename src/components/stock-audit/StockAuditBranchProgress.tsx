"use client";

import { formatCount } from "@/lib/bi/sales-format";
import {
  STOCK_AUDIT_BUCKETS,
  type StockAuditBranch,
  type StockAuditOverview,
  type StockAuditSummary,
} from "@/lib/stock-audit/types";
import { cn } from "@/lib/utils";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";

const BUCKET_COLORS: Record<string, string> = {
  never: "#94a3b8",
  over_365: "#e11d48",
  d365: "#f97316",
  d180: "#f59e0b",
  d90: "#84cc16",
  d30: "#10b981",
};

function bucketCount(summary: StockAuditSummary, key: string): number {
  switch (key) {
    case "never":
      return summary.never_count;
    case "d30":
      return summary.d30_count;
    case "d90":
      return summary.d90_count;
    case "d180":
      return summary.d180_count;
    case "d365":
      return summary.d365_count;
    case "over_365":
      return summary.over_365_count;
    default:
      return 0;
  }
}

function BranchCard({
  branch,
  summary,
  selected,
  onSelect,
}: {
  branch: StockAuditBranch;
  summary: StockAuditSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  const audited = Math.max(0, summary.total - summary.never_count);
  const progressPct =
    summary.total > 0
      ? Math.round((1000 * audited) / summary.total) / 10
      : 0;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "rounded-2xl border bg-white p-4 text-left shadow-sm transition",
        selected
          ? "border-blue-300 ring-2 ring-blue-500/30"
          : "border-slate-200/80 hover:border-slate-300"
      )}
    >
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{branch}</h3>
        <span className="text-sm font-semibold tabular-nums text-blue-700">
          {progressPct}%
        </span>
      </div>

      <Progress value={Math.min(100, progressPct)} className="h-2.5" />

      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div>
          <dt className="text-[11px] text-muted-foreground">มีสต็อก</dt>
          <dd className="text-sm font-semibold tabular-nums text-slate-800">
            {formatCount(summary.total)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">เคยตรวจ</dt>
          <dd className="text-sm font-semibold tabular-nums text-emerald-700">
            {formatCount(audited)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">ยังไม่เคย</dt>
          <dd className="text-sm font-semibold tabular-nums text-slate-600">
            {formatCount(summary.never_count)}
          </dd>
        </div>
      </dl>

      <div className="mt-3 space-y-1.5">
        <p className="text-[11px] font-medium text-slate-600">ความสดตามช่วงตรวจล่าสุด</p>
        <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
          {STOCK_AUDIT_BUCKETS.map((b) => {
            const n = bucketCount(summary, b.key);
            if (n <= 0 || summary.total <= 0) return null;
            return (
              <span
                key={b.key}
                className="h-full"
                style={{
                  width: `${(100 * n) / summary.total}%`,
                  background: BUCKET_COLORS[b.key],
                }}
                title={`${b.label}: ${formatCount(n)}`}
              />
            );
          })}
        </div>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted-foreground sm:grid-cols-3">
          {STOCK_AUDIT_BUCKETS.map((b) => {
            const n = bucketCount(summary, b.key);
            if (n <= 0) return null;
            return (
              <li key={b.key} className="flex items-center gap-1.5 truncate">
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: BUCKET_COLORS[b.key] }}
                  aria-hidden
                />
                <span className="truncate">
                  {b.label} {formatCount(n)}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </button>
  );
}

type Props = {
  hq: StockAuditOverview | null;
  syp: StockAuditOverview | null;
  loading: boolean;
  selectedBranch: StockAuditBranch;
  onSelectBranch: (branch: StockAuditBranch) => void;
};

export default function StockAuditBranchProgress({
  hq,
  syp,
  loading,
  selectedBranch,
  onSelectBranch,
}: Props) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">
          ภาพรวมความคืบหน้าการตรวจนับ
        </h2>
        <p className="text-xs text-muted-foreground">
          เปรียบเทียบ HQ / SYP จากรหัสที่มีสต็อก · กดการ์ดเพื่อดูรายละเอียดสาขานั้น
        </p>
      </div>

      {loading && !hq && !syp ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <Skeleton className="h-52 rounded-2xl" />
          <Skeleton className="h-52 rounded-2xl" />
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {hq ? (
            <BranchCard
              branch="HQ"
              summary={hq.summary}
              selected={selectedBranch === "HQ"}
              onSelect={() => onSelectBranch("HQ")}
            />
          ) : (
            <Skeleton className="h-52 rounded-2xl" />
          )}
          {syp ? (
            <BranchCard
              branch="SYP"
              summary={syp.summary}
              selected={selectedBranch === "SYP"}
              onSelect={() => onSelectBranch("SYP")}
            />
          ) : (
            <Skeleton className="h-52 rounded-2xl" />
          )}
        </div>
      )}
    </section>
  );
}
