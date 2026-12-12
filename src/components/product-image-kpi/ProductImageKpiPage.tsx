"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Images, Loader2, RefreshCcw } from "lucide-react";

import { formatCount } from "@/lib/bi/sales-format";
import {
  productImageEventLabel,
  type ProductImageKpi,
  type ProductImageOperator,
} from "@/lib/product-image-kpi/types";
import { cn } from "@/lib/utils";
import SalesKpiCard from "@/components/bi/sales/SalesKpiCard";
import BackButton from "@/components/common/BackButton";
import ProductImageWeeklyChart from "@/components/product-image-kpi/ProductImageWeeklyChart";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";

type RangePreset = "today" | "7d" | "month" | "custom";

type SortKey =
  | "display_name"
  | "uploads"
  | "replaces"
  | "deletes"
  | "unique_products"
  | "total_actions";

function bangkokTodayIsoDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

function monthStartIso(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

function formatActivityTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function rangeForPreset(
  preset: RangePreset,
  customFrom: string,
  customTo: string
): { from: string; to: string } {
  const today = bangkokTodayIsoDate();
  if (preset === "today") return { from: today, to: today };
  if (preset === "7d") return { from: addDaysIso(today, -6), to: today };
  if (preset === "month") return { from: monthStartIso(today), to: today };
  const from = customFrom || addDaysIso(today, -6);
  const to = customTo || today;
  return from <= to ? { from, to } : { from: to, to: from };
}

function sortOperators(
  rows: ProductImageOperator[],
  key: SortKey,
  dir: "asc" | "desc"
): ProductImageOperator[] {
  const mul = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === "display_name") {
      return mul * a.display_name.localeCompare(b.display_name, "th");
    }
    return mul * ((a[key] as number) - (b[key] as number));
  });
}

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

