"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  PackageSearch,
  RefreshCcw,
  Target,
} from "lucide-react";
import { toast } from "sonner";

import { formatCount } from "@/lib/bi/sales-format";
import { bangkokTodayIso, formatThaiDateRange } from "@/lib/bi/sales-periods";
import {
  STOCK_AUDIT_BUCKETS,
  bucketMeta,
  type StockAuditBranch,
  type StockAuditBucket,
  type StockAuditLookup,
  type StockAuditOverview,
} from "@/lib/stock-audit/types";
import { STOCK_AUDIT_DAILY_TARGET } from "@/lib/stock-audit/daily-target";
import {
  parseStockWorkAsOf,
  stockWorkAccuracyPct,
  type StockWorkKpi,
} from "@/lib/stock-audit/work-types";
import { cn } from "@/lib/utils";
import SalesKpiCard from "@/components/bi/sales/SalesKpiCard";
import BackButton from "@/components/common/BackButton";
import StockAuditBranchProgress from "@/components/stock-audit/StockAuditBranchProgress";
import StockAuditOperatorTable from "@/components/stock-audit/StockAuditOperatorTable";
import StockAuditWorkDailyChart from "@/components/stock-audit/StockAuditWorkDailyChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

type TabId = "status" | "lookup";
type RangePreset = "today" | "7d" | "month" | "custom";

const PAGE_SIZE = 50;

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

