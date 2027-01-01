"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CalendarRange,
  Loader2,
  ReceiptText,
  RefreshCcw,
  Store,
  Wallet,
} from "lucide-react";

import {
  BRANCH_LABELS,
  formatBaht,
  formatBahtCompact,
  formatCount,
  pctChange,
  SALES_TYPE_LABELS,
  splitAmount,
} from "@/lib/bi/sales-format";
import { buildSalesHighlights } from "@/lib/bi/highlights";
import {
  formatThaiDateRange,
  inclusiveDayCount,
  preferDailyBreakdown,
} from "@/lib/bi/sales-periods";
import type { BiBranchFilter, BiSalesOverview } from "@/lib/bi/sales-types";
import { cn } from "@/lib/utils";
import BiHighlightsCard from "@/components/bi/BiHighlightsCard";
import BiLoadingBody from "@/components/bi/BiLoadingBody";
import BiPeriodFilter, {
  useBiPeriodFilter,
} from "@/components/bi/BiPeriodFilter";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

import SalesBilltypeTable from "./SalesBilltypeTable";
import SalesKpiCard from "./SalesKpiCard";
import SalesOnlineMargin from "./SalesOnlineMargin";
import SalesPeriodTable from "./SalesPeriodTable";
import SalesSplitChart from "./SalesSplitChart";
import SalesTrendChart from "./SalesTrendChart";

