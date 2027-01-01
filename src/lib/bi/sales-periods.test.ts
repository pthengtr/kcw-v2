import { describe, expect, it } from "vitest";

import {
  bangkokTodayIso,
  bangkokYearOptions,
  inclusiveDayCount,
  isFullCalendarYearRange,
  lastCalendarYearRange,
  monthRange,
  preferDailyBreakdown,
  preferDailyTrend,
  resolvePeriodRange,
  ytdRangeForYear,
} from "./sales-periods";

describe("sales period helpers", () => {
  it("resolves month / ytd in Bangkok calendar", () => {
    // 2026-07-25 03:00 UTC = 10:00 Bangkok
    const now = new Date("2026-07-25T03:00:00.000Z");
    expect(resolvePeriodRange("month", undefined, undefined, now)).toEqual({
      from: "2026-07-01",
      to: "2026-07-25",
    });
    expect(resolvePeriodRange("ytd", undefined, undefined, now)).toEqual({
      from: "2026-01-01",
      to: "2026-07-25",
    });
    expect(
      resolvePeriodRange("ytd", undefined, undefined, now, "range", undefined, 2025)
    ).toEqual({
      from: "2025-01-01",
      to: "2025-12-31",
    });
    expect(ytdRangeForYear(2026, now)).toEqual({
      from: "2026-01-01",
      to: "2026-07-25",
    });
  });

  it("supports single-day custom selection", () => {
    expect(
      resolvePeriodRange("custom", "2026-07-18", undefined, new Date(), "single")
    ).toEqual({ from: "2026-07-18", to: "2026-07-18" });
  });

  it("supports custom month selection", () => {
    const now = new Date("2026-07-25T03:00:00.000Z");
    expect(
      resolvePeriodRange(
        "custom",
        undefined,
        undefined,
        now,
        "month",
        "2026-06"
      )
    ).toEqual({ from: "2026-06-01", to: "2026-06-30" });
    expect(
      resolvePeriodRange(
        "custom",
        undefined,
        undefined,
        now,
        "month",
        "2026-07"
      )
    ).toEqual({ from: "2026-07-01", to: "2026-07-25" });
    expect(monthRange("2026-02", now)).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
  });

  it("swaps inverted custom ranges", () => {
    expect(
      resolvePeriodRange("custom", "2026-07-20", "2026-07-10")
    ).toEqual({ from: "2026-07-10", to: "2026-07-20" });
  });

  it("uses daily breakdown within one month, monthly across months", () => {
    expect(preferDailyBreakdown("2026-07-01", "2026-07-25")).toBe(true);
    expect(preferDailyBreakdown("2026-01-01", "2026-07-25")).toBe(false);
    expect(preferDailyTrend("2026-07-01", "2026-07-25")).toBe(true);
  });

  it("computes Bangkok today across UTC day boundary", () => {
    // 2026-07-24 20:00 UTC = 2026-07-25 03:00 Bangkok
    const lateUtc = new Date("2026-07-24T20:00:00.000Z");
    expect(bangkokTodayIso(lateUtc)).toBe("2026-07-25");
  });

  it("counts inclusive days in a range", () => {
    expect(inclusiveDayCount("2026-07-01", "2026-07-01")).toBe(1);
    expect(inclusiveDayCount("2026-07-01", "2026-07-25")).toBe(25);
  });

  it("resolves last year as the previous Bangkok calendar year", () => {
    // 2026-12-31 18:00 UTC = 2027-01-01 01:00 Bangkok
    const newYearBangkok = new Date("2026-12-31T18:00:00.000Z");
    expect(bangkokTodayIso(newYearBangkok)).toBe("2027-01-01");
    expect(lastCalendarYearRange(newYearBangkok)).toEqual({
      from: "2026-01-01",
      to: "2026-12-31",
    });
    expect(
      resolvePeriodRange("lastYear", undefined, undefined, newYearBangkok)
    ).toEqual({
      from: "2026-01-01",
      to: "2026-12-31",
    });
  });

  it("resolves custom year with current year capped at today", () => {
    const now = new Date("2026-07-25T03:00:00.000Z");
    expect(
      resolvePeriodRange(
        "custom",
        undefined,
        undefined,
        now,
        "year",
        undefined,
        2026
      )
    ).toEqual({ from: "2026-01-01", to: "2026-07-25" });
    expect(
      resolvePeriodRange(
        "custom",
        undefined,
        undefined,
        now,
        "year",
        undefined,
        2025
      )
    ).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(bangkokYearOptions(now)).toEqual([2026, 2025, 2024, 2023]);
  });

  it("detects full calendar years including leap years", () => {
    expect(isFullCalendarYearRange("2024-01-01", "2024-12-31")).toBe(true);
    expect(isFullCalendarYearRange("2025-01-01", "2025-12-31")).toBe(true);
    expect(isFullCalendarYearRange("2024-01-01", "2024-12-30")).toBe(false);
    expect(monthRange("2024-02", new Date("2026-07-25T03:00:00.000Z"))).toEqual({
      from: "2024-02-01",
      to: "2024-02-29",
    });
  });
});