export default function ProductImageKpiPageClient() {
  const [kpi, setKpi] = useState<ProductImageKpi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preset, setPreset] = useState<RangePreset>("7d");
  const [customFrom, setCustomFrom] = useState(() =>
    addDaysIso(bangkokTodayIsoDate(), -6)
  );
  const [customTo, setCustomTo] = useState(() => bangkokTodayIsoDate());
  const [sortKey, setSortKey] = useState<SortKey>("total_actions");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const range = useMemo(
    () => rangeForPreset(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          from: range.from,
          to: range.to,
        });
        const res = await fetch(`/api/product-images/kpi?${params}`, { signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "load failed");
        setKpi(data.kpi as ProductImageKpi);
      } catch (e) {
        if (signal?.aborted) return;
        setError(e instanceof Error ? e.message : "โหลดไม่สำเร็จ");
        setKpi(null);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [range.from, range.to]
  );

  useEffect(() => {
    const ac = new AbortController();
    void load(ac.signal);
    return () => ac.abort();
  }, [load]);

  const overview = kpi?.overview;
  const summary = kpi?.summary_range;
  const sortedOperators = useMemo(
    () => (kpi ? sortOperators(kpi.operators, sortKey, sortDir) : []),
    [kpi, sortKey, sortDir]
  );

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "display_name" ? "asc" : "desc");
    }
  }

  const presets: { id: RangePreset; label: string }[] = [
    { id: "today", label: "วันนี้" },
    { id: "7d", label: "7 วัน" },
    { id: "month", label: "เดือนนี้" },
    { id: "custom", label: "กำหนดช่วง" },
  ];

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <BackButton href="/home" />
          <header className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <Images className="h-7 w-7 text-rose-600" aria-hidden />
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
                KPI รูปสินค้า
              </h1>
            </div>
            <p className="max-w-2xl text-sm text-muted-foreground">
              ภาพรวมความครอบคลุมรูปจาก Storage กลาง · งานอัปโหลด / แทนที่ / ลบจาก
              LINE
            </p>
          </header>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/product-images">จัดการรูป</Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCcw className={cn("h-4 w-4", loading && "animate-spin")} />
            รีเฟรช
          </Button>
        </div>
      </div>

      <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
        <span className="flex flex-1 items-center justify-center rounded-md bg-white px-3 py-2 text-sm font-medium text-slate-900 shadow-sm">
          KPI
        </span>
        <Link
          href="/product-images"
          className="flex flex-1 items-center justify-center rounded-md px-3 py-2 text-sm font-medium text-slate-600 transition hover:text-slate-900"
        >
          จัดการรูป
        </Link>
      </div>

      {error ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {loading && !kpi ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 rounded-lg" />
          <Skeleton className="h-28 rounded-lg" />
          <Skeleton className="h-28 rounded-lg" />
          <Skeleton className="h-28 rounded-lg" />
        </div>
      ) : kpi && overview && summary ? (
        <>
          <section className="space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                ภาพรวมรูปสินค้า
              </h2>
              <p className="text-xs text-muted-foreground">
                นับจาก Storage จริง · ความคืบหน้าจากสินค้าที่มีสต็อก HQ หรือ SYP
                (ไม่ซ้ำรหัส)
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <SalesKpiCard
                title="รูปสะสมทั้งหมด"
                value={formatCount(overview.total_images)}
                hint="ไฟล์ใน Storage"
              />
              <SalesKpiCard
                title="รหัสที่มีรูปแล้ว"
                value={formatCount(overview.products_with_images)}
                hint="ไม่ซ้ำรหัส"
              />
              <SalesKpiCard
                title="รหัสมีสต็อก"
                value={formatCount(overview.stocked_products)}
                hint="HQ ∪ SYP"
              />
              <SalesKpiCard
                title="มีสต็อกแต่ยังไม่มีรูป"
                value={formatCount(overview.stocked_without_images)}
                hint={`มีรูปแล้ว ${formatCount(overview.stocked_with_images)}`}
              />
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-slate-800">
                  ความคืบหน้าสินค้ามีสต็อก
                </p>
                <p className="text-sm font-semibold tabular-nums text-rose-700">
                  {overview.progress_pct}%
                </p>
              </div>
              <Progress value={Math.min(100, overview.progress_pct)} className="h-2.5" />
              <p className="mt-2 text-xs text-muted-foreground">
                {formatCount(overview.stocked_with_images)} /{" "}
                {formatCount(overview.stocked_products)} รหัส
              </p>
            </div>
            <ProductImageWeeklyChart
              series={kpi.weekly_progress}
              stockedProducts={overview.stocked_products}
            />
          </section>

          <section className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  KPI พนักงาน
                </h2>
                <p className="text-xs text-muted-foreground">
                  ช่วง {kpi.from} – {kpi.to}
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
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="h-9 w-[10.5rem]"
                  />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  ถึง
                  <Input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="h-9 w-[10.5rem]"
                  />
                </label>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <SalesKpiCard
                title="อัปโหลดใหม่"
                value={formatCount(summary.uploads)}
                hint="ในช่วงที่เลือก"
              />
              <SalesKpiCard
                title="แทนที่รูป"
                value={formatCount(summary.replaces)}
                hint="ในช่วงที่เลือก"
              />
              <SalesKpiCard
                title="ลบรูป"
                value={formatCount(summary.deletes)}
                hint="ในช่วงที่เลือก"
              />
              <SalesKpiCard
                title="รหัสที่ดำเนินการ"
                value={formatCount(summary.unique_products)}
                hint={`รวม ${formatCount(summary.total_actions)} รายการ`}
              />
            </div>

            <div className="min-w-0 w-full rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="mb-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  ผู้ปฏิบัติงาน
                </h3>
                <p className="text-xs text-muted-foreground">
                  กดหัวคอลัมน์เพื่อเรียง · ไม่แยกสาขา (Storage กลางร่วมกัน)
                </p>
              </div>
              {sortedOperators.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  ยังไม่มีเหตุการณ์รูปสินค้าในช่วงนี้
                </p>
              ) : (
                <div className="-mx-1 max-w-full min-w-0 overflow-x-auto overscroll-x-contain px-1 touch-pan-x">
                  <table className="w-max min-w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-xs text-muted-foreground">
                        {(
                          [
                            ["display_name", "ชื่อ", "text-left"],
                            ["uploads", "อัปโหลด", "text-right"],
                            ["replaces", "แทนที่", "text-right"],
                            ["deletes", "ลบ", "text-right"],
                            ["unique_products", "รหัส", "text-right"],
                            ["total_actions", "รวม", "text-right"],
                          ] as const
                        ).map(([key, label, align]) => (
                          <th
                            key={key}
                            className={cn(
                              "whitespace-nowrap pb-2 font-medium",
                              align === "text-right" ? "pr-2 text-right" : "pr-3",
                              key === "total_actions" && "pr-0"
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => toggleSort(key)}
                              className={cn(
                                "inline-flex items-center hover:text-slate-900",
                                align === "text-right" && "flex-row-reverse"
                              )}
                            >
                              {label}
                              <SortIcon
                                active={sortKey === key}
                                dir={sortDir}
                              />
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sortedOperators.map((row) => (
                        <tr
                          key={row.line_user_id}
                          className="border-b border-slate-50 last:border-0"
                        >
                          <td className="whitespace-nowrap py-2.5 pr-3 font-medium text-slate-800">
                            {row.display_name}
                          </td>
                          <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-700">
                            {formatCount(row.uploads)}
                          </td>
                          <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-700">
                            {formatCount(row.replaces)}
                          </td>
                          <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-700">
                            {formatCount(row.deletes)}
                          </td>
                          <td className="whitespace-nowrap py-2.5 pr-2 text-right tabular-nums text-slate-700">
                            {formatCount(row.unique_products)}
                          </td>
                          <td className="whitespace-nowrap py-2.5 text-right font-semibold tabular-nums text-slate-800">
                            {formatCount(row.total_actions)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="mb-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  กิจกรรมล่าสุด
                </h3>
                <p className="text-xs text-muted-foreground">
                  สูงสุด 100 รายการในช่วงที่เลือก
                </p>
              </div>
              {kpi.activity.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  ยังไม่มีกิจกรรม
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {kpi.activity.map((row, idx) => (
                    <li
                      key={`${row.created_at}-${row.bcode}-${idx}`}
                      className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-slate-800">
                          {row.display_name || "—"}
                        </span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="text-slate-600">
                          {productImageEventLabel(row.event_type)}
                        </span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="font-mono text-xs font-semibold text-slate-800">
                          {row.bcode}
                        </span>
                      </div>
                      <time className="shrink-0 text-xs text-muted-foreground">
                        {formatActivityTime(row.created_at)}
                      </time>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          กำลังโหลด…
        </div>
      ) : null}
    </main>
  );
}
