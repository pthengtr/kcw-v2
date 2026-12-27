import { describe, expect, it } from "vitest";

import {
  TICKET_LIST_FILTERS,
  TICKET_PAGE_SIZE,
  effectiveTicketFilter,
  matchesTicketListFilter,
  statusesForTicketFilter,
  ticketPageCount,
  titleSearchPattern,
} from "./list-filters";
import type { SupportTicketStatus } from "./types";

describe("TICKET_LIST_FILTERS", () => {
  it("omits ยังไม่ปิด so it does not overlap รอตรวจ", () => {
    expect(TICKET_LIST_FILTERS.map((f) => f.value)).toEqual([
      "running",
      "waiting",
      "done",
      "all",
    ]);
    expect(TICKET_LIST_FILTERS.map((f) => f.label)).toEqual([
      "กำลังทำ",
      "รอตรวจ",
      "ปิดแล้ว",
      "ทั้งหมด",
    ]);
  });
});

describe("matchesTicketListFilter", () => {
  const statuses: SupportTicketStatus[] = [
    "pending",
    "running",
    "waiting",
    "done",
    "failed",
  ];

  it("defaults open to every non-done status", () => {
    expect(statuses.filter((s) => matchesTicketListFilter(s, "open"))).toEqual([
      "pending",
      "running",
      "waiting",
      "failed",
    ]);
  });

  it("maps กำลังทำ to pending + running", () => {
    expect(
      statuses.filter((s) => matchesTicketListFilter(s, "running"))
    ).toEqual(["pending", "running"]);
  });

  it("maps รอตรวจ / ปิดแล้ว / ทั้งหมด", () => {
    expect(matchesTicketListFilter("waiting", "waiting")).toBe(true);
    expect(matchesTicketListFilter("done", "done")).toBe(true);
    expect(statuses.every((s) => matchesTicketListFilter(s, "all"))).toBe(true);
  });
});

describe("statusesForTicketFilter", () => {
  it("lists the statuses the server query should match", () => {
    expect(statusesForTicketFilter("open")).toEqual([
      "pending",
      "running",
      "waiting",
      "failed",
    ]);
    expect(statusesForTicketFilter("running")).toEqual(["pending", "running"]);
    expect(statusesForTicketFilter("all")).toHaveLength(5);
  });
});

describe("effectiveTicketFilter", () => {
  it("searches closed tickets too when no chip is active", () => {
    expect(effectiveTicketFilter("open", "สต็อก")).toBe("all");
    expect(effectiveTicketFilter("open", "  ")).toBe("open");
  });

  it("keeps a chip the user picked while searching", () => {
    expect(effectiveTicketFilter("waiting", "สต็อก")).toBe("waiting");
  });
});

describe("titleSearchPattern", () => {
  it("wraps the trimmed query as a substring match", () => {
    expect(titleSearchPattern("  สต็อก ")).toBe("%สต็อก%");
  });

  it("escapes LIKE wildcards", () => {
    expect(titleSearchPattern("50%_a\\b")).toBe("%50\\%\\_a\\\\b%");
    expect(titleSearchPattern("a*b")).toBe("%a_b%");
  });
});

describe("ticketPageCount", () => {
  it("pages by 10 and never drops below one page", () => {
    expect(TICKET_PAGE_SIZE).toBe(10);
    expect(ticketPageCount(0)).toBe(1);
    expect(ticketPageCount(10)).toBe(1);
    expect(ticketPageCount(345)).toBe(35);
  });
});