function monthStartIso(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

function rangeForPreset(
  preset: RangePreset,
  customFrom: string,
  customTo: string
): { from: string; to: string } {
  const today = bangkokTodayIso();
  if (preset === "today") return { from: today, to: today };
  if (preset === "7d") return { from: addDaysIso(today, -6), to: today };
  if (preset === "month") return { from: monthStartIso(today), to: today };
  const from = customFrom || addDaysIso(today, -6);
  const to = customTo || today;
  return from <= to ? { from, to } : { from: to, to: from };
}

function summaryCount(
  overview: StockAuditOverview | null,
  key: StockAuditBucket
): number {
  if (!overview) return 0;
  const s = overview.summary;
  switch (key) {
    case "never":
      return s.never_count;
    case "d30":
      return s.d30_count;
    case "d90":
      return s.d90_count;
    case "d180":
      return s.d180_count;
    case "d365":
      return s.d365_count;
    case "over_365":
      return s.over_365_count;
  }
}

export default function StockAuditPage() {
  const [tab, setTab] = useState<TabId>("status");
  const [branch, setBranch] = useState<StockAuditBranch>("HQ");
  const [withStockOnly, setWithStockOnly] = useState(true);
  const [bucket, setBucket] = useState<StockAuditBucket | "ALL">("never");
  const [offset, setOffset] = useState(0);
  const [overviewHq, setOverviewHq] = useState<StockAuditOverview | null>(null);
  const [overviewSyp, setOverviewSyp] = useState<StockAuditOverview | null>(
    null
  );
  const [overview, setOverview] = useState<StockAuditOverview | null>(null);
  const [workKpi, setWorkKpi] = useState<StockWorkKpi | null>(null);
  const [preset, setPreset] = useState<RangePreset>("today");
  const [customFrom, setCustomFrom] = useState(() =>
    addDaysIso(bangkokTodayIso(), -6)
  );
  const [customTo, setCustomTo] = useState(() => bangkokTodayIso());
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingBranchOverviews, setLoadingBranchOverviews] = useState(true);
  const [workLoading, setWorkLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [lookupBcode, setLookupBcode] = useState("");
  const [lookup, setLookup] = useState<StockAuditLookup | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);

  const range = useMemo(
    () => rangeForPreset(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const loadBranchOverviews = useCallback(async (signal?: AbortSignal) => {
    setLoadingBranchOverviews(true);
    try {
      const paramsHq = new URLSearchParams({
        branch: "HQ",
        with_stock_only: "true",
        limit: "1",
        offset: "0",
      });
      const paramsSyp = new URLSearchParams({
        branch: "SYP",
        with_stock_only: "true",
        limit: "1",
        offset: "0",
      });
      const [hqRes, sypRes] = await Promise.all([
        fetch(`/api/stock-audit/overview?${paramsHq}`, { signal }),
        fetch(`/api/stock-audit/overview?${paramsSyp}`, { signal }),
      ]);
      const [hqData, sypData] = await Promise.all([hqRes.json(), sypRes.json()]);
      if (!hqRes.ok) throw new Error(hqData.error || "load HQ overview failed");
      if (!sypRes.ok) throw new Error(sypData.error || "load SYP overview failed");
      setOverviewHq(hqData.overview as StockAuditOverview);
      setOverviewSyp(sypData.overview as StockAuditOverview);
    } catch (e) {
      if (signal?.aborted) return;
      setError(e instanceof Error ? e.message : "โหลดไม่สำเร็จ");
      setOverviewHq(null);
      setOverviewSyp(null);
    } finally {
      if (!signal?.aborted) setLoadingBranchOverviews(false);
    }
  }, []);

  const loadOverview = useCallback(
    async (signal?: AbortSignal) => {
      setLoadingOverview(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          branch,
          with_stock_only: String(withStockOnly),
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });
        if (bucket !== "ALL") params.set("bucket", bucket);

        const overviewRes = await fetch(`/api/stock-audit/overview?${params}`, {
          signal,
        });

        const overviewData = await overviewRes.json();
        if (!overviewRes.ok) {
          throw new Error(overviewData.error || "load overview failed");
        }

        setOverview(overviewData.overview as StockAuditOverview);
      } catch (e) {
        if (signal?.aborted) return;
        setError(e instanceof Error ? e.message : "โหลดไม่สำเร็จ");
        setOverview(null);
      } finally {
        if (!signal?.aborted) setLoadingOverview(false);
      }
    },
    [branch, withStockOnly, bucket, offset]
  );

  const loadWorkKpi = useCallback(
    async (signal?: AbortSignal) => {
      setWorkLoading(true);
      try {
        const workParams = new URLSearchParams({
          branch,
          from: range.from,
          to: range.to,
        });

        const workRes = await fetch(`/api/stock-audit/work-kpi?${workParams}`, {
          signal,
        });
        const workData = await workRes.json();
        if (!workRes.ok) {
          throw new Error(workData.error || "load work kpi failed");
        }
        setWorkKpi(workData.kpi as StockWorkKpi);
      } catch (e) {
        if (signal?.aborted) return;
        setError(e instanceof Error ? e.message : "โหลดไม่สำเร็จ");
        setWorkKpi(null);
      } finally {
        if (!signal?.aborted) setWorkLoading(false);
      }
    },
    [branch, range.from, range.to]
  );

  useEffect(() => {
    const ac = new AbortController();
    void loadBranchOverviews(ac.signal);
    return () => ac.abort();
  }, [loadBranchOverviews]);

  useEffect(() => {
    const ac = new AbortController();
    void loadOverview(ac.signal);
    return () => ac.abort();
  }, [loadOverview]);

  useEffect(() => {
    const ac = new AbortController();
    void loadWorkKpi(ac.signal);
    return () => ac.abort();
  }, [loadWorkKpi]);

  async function runLookup() {
    const bcode = lookupBcode.trim();
    if (!bcode) return;
    setLookupLoading(true);
    setLookup(null);
    try {
      const params = new URLSearchParams({ branch, bcode });
      const res = await fetch(`/api/stock-audit/lookup?${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "lookup failed");
      setLookup(data.product as StockAuditLookup);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ค้นหาไม่สำเร็จ");
    } finally {
      setLookupLoading(false);
    }
  }

  const todayIso = bangkokTodayIso();
  const rangeLabel =
    range.from === range.to
      ? range.from === todayIso
        ? "วันนี้"
        : formatThaiDateRange(range.from, range.to)
      : formatThaiDateRange(range.from, range.to);

  const summary = workKpi?.summary_range;
  const todayDone = workKpi?.summary_today.completed_counts ?? 0;
  const weekDone = workKpi?.summary_week.completed_counts ?? 0;
  const todayProgress = Math.min(
    100,
    Math.round((100 * todayDone) / STOCK_AUDIT_DAILY_TARGET)
  );
  const accuracy = summary ? stockWorkAccuracyPct(summary) : null;

  function applyChartDate(next: string) {
    const parsed = parseStockWorkAsOf(next);
    if (!parsed) return;
    const capped = parsed > todayIso ? todayIso : parsed;
    setPreset("custom");
    setCustomFrom(capped);
    setCustomTo(capped);
  }

  const presets: { id: RangePreset; label: string }[] = [
    { id: "today", label: "วันนี้" },
    { id: "7d", label: "7 วัน" },
    { id: "month", label: "เดือนนี้" },
    { id: "custom", label: "กำหนดช่วง" },
  ];

  function refreshAll() {
    void loadBranchOverviews();
    void loadOverview();
    void loadWorkKpi();
  }

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <BackButton href="/home" />
          <header className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <ClipboardCheck className="h-7 w-7 text-blue-600" aria-hidden />
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
                KPI ตรวจนับ
              </h1>
            </div>
            <p className="max-w-2xl text-sm text-muted-foreground">
              ภาพรวมความคืบหน้าและ KPI พนักงาน · การนับจริงทำผ่าน LINE (พิมพ์
              เช็คสต็อก) บน Wi‑Fi สาขา
            </p>
          </header>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={refreshAll}
          disabled={loadingOverview || workLoading || loadingBranchOverviews}
        >
          <RefreshCcw
            className={cn(
              "h-4 w-4",
              (loadingOverview || workLoading || loadingBranchOverviews) &&
                "animate-spin"
            )}
          />
          รีเฟรช
        </Button>
      </div>

      <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3 text-sm text-blue-950">
        นับสต็อกที่สาขาผ่าน LINE แล้วระบบจะซิงก์ขึ้นหน้านี้ให้อัตโนมัติ —
        ไม่สร้างชุดงานหรือกด “ตรวจแล้ว” จากหลังบ้านอีกต่อไป
      </div>

      <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            { id: "status" as const, label: "KPI", icon: Target },
            { id: "lookup" as const, label: "ค้นหารหัส", icon: PackageSearch },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition",
              tab === id
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {error ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {tab === "status" ? (
        <section className="min-w-0 space-y-5">
          <StockAuditBranchProgress
            hq={overviewHq}
            syp={overviewSyp}
            loading={loadingBranchOverviews}
            selectedBranch={branch}
            onSelectBranch={(b) => {
              setBranch(b);
              setOffset(0);
            }}
          />

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium text-slate-800">
                เป้าวันนี้ · {branch} · {STOCK_AUDIT_DAILY_TARGET} รายการ
              </span>
              <span className="tabular-nums text-muted-foreground">
                {formatCount(todayDone)} / {formatCount(STOCK_AUDIT_DAILY_TARGET)}
                <span className="mx-2 text-slate-300">·</span>
                7 วัน {formatCount(weekDone)}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-blue-600 transition-all"
                style={{ width: `${todayProgress}%` }}
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  KPI ผลงานพนักงาน · {branch}
                </h2>
                <p className="text-xs text-muted-foreground">
                  ช่วง {rangeLabel} · นับเสร็จ = นับตรง + นับคลาด
                </p>
              </div>
              <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPreset(p.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1.5 text-xs font-medium transition",
                      preset === p.id
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {preset === "custom" ? (
              <div className="flex flex-wrap items-end gap-3">
                <label className="space-y-1 text-xs text-muted-foreground">
                  จาก
                  <Input
                    type="date"
                    value={customFrom}
                    max={todayIso}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="h-9 w-[10.5rem]"
                  />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  ถึง
                  <Input
                    type="date"
                    value={customTo}
                    max={todayIso}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="h-9 w-[10.5rem]"
                  />
                </label>
              </div>
            ) : null}

            {workLoading && !workKpi ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Skeleton className="h-28 rounded-lg" />
                <Skeleton className="h-28 rounded-lg" />
                <Skeleton className="h-28 rounded-lg" />
                <Skeleton className="h-28 rounded-lg" />
              </div>
            ) : workKpi && summary ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <SalesKpiCard
                    title="นับเสร็จ"
                    value={formatCount(summary.completed_counts)}
                    hint={
                      range.from === range.to && range.from === todayIso
                        ? `เป้าวันนี้ ${STOCK_AUDIT_DAILY_TARGET}`
                        : "ในช่วงที่เลือก"
                    }
                    icon={<CheckCircle2 className="h-4 w-4" />}
                  />
                  <SalesKpiCard
                    title="นับตรง"
                    value={formatCount(summary.count_correct)}
                    hint={
                      accuracy == null
                        ? "ยังไม่มีนับเสร็จ"
                        : `ความตรง ${accuracy}%`
                    }
                  />
                  <SalesKpiCard
                    title="นับคลาด"
                    value={formatCount(summary.count_variance)}
                    hint="สร้าง draft ในช่วงนี้"
                  />
                  <SalesKpiCard
                    title="รหัสไม่ซ้ำ"
                    value={formatCount(summary.unique_bcodes)}
                    hint={`ครั้งที่นับ ${formatCount(summary.completed_counts)}`}
                    icon={<Target className="h-4 w-4" />}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2.5 text-sm">
                  <span className="font-medium text-slate-800">
                    รออนุมัติจริง{" "}
                    <span className="tabular-nums text-amber-700">
                      {formatCount(workKpi.pending_approvals)}
                    </span>
                  </span>
                  <span className="hidden text-slate-300 sm:inline">·</span>
                  <span className="text-muted-foreground">
                    แก้{" "}
                    <span className="tabular-nums text-slate-700">
                      {formatCount(summary.count_edit)}
                    </span>
                  </span>
                  <span className="text-muted-foreground">
                    อนุมัติ{" "}
                    <span className="tabular-nums text-slate-700">
                      {formatCount(summary.audit_approve)}
                    </span>
                  </span>
                  <span className="text-muted-foreground">
                    ปฏิเสธ{" "}
                    <span className="tabular-nums text-slate-700">
                      {formatCount(summary.audit_reject)}
                    </span>
                  </span>
                </div>

                <div className="grid min-w-0 gap-4 lg:grid-cols-2 lg:items-start">
                  <StockAuditWorkDailyChart
                    series={workKpi.daily}
                    completedToday={todayDone}
                    completedWeek={weekDone}
                    selectedDate={
                      range.from === range.to ? range.from : undefined
                    }
                    dayLabel={rangeLabel}
                    onSelectDate={applyChartDate}
                  />
                  <StockAuditOperatorTable
                    rows={workKpi.operators}
                    rangeLabel={rangeLabel}
                  />
                </div>
              </>
            ) : null}
          </div>

          <div className="min-w-0 space-y-4 border-t border-slate-100 pt-5">
            <div className="flex flex-wrap items-end gap-3">
              <div className="mr-auto">
                <h2 className="mb-1 text-sm font-semibold text-slate-900">
                  รายการตามสถานะ · {branch}
                </h2>
                <p className="text-xs text-muted-foreground">
                  จากสถานะตรวจล่าสุดต่อรหัส
                </p>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">ขอบเขต</Label>
                <Select
                  value={withStockOnly ? "stock" : "all"}
                  onValueChange={(v) => {
                    setWithStockOnly(v === "stock");
                    setOffset(0);
                  }}
                >
                  <SelectTrigger className="h-9 w-[150px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="stock">มีของคงเหลือ</SelectItem>
                    <SelectItem value="all">ทุกรหัส</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {loadingOverview && !overview ? (
              <Skeleton className="h-40 rounded-lg" />
            ) : overview ? (
              <>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBucket("ALL");
                      setOffset(0);
                    }}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-sm font-medium transition",
                      bucket === "ALL"
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    )}
                  >
                    ทั้งหมด {formatCount(overview.summary.total)}
                  </button>
                  {STOCK_AUDIT_BUCKETS.map((b) => {
                    const count = summaryCount(overview, b.key);
                    return (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => {
                          setBucket(b.key);
                          setOffset(0);
                        }}
                        className={cn(
                          "rounded-md px-3 py-1.5 text-sm font-medium transition",
                          b.chip,
                          bucket === b.key &&
                            "ring-2 ring-slate-900 ring-offset-1"
                        )}
                      >
                        {b.label} {formatCount(count)}
                      </button>
                    );
                  })}
                </div>

                <div className="min-w-0 overflow-x-auto overscroll-x-contain rounded-lg border border-slate-200 touch-pan-x">
                  <table className="w-max min-w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-muted-foreground">
                      <tr>
                        <th className="whitespace-nowrap px-3 py-2 font-medium">
                          รหัส
                        </th>
                        <th className="whitespace-nowrap px-3 py-2 font-medium">
                          รายละเอียด
                        </th>
                        <th className="hidden whitespace-nowrap px-3 py-2 font-medium sm:table-cell">
                          ที่เก็บ
                        </th>
                        <th className="whitespace-nowrap px-3 py-2 text-right font-medium">
                          คงเหลือ
                        </th>
                        <th className="whitespace-nowrap px-3 py-2 font-medium">
                          สถานะ
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {overview.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-3 py-8 text-center text-muted-foreground"
                          >
                            ไม่มีรายการในตัวกรองนี้
                          </td>
                        </tr>
                      ) : (
                        overview.rows.map((row) => {
                          const meta = bucketMeta(row.bucket);
                          return (
                            <tr key={row.bcode}>
                              <td className="px-3 py-2 font-mono text-xs font-semibold">
                                {row.bcode}
                              </td>
                              <td className="max-w-[220px] truncate px-3 py-2 text-slate-700">
                                {row.descr || "—"}
                              </td>
                              <td className="hidden px-3 py-2 text-muted-foreground sm:table-cell">
                                {row.location1 || "—"}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatCount(row.qty)}
                              </td>
                              <td className="px-3 py-2">
                                <Badge
                                  variant="outline"
                                  className={cn("font-normal", meta.chip)}
                                >
                                  {meta.label}
                                  {row.app_dateaudit
                                    ? ` · ${row.app_dateaudit}`
                                    : ""}
                                </Badge>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">
                    แสดง {formatCount(overview.rows.length)} จาก{" "}
                    {formatCount(overview.row_total)}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={offset <= 0 || loadingOverview}
                      onClick={() =>
                        setOffset((o) => Math.max(0, o - PAGE_SIZE))
                      }
                    >
                      ก่อนหน้า
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        loadingOverview ||
                        offset + PAGE_SIZE >= overview.row_total
                      }
                      onClick={() => setOffset((o) => o + PAGE_SIZE)}
                    >
                      ถัดไป
                    </Button>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      {tab === "lookup" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label>สาขา</Label>
              <Select
                value={branch}
                onValueChange={(v) => setBranch(v as StockAuditBranch)}
              >
                <SelectTrigger className="w-[120px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="HQ">HQ</SelectItem>
                  <SelectItem value="SYP">SYP</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void runLookup();
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="lookup-bcode">BCODE</Label>
              <Input
                id="lookup-bcode"
                className="w-[200px] font-mono"
                value={lookupBcode}
                onChange={(e) => setLookupBcode(e.target.value)}
                placeholder="เช่น 13050478"
              />
            </div>
            <Button
              type="submit"
              disabled={lookupLoading || !lookupBcode.trim()}
              className="gap-1.5"
            >
              {lookupLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <PackageSearch className="h-4 w-4" />
              )}
              ค้นหา
            </Button>
          </form>

          {lookup ? (
            lookup.found ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="font-mono text-lg font-semibold">{lookup.bcode}</p>
                <p className="mt-1 text-slate-700">{lookup.descr || "—"}</p>
                <dl className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">ที่เก็บ</dt>
                    <dd className="text-sm font-medium">
                      {lookup.location1 || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">คงเหลือ</dt>
                    <dd className="text-sm font-medium tabular-nums">
                      {formatCount(lookup.qty ?? 0)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">ตรวจล่าสุด</dt>
                    <dd className="text-sm font-medium">
                      {lookup.app_dateaudit || "ยังไม่เคย"}
                      {lookup.app_audited_by
                        ? ` · ${lookup.app_audited_by.split("|")[0]}`
                        : ""}
                    </dd>
                  </div>
                </dl>
                {lookup.pos_dateaudit ? (
                  <p className="mt-3 text-xs text-muted-foreground">
                    วันที่ใน POS (อ้างอิง): {lookup.pos_dateaudit}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                ไม่พบรหัสนี้ในสาขา {branch}
              </p>
            )
          ) : (
            <p className="text-sm text-muted-foreground">
              ค้นหาเพื่อดูสถานะการตรวจล่าสุด (อ่านอย่างเดียว)
            </p>
          )}
        </section>
      ) : null}
    </main>
  );
}
