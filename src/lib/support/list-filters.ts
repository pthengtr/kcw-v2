import type { SupportTicketStatus } from "./types";

export const TICKET_LIST_FILTER_VALUES = [
  "open",
  "running",
  "waiting",
  "done",
  "all",
] as const;

export type TicketListFilter = (typeof TICKET_LIST_FILTER_VALUES)[number];

export const TICKET_PAGE_SIZE = 10;

/** Visible chips — default list still uses "open" (non-closed) with no chip. */
export const TICKET_LIST_FILTERS: { value: TicketListFilter; label: string }[] =
  [
    { value: "running", label: "กำลังทำ" },
    { value: "waiting", label: "รอตรวจ" },
    { value: "done", label: "ปิดแล้ว" },
    { value: "all", label: "ทั้งหมด" },
  ];

const ALL_STATUSES: SupportTicketStatus[] = [
  "pending",
  "running",
  "waiting",
  "done",
  "failed",
];

/** Default list view: anything still in flight (not closed). */
export function matchesTicketListFilter(
  status: SupportTicketStatus,
  filter: TicketListFilter
): boolean {
  switch (filter) {
    case "open":
      return status !== "done";
    case "running":
      // รอคิว + กำลังทำ — งานที่ยังไม่ถึงขั้นรอผู้ใช้ตรวจ
      return status === "running" || status === "pending";
    case "waiting":
      return status === "waiting";
    case "done":
      return status === "done";
    case "all":
      return true;
  }
}

export function statusesForTicketFilter(
  filter: TicketListFilter
): SupportTicketStatus[] {
  return ALL_STATUSES.filter((s) => matchesTicketListFilter(s, filter));
}

/**
 * The default "open" view has no visible chip, so a search from it must cover
 * closed tickets too — otherwise old requests look like they do not exist.
 */
export function effectiveTicketFilter(
  filter: TicketListFilter,
  titleQuery: string
): TicketListFilter {
  return filter === "open" && titleQuery.trim() ? "all" : filter;
}

/** Substring pattern for PostgREST ilike; user input never acts as a wildcard. */
export function titleSearchPattern(titleQuery: string): string {
  const escaped = titleQuery
    .trim()
    .replace(/[\\%_]/g, "\\$&")
    // PostgREST rewrites "*" to "%" and has no escape for it; "_" (exactly one
    // character) is the closest match.
    .replace(/\*/g, "_");
  return `%${escaped}%`;
}

export function ticketPageCount(total: number): number {
  return Math.max(1, Math.ceil(total / TICKET_PAGE_SIZE));
}
