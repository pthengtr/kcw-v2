"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowDownLeft,
  Loader2,
  RefreshCcw,
  TrendingUp,
  Wallet,
} from "lucide-react";

import type { BiCashflowOverview } from "@/lib/bi/cashflow-types";
import {
  formatBahtCompact,
  formatCount,
  pctChange,
} from "@/lib/bi/sales-format";
import {
  formatThaiDateRange,
  isYearScalePeriod,
} from "@/lib/bi/sales-periods";
import BiLoadingBody from "@/components/bi/BiLoadingBody";
import BiPeriodFilter, {
  useBiPeriodFilter,
} from "@/components/bi/BiPeriodFilter";
import SalesKpiCard from "@/components/bi/sales/SalesKpiCard";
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

import CashFlowAccountTable from "./CashFlowAccountTable";
import CashFlowMonthCompareTable from "./CashFlowMonthCompareTable";
import CashFlowReportList from "./CashFlowReportList";
import CashFlowTrendChart from "./CashFlowTrendChart";

function inclusiveDaySpan(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00+07:00`);
  const b = Date.parse(`${to}T00:00:00+07:00`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.floor((b - a) / 86_400_000) + 1;
}

export default function CashFlowOverviewPage() {
  const period = useBiPeriodFilter();
  const { range } = period;
  const [account, setAccount] = useState<string>("ALL");
  const [overview, setOverview] = useState<BiCashflowOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: range.from,
        to: range.to,
        limit: "30",
      });
      if (account !== "ALL") params.set("account", account);

      const res = await fetch(`/api/bi/cashflow/overview?${params.toString()}`);
      const json = (await res.json()) as {
        overview?: BiCashflowOverview;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "โหลดข้อมูลไม่สำเร็จ");
      if (!json.overview) throw new Error("ไม่มีข้อมูล");
      setOverview(json.overview);
    } catch (err) {
      setOverview(null);
      setError(err instanceof Error ? err.message : "โหลดข้อมูลไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, account]);

  useEffect(() => {
    void load();
  }, [load]);


  const netDelta = overview
    ? pctChange(
        overview.summary.net_ex_internal,
        overview.previous_summary.net_ex_internal
      )
    : null;

  const accountOptions = overview?.accounts ?? [];
  const useDailyTrend =
    overview != null &&
    inclusiveDaySpan(overview.from, overview.to) <= 45 &&
    overview.trend_daily.length > 0;

  return (
    <div className="space-y-4 pb-8 md:space-y-5">
      <header className="rounded-xl border border-slate-200/80 bg-white/90 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              กระแสเงินสด
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              สรุปจาก statement ที่จับคู่แล้ว · รับขาย / ลูกหนี้ / Supplier /
              เงินเดือน / ค่าใช้จ่าย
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
          idPrefix="bi-cashflow"
          filter={period}
          extraFilters={
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="bi-cashflow-account">บัญชี</Label>
              <Select value={account} onValueChange={setAccount}>
                <SelectTrigger id="bi-cashflow-account" className="w-full min-w-0">
                  <SelectValue placeholder="บัญชี" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">ทุกบัญชี</SelectItem>
                  {accountOptions.map((a) => (
                    <SelectItem key={a.key} value={a.key}>
                      {a.label}
                    </SelectItem>
                  ))}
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : null}

      {overview ? (
        <BiLoadingBody loading={loading}>
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <SalesKpiCard
              title="เงินสดต้นงวด"
              value={formatBahtCompact(overview.report.opening_cash)}
              hint={`${formatCount(overview.summary.account_count)} บัญชี`}
              icon={<Wallet className="h-4 w-4" />}
            />
            <SalesKpiCard
              title="เงินสดคงเหลือ"
              value={formatBahtCompact(overview.report.ending_cash)}
              deltaPct={netDelta}
              hint={`รับขาย+ลูกหนี้ ${formatBahtCompact(overview.report.sales_in + overview.report.ar_in)}`}
              icon={<ArrowDownLeft className="h-4 w-4" />}
            />
            <SalesKpiCard
              title="คาดการณ์ 30 วัน"
              value={formatBahtCompact(overview.report.forecast_30d)}
              hint={`สุทธิเฉลี่ย/วัน ${formatBahtCompact(overview.report.forecast_daily_net)}`}
              icon={<TrendingUp className="h-4 w-4" />}
            />
          </section>

          <section>
            <CashFlowReportList
              lines={overview.report.lines}
              otherCount={overview.report.other_count}
              otherIn={overview.report.other_in}
              otherOut={overview.report.other_out}
            />
          </section>

          {isYearScalePeriod(period.preset, period.customMode) ? (
            <section>
              <CashFlowMonthCompareTable
                monthColumns={overview.month_columns}
                rows={overview.report_by_month}
              />
            </section>
          ) : null}

          <section>
            <CashFlowTrendChart
              title={useDailyTrend ? "แนวโน้มรายวัน" : "แนวโน้มรายเดือน"}
              rows={
                useDailyTrend
                  ? overview.trend_daily
                  : overview.trend_monthly
              }
              mode={useDailyTrend ? "daily" : "monthly"}
            />
          </section>

          <section>
            <CashFlowAccountTable rows={overview.by_account} />
          </section>
        </BiLoadingBody>
      ) : null}
    </div>
  );
}
