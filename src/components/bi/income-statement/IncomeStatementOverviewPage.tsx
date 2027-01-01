"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calculator,
  Landmark,
  Loader2,
  RefreshCcw,
  TrendingUp,
  Wallet,
} from "lucide-react";

import { buildIncomeStatementHighlights } from "@/lib/bi/highlights";
import { resolveIncomeStatementPeriodRange } from "@/lib/bi/income-statement";
import type {
  BiIncomeStatementBranchFilter,
  BiIncomeStatementOverview,
} from "@/lib/bi/income-statement-types";
import {
  formatBahtCompact,
  formatCount,
  pctChange,
} from "@/lib/bi/sales-format";
import {
  formatThaiDateRange,
  preferDailyBreakdown,
} from "@/lib/bi/sales-periods";
import BiHighlightsCard from "@/components/bi/BiHighlightsCard";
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

import IncomeStatementBranchTable from "./IncomeStatementBranchTable";
import IncomeStatementForecastCard from "./IncomeStatementForecastCard";
import IncomeStatementTable from "./IncomeStatementTable";
import IncomeStatementTrendChart from "./IncomeStatementTrendChart";

function formatMarginPct(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

export default function IncomeStatementOverviewPage() {
  const period = useBiPeriodFilter("ytd");
  const { preset, customFrom, customTo, customMode, customMonth, customYear } =
    period;
  const [branch, setBranch] = useState<BiIncomeStatementBranchFilter>("ALL");
  const [overview, setOverview] = useState<BiIncomeStatementOverview | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(
    () =>
      resolveIncomeStatementPeriodRange(
        preset,
        customFrom,
        customTo,
        customMode,
        customMonth,
        customYear
      ),
    [preset, customFrom, customTo, customMode, customMonth, customYear]
  );

  const latestRequest = useRef(0);

  const load = useCallback(async () => {
    // Period buttons stay enabled while loading; ignore superseded responses.
    const requestId = ++latestRequest.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: range.from,
        to: range.to,
      });
      if (branch !== "ALL") params.set("branch", branch);

      const res = await fetch(
        `/api/bi/income-statement/overview?${params.toString()}`
      );
      const raw = await res.text();
      let json: {
        overview?: BiIncomeStatementOverview;
        error?: string;
      };
      try {
        json = JSON.parse(raw) as {
          overview?: BiIncomeStatementOverview;
          error?: string;
        };
      } catch {
        // Platform/proxy timeouts often return plain text ("An error occurred…").
        throw new Error(
          res.status === 504 || res.status === 408
            ? "โหลดช้าเกินกำหนด ลองรีเฟรชอีกครั้ง หรือเลือกช่วงที่สั้นลง"
            : "โหลดรายงานไม่สำเร็จ กรุณาลองใหม่"
        );
      }
      if (!res.ok) {
        throw new Error(json.error || "โหลดข้อมูลไม่สำเร็จ");
      }
      if (!json.overview) {
        throw new Error("ไม่มีข้อมูล");
      }
      if (requestId !== latestRequest.current) return;
      setOverview(json.overview);
    } catch (err) {
      if (requestId !== latestRequest.current) return;
      setOverview(null);
      setError(err instanceof Error ? err.message : "โหลดข้อมูลไม่สำเร็จ");
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, [range.from, range.to, branch]);

  useEffect(() => {
    void load();
  }, [load]);

  const useDaily = preferDailyBreakdown(range.from, range.to);
  const trendRows = overview
    ? useDaily
      ? overview.trend_daily
      : overview.trend_monthly
    : [];

  const revenueDelta = overview
    ? pctChange(overview.summary.revenue, overview.previous_summary.revenue)
    : null;
  const profitDelta = overview
    ? pctChange(
        overview.summary.profit_before_tax,
        overview.previous_summary.profit_before_tax
      )
    : null;
  const taxDelta = overview
    ? pctChange(
        overview.summary.income_tax,
        overview.previous_summary.income_tax
      )
    : null;
  const netDelta = overview
    ? pctChange(
        overview.summary.net_profit,
        overview.previous_summary.net_profit
      )
    : null;

  const highlightLines = useMemo(
    () => (overview ? buildIncomeStatementHighlights(overview) : []),
    [overview]
  );

  return (
    <div className="space-y-4 pb-8 md:space-y-5">
      <header className="rounded-xl border border-slate-200/80 bg-white/90 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              กำไรขาดทุน (เฉพาะส่งบัญชี)
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              รายได้·ซื้อจากสมุดภาษี + ค่าใช้จ่ายบริษัททั้งก้อน (แอป expense) ·
              ประมาณการภาษีเงินได้ {(overview?.cit_rate ?? 0.2) * 100}% ·
              พยากรณ์สิ้นงวด/สิ้นปี · ภาพรวมทั้งกิจการอยู่ที่ กำไรขาดทุน (ทั้งกิจการ)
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
                  {overview.as_of ? <> · ข้อมูลถึง {overview.as_of}</> : null}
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
          idPrefix="bi-income-statement"
          filter={period}
          extraFilters={
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="bi-income-statement-branch">สาขา</Label>
              <Select
                value={branch}
                onValueChange={(v) =>
                  setBranch(v as BiIncomeStatementBranchFilter)
                }
                disabled={loading}
              >
                <SelectTrigger
                  id="bi-income-statement-branch"
                  className="w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">ทุกสาขา</SelectItem>
                  <SelectItem value="HQ">สำนักงานใหญ่</SelectItem>
                  <SelectItem value="SYP">สี่แยกพัฒนา</SelectItem>
                </SelectContent>
              </Select>
            </div>
          }
        />
      </header>

      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      ) : null}

      {loading && !overview ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-slate-200/80 bg-white/90 py-16 shadow-sm">
          <Loader2 className="h-8 w-8 animate-spin text-sky-700" aria-hidden />
          <p className="text-sm text-muted-foreground">
            กำลังโหลดงบกำไรขาดทุน…
          </p>
          <div className="mt-2 grid w-full max-w-3xl gap-3 px-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
        </div>
      ) : overview ? (
        <BiLoadingBody loading={loading}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SalesKpiCard
              title="รายได้ (ภาษีขาย)"
              value={formatBahtCompact(overview.summary.revenue)}
              deltaPct={revenueDelta}
              hint={`${formatCount(overview.summary.sales_bill_count)} บิล · ก่อน VAT`}
              icon={<TrendingUp className="h-4 w-4" />}
            />
            <SalesKpiCard
              title="กำไรก่อนภาษี"
              value={formatBahtCompact(overview.summary.profit_before_tax)}
              deltaPct={profitDelta}
              hint={`มาร์จิน ${formatMarginPct(overview.summary.profit_margin_pct)} · ต้นทุนรวม ${formatBahtCompact(overview.summary.total_cost)}`}
              icon={<Landmark className="h-4 w-4" />}
            />
            <SalesKpiCard
              title={`ภาษีเงินได้ (${(overview.cit_rate * 100).toFixed(0)}%)`}
              value={formatBahtCompact(overview.summary.income_tax)}
              deltaPct={taxDelta}
              hint="ประมาณการจากกำไรก่อนภาษี (ขาดทุน = 0)"
              icon={<Calculator className="h-4 w-4" />}
            />
            <SalesKpiCard
              title="กำไรสุทธิหลังภาษี"
              value={formatBahtCompact(overview.summary.net_profit)}
              deltaPct={netDelta}
              hint={`มาร์จิน ${formatMarginPct(overview.summary.net_margin_pct)}`}
              icon={<Wallet className="h-4 w-4" />}
            />
          </div>

          <BiHighlightsCard lines={highlightLines} />

          <div className="grid gap-4 lg:grid-cols-2">
            <IncomeStatementTable
              summary={overview.summary}
              citRate={overview.cit_rate}
            />
            <IncomeStatementForecastCard
              forecast={overview.forecast}
              summary={overview.summary}
              from={overview.from}
              to={overview.to}
              citRate={overview.cit_rate}
            />
          </div>

          <IncomeStatementTrendChart
            title={useDaily ? "แนวโน้มรายวัน" : "แนวโน้มรายเดือน (12 เดือน)"}
            rows={trendRows}
            mode={useDaily ? "daily" : "monthly"}
          />

          <IncomeStatementBranchTable rows={overview.by_branch} />
        </BiLoadingBody>
      ) : null}
    </div>
  );
}