export default function SalesOverviewPage() {
  const period = useBiPeriodFilter();
  const { range } = period;
  const [branch, setBranch] = useState<BiBranchFilter>("ALL");
  const [overview, setOverview] = useState<BiSalesOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: range.from,
        to: range.to,
      });
      if (branch !== "ALL") params.set("branch", branch);

      const res = await fetch(`/api/bi/sales/overview?${params.toString()}`);
      const json = (await res.json()) as {
        overview?: BiSalesOverview;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "โหลดข้อมูลไม่สำเร็จ");
      }
      if (!json.overview) {
        throw new Error("ไม่มีข้อมูล");
      }
      setOverview(json.overview);
    } catch (err) {
      setOverview(null);
      setError(err instanceof Error ? err.message : "โหลดข้อมูลไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, branch]);

  useEffect(() => {
    void load();
  }, [load]);

  const useDaily = preferDailyBreakdown(range.from, range.to);
  const dayCount = inclusiveDayCount(range.from, range.to);
  const showAvgBillsPerDay = dayCount > 1;
  const trendRows = overview
    ? useDaily
      ? overview.trend_daily
      : overview.trend_monthly
    : [];
  const periodRows = trendRows;

  const revenueDelta = overview
    ? pctChange(
        overview.summary.revenue_net,
        overview.previous_summary.revenue_net
      )
    : null;
  const billDelta = overview
    ? pctChange(
        overview.summary.bill_count,
        overview.previous_summary.bill_count
      )
    : null;
  const avgBillsPerDay = overview
    ? overview.summary.bill_count / dayCount
    : 0;
  const prevDayCount = overview
    ? inclusiveDayCount(overview.previous_from, overview.previous_to)
    : 1;
  const avgBillsPerDayDelta = overview
    ? pctChange(
        overview.summary.bill_count / dayCount,
        overview.previous_summary.bill_count / Math.max(prevDayCount, 1)
      )
    : null;
  const highlightLines = useMemo(
    () => (overview ? buildSalesHighlights(overview) : []),
    [overview]
  );

  return (
    <div className="space-y-4 pb-8 md:space-y-5">
      <header className="rounded-xl border border-slate-200/80 bg-white/90 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              ภาพรวมยอดขาย
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              ยอดสุทธิก่อน VAT · ตัดโอนสาขา (TF/TFV) และ TAR ตามกฎใน docs/bi
            </p>
            <p className="mt-2 text-xs text-slate-600 sm:text-sm">
              ช่วง{" "}
              <span className="font-medium">
                {formatThaiDateRange(range.from, range.to)}
              </span>
              {overview ? (
                <>
                  {" "}
                  · เทียบ{" "}
                  {formatThaiDateRange(
                    overview.previous_from,
                    overview.previous_to
                  )}
                </>
              ) : null}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
            className="self-start"
          >
            {loading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCcw className="mr-2 h-4 w-4" />
            )}
            รีเฟรช
          </Button>
        </div>

        <BiPeriodFilter
          idPrefix="bi"
          filter={period}
          extraFilters={
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="bi-branch">สาขา</Label>
              <Select
                value={branch}
                onValueChange={(v) => setBranch(v as BiBranchFilter)}
              >
                <SelectTrigger id="bi-branch" className="w-full min-w-0">
                  <SelectValue placeholder="สาขา" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">ทุกสาขา</SelectItem>
                  <SelectItem value="HQ">HQ</SelectItem>
                  <SelectItem value="SYP">SYP</SelectItem>
                  <SelectItem value="ONLINE">ออนไลน์</SelectItem>
                </SelectContent>
              </Select>
            </div>
          }
        />
      </header>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      ) : null}

      {loading && !overview ? (
        <div
          className={cn(
            "grid grid-cols-1 gap-3 sm:grid-cols-2",
            showAvgBillsPerDay ? "xl:grid-cols-4" : "xl:grid-cols-3"
          )}
        >
          {Array.from({ length: showAvgBillsPerDay ? 4 : 3 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : null}

      {overview ? (
        <BiLoadingBody loading={loading}>
          <section
            className={cn(
              "grid grid-cols-1 gap-3 sm:grid-cols-2",
              showAvgBillsPerDay ? "xl:grid-cols-4" : "xl:grid-cols-3"
            )}
          >
            <SalesKpiCard
              title="ยอดขายสุทธิ"
              value={formatBahtCompact(overview.summary.revenue_net)}
              deltaPct={revenueDelta}
              hint="ก่อน VAT"
              icon={<Wallet className="h-4 w-4" />}
            />
            <SalesKpiCard
              title="จำนวนบิล"
              value={formatCount(overview.summary.bill_count)}
              deltaPct={billDelta}
              icon={<ReceiptText className="h-4 w-4" />}
            />
            <SalesKpiCard
              title="เฉลี่ยต่อบิล"
              value={formatBahtCompact(overview.summary.avg_bill)}
              hint="ยอดสุทธิ / บิล"
              icon={<Store className="h-4 w-4" />}
            />
            {showAvgBillsPerDay ? (
              <SalesKpiCard
                title="เฉลี่ยบิลต่อวัน"
                value={avgBillsPerDay.toLocaleString("th-TH", {
                  maximumFractionDigits: 1,
                })}
                deltaPct={avgBillsPerDayDelta}
                hint={`${formatCount(dayCount)} วัน`}
                icon={<CalendarRange className="h-4 w-4" />}
              />
            ) : null}
          </section>

          {branch === "ONLINE" || overview.online_margin.bill_count > 0 ? (
            <SalesOnlineMargin
              current={overview.online_margin}
              previous={overview.previous_online_margin}
              mode={useDaily ? "daily" : "monthly"}
            />
          ) : null}

          <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <SalesSplitChart
              title="HQ / SYP / ออนไลน์"
              rows={overview.by_branch}
              labels={BRANCH_LABELS}
            />
            <SalesSplitChart
              title="VAT vs Non-VAT"
              rows={overview.by_sales_type}
              labels={SALES_TYPE_LABELS}
            />
          </section>

          <section className="grid grid-cols-1 gap-3 xl:grid-cols-5">
            <div className="xl:col-span-3">
              <SalesTrendChart
                title={useDaily ? "แนวโน้มรายวัน" : "แนวโน้มรายเดือน"}
                rows={trendRows}
                mode={useDaily ? "daily" : "monthly"}
              />
            </div>
            <div className="xl:col-span-2">
              <SalesBilltypeTable rows={overview.by_billtype} />
            </div>
          </section>

          <section>
            <SalesPeriodTable
              rows={periodRows}
              mode={useDaily ? "daily" : "monthly"}
            />
          </section>

          <section className="rounded-xl border border-slate-200/80 bg-white/90 p-4 text-sm shadow-sm">
            <div className="mb-2 flex items-center gap-2 font-medium text-slate-800">
              <CalendarDays className="h-4 w-4" aria-hidden />
              สรุปสัดส่วนหลัก
            </div>
            <ul className="grid grid-cols-1 gap-2 text-muted-foreground sm:grid-cols-2">
              <li>
                VAT{" "}
                <span className="font-medium text-slate-800">
                  {formatBaht(splitAmount(overview.by_sales_type, "VAT"))}
                </span>
                {" · "}
                Non-VAT{" "}
                <span className="font-medium text-slate-800">
                  {formatBaht(splitAmount(overview.by_sales_type, "NON_VAT"))}
                </span>
              </li>
              <li>
                HQ{" "}
                <span className="font-medium text-slate-800">
                  {formatBaht(splitAmount(overview.by_branch, "HQ"))}
                </span>
                {" · "}
                SYP{" "}
                <span className="font-medium text-slate-800">
                  {formatBaht(splitAmount(overview.by_branch, "SYP"))}
                </span>
                {" · "}
                ออนไลน์{" "}
                <span className="font-medium text-slate-800">
                  {formatBaht(splitAmount(overview.by_branch, "ONLINE"))}
                </span>
              </li>
            </ul>
          </section>

          <section>
            <BiHighlightsCard lines={highlightLines} />
          </section>
        </BiLoadingBody>
      ) : null}
    </div>
  );
}
