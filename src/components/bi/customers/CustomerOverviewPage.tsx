"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Loader2,
  Receipt,
  RefreshCcw,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";

import { buildCustomerHighlights } from "@/lib/bi/highlights";
import type { BiCustomerOverview } from "@/lib/bi/customer-types";
import {
  formatBahtCompact,
  formatCount,
  pctChange,
} from "@/lib/bi/sales-format";
import {
  formatThaiDateRange,
  isYearScalePeriod,
} from "@/lib/bi/sales-periods";
import type { BiBranchFilter } from "@/lib/bi/sales-types";
import { cn } from "@/lib/utils";
import BiHighlightsCard from "@/components/bi/BiHighlightsCard";
import BiLoadingBody from "@/components/bi/BiLoadingBody";
import BiPeriodFilter, {
  useBiPeriodFilter,
} from "@/components/bi/BiPeriodFilter";
import RankMonthCompareTable from "@/components/bi/RankMonthCompareTable";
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

import CustomerRankTable from "./CustomerRankTable";

export default function CustomerOverviewPage() {
  const period = useBiPeriodFilter();
  const { range } = period;
  const [branch, setBranch] = useState<BiBranchFilter>("ALL");
  const [showUnmatched, setShowUnmatched] = useState(false);
  const [overview, setOverview] = useState<BiCustomerOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: range.from,
        to: range.to,
        limit: "50",
      });
      if (branch !== "ALL") params.set("branch", branch);

      const res = await fetch(`/api/bi/customers/overview?${params.toString()}`);
      const json = (await res.json()) as {
        overview?: BiCustomerOverview;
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


  const revenueDelta = overview
    ? pctChange(
        overview.summary.revenue_net,
        overview.previous_summary.revenue_net
      )
    : null;
  const customerDelta = overview
    ? pctChange(
        overview.summary.customer_count,
        overview.previous_summary.customer_count
      )
    : null;
  const billDelta = overview
    ? pctChange(
        overview.summary.bill_count,
        overview.previous_summary.bill_count
      )
    : null;
  const highlightLines = useMemo(
    () => (overview ? buildCustomerHighlights(overview) : []),
    [overview]
  );

  return (
    <div className="space-y-4 pb-8 md:space-y-5">
      <header className="rounded-xl border border-slate-200/80 bg-white/90 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              อันดับลูกค้า
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              ยอดสุทธิระดับบิล (BEFORETAX) · จัดอันดับตาม ACCTNO · ตัด walk-in ที่ไม่มีรหัส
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
          idPrefix="bi-customer"
          filter={period}
          extraFilters={
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="bi-customer-branch">สาขา</Label>
              <Select
                value={branch}
                onValueChange={(v) => setBranch(v as BiBranchFilter)}
              >
                <SelectTrigger id="bi-customer-branch" className="w-full min-w-0">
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : null}

      {overview ? (
        <BiLoadingBody loading={loading}>
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <SalesKpiCard
              title="ยอดลูกค้าที่จัดอันดับ"
              value={formatBahtCompact(overview.summary.revenue_net)}
              deltaPct={revenueDelta}
              hint="บิลที่มี ACCTNO · ก่อน VAT"
              icon={<Wallet className="h-4 w-4" />}
            />
            <SalesKpiCard
              title="จำนวนลูกค้า"
              value={formatCount(overview.summary.customer_count)}
              deltaPct={customerDelta}
              hint={`${formatCount(overview.summary.matched_customer_count)} มีใน party · ${formatCount(overview.summary.unmatched_customer_count)} รอ sync`}
              icon={<Users className="h-4 w-4" />}
            />
            <SalesKpiCard
              title="จำนวนบิล"
              value={formatCount(overview.summary.bill_count)}
              deltaPct={billDelta}
              hint={`เฉลี่ย ${formatBahtCompact(overview.summary.avg_bill)}/บิล`}
              icon={<Receipt className="h-4 w-4" />}
            />
            <SalesKpiCard
              title="Walk-in (ตัดออก)"
              value={formatBahtCompact(overview.walkin_summary.revenue_net)}
              hint={`${formatCount(overview.walkin_summary.bill_count)} บิลไม่มี ACCTNO`}
              icon={<UserRound className="h-4 w-4" />}
            />
          </section>

          {isYearScalePeriod(period.preset, period.customMode) ? (
            <section>
              <RankMonthCompareTable
                title="เปรียบเทียบรายเดือน (ลูกค้าอันดับต้น)"
                description="แถว = ลูกค้าในอันดับต้น · คอลัมน์ = เดือน (ตั้งแต่ต้นปี)"
                rowHeader="ลูกค้า"
                searchPlaceholder="ค้นหา ACCTNO / ชื่อลูกค้า…"
                monthColumns={overview.month_columns}
                rows={overview.by_customer_month}
              />
            </section>
          ) : null}

          <section>
            <CustomerRankTable
              rows={overview.top_customers}
              totalRevenue={overview.summary.revenue_net}
              branchFilter={branch}
              onBranchFilterChange={setBranch}
              description="กรอง HQ / SYP / ออนไลน์ เพื่อจัดอันดับใหม่ · ชื่อ party → ARMAS · ไม่มีทั้งคู่แสดงว่าง"
            />
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  รหัสที่ยังไม่มีใน party
                </h2>
                <p className="text-xs text-muted-foreground">
                  เปิดรายการเต็มเพื่อ sync เข้า party · ชื่ออาจมาจาก ARMAS แล้ว
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant={showUnmatched ? "default" : "outline"}
                className={cn(
                  showUnmatched && "bg-slate-800 hover:bg-slate-700"
                )}
                onClick={() => setShowUnmatched((v) => !v)}
              >
                {showUnmatched
                  ? "ซ่อนรายการ"
                  : `ดูรายการเต็ม (${formatCount(overview.summary.unmatched_customer_count)})`}
              </Button>
            </div>
            {showUnmatched ? (
              <CustomerRankTable
                rows={overview.unmatched_customers}
                totalRevenue={overview.summary.revenue_net}
                title="ลูกค้าที่ยังไม่มีใน party"
                description="เก็บ ACCTNO จากบิล · ชื่อจาก ARMAS ถ้ามี · ไม่มีใน party/ARMAS แสดงว่าง · ใช้ sync เข้า party"
                emptyLabel="ทุกรหัสในช่วงนี้มีใน party แล้ว"
              />
            ) : null}
          </section>

          <section>
            <BiHighlightsCard lines={highlightLines} />
          </section>
        </BiLoadingBody>
      ) : null}
    </div>
  );
}
