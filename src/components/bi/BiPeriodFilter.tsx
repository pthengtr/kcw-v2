"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";

import {
  bangkokCurrentMonthIso,
  bangkokTodayIso,
  bangkokYearOptions,
  periodLabel,
  resolvePeriodRange,
} from "@/lib/bi/sales-periods";
import type { BiCustomDateMode, BiPeriodPreset } from "@/lib/bi/sales-types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const BI_PERIOD_PRESETS: BiPeriodPreset[] = [
  "month",
  "ytd",
  "lastYear",
  "custom",
];

const DATE_INPUT_CLASS =
  "flex h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm";

export function useBiPeriodFilter(initialPreset: BiPeriodPreset = "month") {
  const [preset, setPreset] = useState<BiPeriodPreset>(initialPreset);
  const [customMode, setCustomMode] = useState<BiCustomDateMode>("single");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [customMonth, setCustomMonth] = useState("");
  const [customYear, setCustomYear] = useState(() =>
    Number(bangkokTodayIso().slice(0, 4))
  );

  useEffect(() => {
    if (preset !== "custom") return;
    const today = bangkokTodayIso();
    setCustomFrom((prev) => prev || today);
    setCustomTo((prev) => prev || today);
    setCustomMonth((prev) => prev || bangkokCurrentMonthIso());
  }, [preset]);

  const range = useMemo(
    () =>
      resolvePeriodRange(
        preset,
        customFrom,
        customTo,
        new Date(),
        customMode,
        customMonth,
        customYear
      ),
    [preset, customFrom, customTo, customMode, customMonth, customYear]
  );

  return {
    preset,
    setPreset,
    customMode,
    setCustomMode,
    customFrom,
    setCustomFrom,
    customTo,
    setCustomTo,
    customMonth,
    setCustomMonth,
    customYear,
    setCustomYear,
    range,
  };
}

export type BiPeriodFilterState = ReturnType<typeof useBiPeriodFilter>;

export default function BiPeriodFilter({
  idPrefix,
  filter,
  extraFilters,
}: {
  idPrefix: string;
  filter: BiPeriodFilterState;
  extraFilters?: ReactNode;
}) {
  const yearOptions = useMemo(() => bangkokYearOptions(), []);
  const {
    preset,
    setPreset,
    customMode,
    setCustomMode,
    customFrom,
    setCustomFrom,
    customTo,
    setCustomTo,
    customMonth,
    setCustomMonth,
    customYear,
    setCustomYear,
  } = filter;

  return (
    <div className="mt-4 flex min-w-0 flex-col gap-3">
      <div
        className="grid grid-cols-2 gap-2 md:grid-cols-4"
        role="group"
        aria-label="ช่วงเวลา"
      >
        {BI_PERIOD_PRESETS.map((p) => (
          <Button
            key={p}
            type="button"
            size="sm"
            variant={preset === p ? "default" : "outline"}
            className={cn(
              "w-full min-w-0 px-2",
              preset === p && "bg-slate-800 hover:bg-slate-700"
            )}
            onClick={() => setPreset(p)}
          >
            {periodLabel(p)}
          </Button>
        ))}
      </div>

      {extraFilters ? (
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {extraFilters}
        </div>
      ) : null}

      {preset === "custom" ? (
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={`${idPrefix}-custom-mode`}>รูปแบบวันที่</Label>
            <Select
              value={customMode}
              onValueChange={(v) => setCustomMode(v as BiCustomDateMode)}
            >
              <SelectTrigger
                id={`${idPrefix}-custom-mode`}
                className="w-full min-w-0"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="single">วันเดียว</SelectItem>
                <SelectItem value="month">เดือน</SelectItem>
                <SelectItem value="year">ปี</SelectItem>
                <SelectItem value="range">ช่วงวันที่</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {customMode === "year" ? (
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={`${idPrefix}-year`}>ปี</Label>
              <Select
                value={String(customYear)}
                onValueChange={(v) => setCustomYear(Number(v))}
              >
                <SelectTrigger
                  id={`${idPrefix}-year`}
                  className="w-full min-w-0"
                >
                  <SelectValue placeholder="ปี" />
                </SelectTrigger>
                <SelectContent>
                  {yearOptions.map((year) => (
                    <SelectItem key={year} value={String(year)}>
                      {year + 543} ({year})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {customMode === "month" ? (
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={`${idPrefix}-month`}>เดือน</Label>
              <input
                id={`${idPrefix}-month`}
                type="month"
                value={customMonth}
                onChange={(e) => setCustomMonth(e.target.value)}
                className={DATE_INPUT_CLASS}
              />
            </div>
          ) : null}

          {customMode === "single" || customMode === "range" ? (
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={`${idPrefix}-from`}>
                {customMode === "single" ? "วันที่" : "จากวันที่"}
              </Label>
              <input
                id={`${idPrefix}-from`}
                type="date"
                value={customFrom}
                onChange={(e) => {
                  const value = e.target.value;
                  setCustomFrom(value);
                  if (customMode === "single") setCustomTo(value);
                }}
                className={DATE_INPUT_CLASS}
              />
            </div>
          ) : null}

          {customMode === "range" ? (
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={`${idPrefix}-to`}>ถึงวันที่</Label>
              <input
                id={`${idPrefix}-to`}
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className={DATE_INPUT_CLASS}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
