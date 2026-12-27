import type { SupabaseClient } from "@supabase/supabase-js";

import {
  TICKET_PAGE_SIZE,
  statusesForTicketFilter,
  ticketPageCount,
  titleSearchPattern,
  type TicketListFilter,
} from "./list-filters";
import type { SupportTicketListItem } from "./types";

const LIST_COLUMNS = "id,title,status,kind,target_label,created_at";

/** PostgREST: requested offset is past the last row. */
const RANGE_NOT_SATISFIABLE = "PGRST103";

export type TicketListQuery = {
  userId: string;
  filter: TicketListFilter;
  titleQuery: string;
  page: number;
};

export type TicketListResult = {
  tickets: SupportTicketListItem[];
  total: number;
  page: number;
};

export async function fetchTicketPage(
  supabase: SupabaseClient,
  { userId, filter, titleQuery, page }: TicketListQuery
): Promise<TicketListResult> {
  const buildQuery = (head: boolean) => {
    // "คำขอของฉัน" — always the caller's tickets (admins otherwise see everyone via RLS).
    let query = supabase
      .from("support_tickets")
      .select(LIST_COLUMNS, { count: "exact", head })
      .eq("created_by", userId);
    if (filter !== "all") {
      query = query.in("status", statusesForTicketFilter(filter));
    }
    if (titleQuery.trim()) {
      query = query.ilike("title", titleSearchPattern(titleQuery));
    }
    return query;
  };

  const fetchPage = (pageNumber: number) => {
    const from = (pageNumber - 1) * TICKET_PAGE_SIZE;
    return buildQuery(false)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + TICKET_PAGE_SIZE - 1);
  };

  let currentPage = page;
  let result = await fetchPage(currentPage);

  // The list can shrink under the user (e.g. closing the only ticket on the
  // last page) — fall back to the last page that still exists.
  if (result.error?.code === RANGE_NOT_SATISFIABLE && currentPage > 1) {
    const { count, error } = await buildQuery(true);
    if (error) throw error;
    currentPage = ticketPageCount(count ?? 0);
    result = await fetchPage(currentPage);
  }

  if (result.error) throw result.error;

  return {
    tickets: (result.data ?? []) as SupportTicketListItem[],
    total: result.count ?? 0,
    page: currentPage,
  };
}
