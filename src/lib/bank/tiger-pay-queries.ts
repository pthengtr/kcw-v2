import type { SupabaseClient } from "@supabase/supabase-js";

import {
  bangkokMonthWindow,
  mapCashSnapshot,
  mapDailyClose,
  mergeKbankQrMonthPaid,
  type TigerPayCashSnapshot,
  type TigerPayDailyClose,
  type TigerPayExternalTransferRow,
  type TigerPayKbankQrMonth,
  type TigerPayWithdrawRow,
} from "@/lib/bank/tiger-pay-daily";
import { externalTransferCategory, isNumericSearch } from "@/lib/bank/tiger-pay-format";
import {
  KNOWN_PAYMENT_TYPES,
  KNOWN_STATUSES,
  PENDING_STATUSES,
  TIGER_PAY_EVENT_COLUMNS,
  TIGER_PAY_EXTERNAL_TRANSFER_CATEGORY_COLUMNS,
  TIGER_PAY_EXTERNAL_TRANSFER_COLUMNS,
  TIGER_PAY_TR_TRANSFER_QR_COLUMNS,
  type TigerPayTrTransferQr,
  TIGER_PAY_LIST_COLUMNS,
  TIGER_PAY_TRANSACTION_COLUMNS,
  type TigerPayExternalTransfer,
  type TigerPayExternalTransferQuery,
  type TigerPaySortField,
  type TigerPayStatusGroup,
  type TigerPaySummary,
  type TigerPayTransaction,
  type TigerPayTransactionQuery,
  type TigerPayWebhookEvent,
} from "@/lib/bank/tiger-pay-types";

type QueryResult<T> = {
  rows: T[];
  count: number | null;
  page: number;
  pageSize: number;
};

type ListRow = Omit<TigerPayTransaction, "payload">;

const SORTABLE = new Set<TigerPaySortField>([
  "last_received_at",
  "tiger_updated_at",
  "amount",
  "total_pay",
  "payment_no",
  "status",
]);

function tigerPay(supabase: SupabaseClient) {
  return supabase.schema("tiger_pay");
}

// Supabase PostgrestFilterBuilder is loosely typed across custom schemas.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildTransactionFilters(query: any, input: Pick<
    TigerPayTransactionQuery,
    "search" | "paymentType" | "statusGroup" | "from" | "to"
  >) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let next: any = query;

  const term = input.search?.trim();
  if (term) {
    const escaped = term.replace(/,/g, " ");
    const pattern = `%${escaped}%`;
    const parts = [
      `payment_no.ilike.${pattern}`,
      `shop_code.ilike.${pattern}`,
      `shop_name.ilike.${pattern}`,
      `branch_name.ilike.${pattern}`,
      `ref_no_1.ilike.${pattern}`,
      `ref_no_2.ilike.${pattern}`,
    ];
    if (isNumericSearch(term)) {
      parts.push(`tiger_payment_id.eq.${term}`);
    }
    next = next.or(parts.join(","));
  }

  const paymentType = input.paymentType ?? "all";
  if (paymentType === "other") {
    next = next.not(
      "payment_type",
      "in",
      `(${KNOWN_PAYMENT_TYPES.join(",")})`
    );
  } else if (paymentType !== "all") {
    next = next.eq("payment_type", paymentType);
  }

  const statusGroup = input.statusGroup ?? "all";
  if (statusGroup === "successful") {
    next = next.eq("status", "success");
  } else if (statusGroup === "pending") {
    next = next.in("status", [...PENDING_STATUSES]);
  } else if (statusGroup === "cancelled") {
    next = next.eq("status", "cancel");
  } else if (statusGroup === "other") {
    next = next.not("status", "in", `(${KNOWN_STATUSES.join(",")})`);
  }

  if (input.from) next = next.gte("last_received_at", input.from);
  if (input.to) next = next.lte("last_received_at", input.to);

  return next;
}

export async function getTigerPayTransactions(
  supabase: SupabaseClient,
  input: TigerPayTransactionQuery = {}
): Promise<QueryResult<ListRow>> {
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, input.pageSize ?? 50));
  const offset = (page - 1) * pageSize;
  const sortBy = SORTABLE.has(input.sortBy as TigerPaySortField)
    ? (input.sortBy as TigerPaySortField)
    : "last_received_at";
  const ascending = input.sortDir === "asc";

  const filtered = buildTransactionFilters(
    tigerPay(supabase)
      .from("payment_transaction")
      .select(TIGER_PAY_LIST_COLUMNS, { count: "exact" }),
    input
  );

  const { data, error, count } = await filtered
    .order(sortBy, { ascending })
    .range(offset, offset + pageSize - 1);

  if (error) {
    throw new Error(error.message);
  }

  return {
    rows: ((data ?? []) as unknown) as ListRow[],
    count: count ?? null,
    page,
    pageSize,
  };
}

export async function getTigerPayTransactionById(
  supabase: SupabaseClient,
  tigerPaymentId: number
): Promise<TigerPayTransaction | null> {
  const { data, error } = await tigerPay(supabase)
    .from("payment_transaction")
    .select(TIGER_PAY_TRANSACTION_COLUMNS)
    .eq("tiger_payment_id", tigerPaymentId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return ((data as unknown) as TigerPayTransaction | null) ?? null;
}

export async function getTigerPayWebhookEvents(
  supabase: SupabaseClient,
  tigerPaymentId: number
): Promise<TigerPayWebhookEvent[]> {
  const { data, error } = await tigerPay(supabase)
    .from("webhook_event")
    .select(TIGER_PAY_EVENT_COLUMNS)
    .eq("tiger_payment_id", tigerPaymentId)
    .order("received_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as unknown) as TigerPayWebhookEvent[];
}

async function countWithStatus(
  supabase: SupabaseClient,
  input: Omit<
    TigerPayTransactionQuery,
    "page" | "pageSize" | "sortBy" | "sortDir" | "statusGroup"
  >,
  statusGroup: TigerPayStatusGroup
): Promise<number> {
  const filtered = buildTransactionFilters(
    tigerPay(supabase)
      .from("payment_transaction")
      .select("tiger_payment_id", { count: "exact", head: true }),
    { ...input, statusGroup }
  );
  const { count, error } = await filtered;
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function getTigerPaySummary(
  supabase: SupabaseClient,
  input: Omit<
    TigerPayTransactionQuery,
    "page" | "pageSize" | "sortBy" | "sortDir"
  > = {}
): Promise<TigerPaySummary> {
  const filterInput = {
    search: input.search,
    paymentType: input.paymentType,
    from: input.from,
    to: input.to,
  };

  const [totalTransactions, successful, pending, cancelled] = await Promise.all(
    [
      countWithStatus(supabase, filterInput, input.statusGroup ?? "all"),
      countWithStatus(supabase, filterInput, "successful"),
      countWithStatus(supabase, filterInput, "pending"),
      countWithStatus(supabase, filterInput, "cancelled"),
    ]
  );

  // Sum total_pay only for successful rows that still match active filters.
  const paidQuery = buildTransactionFilters(
    tigerPay(supabase)
      .from("payment_transaction")
      .select("total_pay"),
    { ...filterInput, statusGroup: "successful" }
  );
  const { data, error } = await paidQuery;
  if (error) throw new Error(error.message);

  let totalPaid = 0;
  for (const row of data ?? []) {
    const paid = Number((row as { total_pay: string | number | null }).total_pay);
    if (Number.isFinite(paid)) totalPaid += paid;
  }

  return {
    totalTransactions,
    successful,
    pending,
    cancelled,
    totalPaid,
  };
}

export async function getTigerPayTransactionsForWindow(
  supabase: SupabaseClient,
  input: { fromIso: string; toIso: string; shopCode?: string }
): Promise<TigerPayTransaction[]> {
  let query = tigerPay(supabase)
    .from("payment_transaction")
    .select(TIGER_PAY_TRANSACTION_COLUMNS)
    .gte("last_received_at", input.fromIso)
    .lt("last_received_at", input.toIso)
    .order("last_received_at", { ascending: true })
    .limit(2000);

  if (input.shopCode) {
    query = query.eq("shop_code", input.shopCode);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown) as TigerPayTransaction[];
}

export async function getTigerPayAttemptsForWindow(
  supabase: SupabaseClient,
  input: { fromIso: string; toIso: string }
): Promise<
  Array<{
    tiger_payment_id: number | null;
    pos_bill_id: string | null;
    pos_bill_number: string | null;
    submitted_by_name: string | null;
    created_at: string | null;
    amount: number | string | null;
  }>
> {
  const { data, error } = await tigerPay(supabase)
    .from("payment_attempt")
    .select(
      "tiger_payment_id,pos_bill_id,pos_bill_number,submitted_by_name,created_at,amount"
    )
    .gte("created_at", input.fromIso)
    .lt("created_at", input.toIso)
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{
    tiger_payment_id: number | null;
    pos_bill_id: string | null;
    pos_bill_number: string | null;
    submitted_by_name: string | null;
    created_at: string | null;
    amount: number | string | null;
  }>;
}

export async function getTigerPayCloudQrForWindow(
  supabase: SupabaseClient,
  input: { fromIso: string; toIso: string }
): Promise<
  Array<{
    id: string | null;
    pos_bill_number: string | null;
    amount: number | string | null;
    paid_amount: number | string | null;
    status: string | null;
    ref1: string | null;
    ref2: string | null;
    submitted_by_name: string | null;
    created_at: string | null;
    paid_at: string | null;
  }>
> {
  const columns =
    "id,pos_bill_number,amount,paid_amount,status,ref1,ref2,submitted_by_name,created_at,paid_at";
  const [created, paid] = await Promise.all([
    tigerPay(supabase)
      .from("cloud_qr_payment")
      .select(columns)
      .eq("status", "C")
      .gte("created_at", input.fromIso)
      .lt("created_at", input.toIso)
      .limit(500),
    tigerPay(supabase)
      .from("cloud_qr_payment")
      .select(columns)
      .eq("status", "C")
      .not("paid_at", "is", null)
      .gte("paid_at", input.fromIso)
      .lt("paid_at", input.toIso)
      .limit(500),
  ]);
  if (created.error) throw new Error(created.error.message);
  if (paid.error) throw new Error(paid.error.message);
  const byId = new Map<string, (typeof created.data)[number]>();
  for (const row of [...(created.data ?? []), ...(paid.data ?? [])]) {
    const id = (row as { id?: string | null }).id;
    if (id) byId.set(id, row);
  }
  return [...byId.values()] as Array<{
    id: string | null;
    pos_bill_number: string | null;
    amount: number | string | null;
    paid_amount: number | string | null;
    status: string | null;
    ref1: string | null;
    ref2: string | null;
    submitted_by_name: string | null;
    created_at: string | null;
    paid_at: string | null;
  }>;
}

export async function getTigerPayVouchersForWindow(
  supabase: SupabaseClient,
  input: { fromIso: string; toIso: string }
): Promise<
  Array<{
    id: string | null;
    pos_bill_id: string | null;
    pos_bill_number: string | null;
    voucher_num: string | null;
    amount: number | string | null;
    status: string | null;
    raw_status: string | null;
    raw_last_show: unknown;
    submitted_by_name: string | null;
    created_at: string | null;
    updated_at: string | null;
  }>
> {
  const columns =
    "id,pos_bill_id,pos_bill_number,voucher_num,amount,status,raw_status,raw_last_show,submitted_by_name,created_at,updated_at";
  const [created, updated] = await Promise.all([
    tigerPay(supabase)
      .from("voucher_attempt")
      .select(columns)
      .gte("created_at", input.fromIso)
      .lt("created_at", input.toIso)
      .limit(200),
    tigerPay(supabase)
      .from("voucher_attempt")
      .select(columns)
      .gte("updated_at", input.fromIso)
      .lt("updated_at", input.toIso)
      .limit(200),
  ]);
  if (created.error) throw new Error(created.error.message);
  if (updated.error) throw new Error(updated.error.message);
  const byId = new Map<string, (typeof created.data)[number]>();
  for (const row of [...(created.data ?? []), ...(updated.data ?? [])]) {
    const id = (row as { id?: string | null }).id;
    if (id) byId.set(id, row);
  }
  const data = [...byId.values()];
  return data as Array<{
    id: string | null;
    pos_bill_id: string | null;
    pos_bill_number: string | null;
    voucher_num: string | null;
    amount: number | string | null;
    status: string | null;
    raw_status: string | null;
    raw_last_show: unknown;
    submitted_by_name: string | null;
    created_at: string | null;
    updated_at: string | null;
  }>;
}

export async function getExpenseCashRequestsForAttempts(
  supabase: SupabaseClient,
  attemptIds: string[]
): Promise<
  Array<{
    id: string;
    short_code: number | null;
    reason: string | null;
    extra_reason: string | null;
    requester_name: string | null;
    amount: number | string | null;
    status: string | null;
    reviewed_by_name: string | null;
    voucher_attempt_id: string | null;
    updated_at: string | null;
    created_at: string | null;
  }>
> {
  const ids = [...new Set(attemptIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from("expense_cash_request")
    .select(
      "id,short_code,reason,extra_reason,requester_name,amount,status,reviewed_by_name,voucher_attempt_id,updated_at,created_at"
    )
    .in("voucher_attempt_id", ids)
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{
    id: string;
    short_code: number | null;
    reason: string | null;
    extra_reason: string | null;
    requester_name: string | null;
    amount: number | string | null;
    status: string | null;
    reviewed_by_name: string | null;
    voucher_attempt_id: string | null;
    updated_at: string | null;
    created_at: string | null;
  }>;
}

export async function getExpenseCashReturnsForWindow(
  supabase: SupabaseClient,
  input: { fromIso: string; toIso: string }
): Promise<
  Array<{
    id: string;
    short_code: number | null;
    amount: number | string | null;
    status: string | null;
    source_request_id: string | null;
    request_short_code: number | null;
    request_reason: string | null;
    tiger_payment_id: number | null;
    tiger_payment_no: string | null;
    returned_at: string | null;
    created_at: string | null;
    returner_name: string | null;
  }>
> {
  const columns =
    "id,short_code,amount,status,source_request_id,tiger_payment_id,tiger_payment_no,returned_at,created_at,returner_name";
  const [returned, created] = await Promise.all([
    supabase
      .from("expense_cash_return")
      .select(columns)
      .eq("status", "returned")
      .not("returned_at", "is", null)
      .gte("returned_at", input.fromIso)
      .lt("returned_at", input.toIso)
      .limit(500),
    supabase
      .from("expense_cash_return")
      .select(columns)
      .eq("status", "returned")
      .gte("created_at", input.fromIso)
      .lt("created_at", input.toIso)
      .limit(500),
  ]);
  if (returned.error) throw new Error(returned.error.message);
  if (created.error) throw new Error(created.error.message);

  type ReturnRow = {
    id: string;
    short_code: number | null;
    amount: number | string | null;
    status: string | null;
    source_request_id: string | null;
    tiger_payment_id: number | null;
    tiger_payment_no: string | null;
    returned_at: string | null;
    created_at: string | null;
    returner_name: string | null;
  };
  const byId = new Map<string, ReturnRow>();
  for (const row of [...(returned.data ?? []), ...(created.data ?? [])]) {
    const typed = row as ReturnRow;
    if (typed.id) byId.set(typed.id, typed);
  }
  const rows = [...byId.values()];
  const requestIds = [
    ...new Set(
      rows
        .map((row) => (row.source_request_id ?? "").trim())
        .filter(Boolean)
    ),
  ];
  const requestById = new Map<
    string,
    { short_code: number | null; reason: string | null }
  >();
  if (requestIds.length > 0) {
    const { data: requests, error: requestError } = await supabase
      .from("expense_cash_request")
      .select("id,short_code,reason")
      .in("id", requestIds)
      .limit(500);
    if (requestError) throw new Error(requestError.message);
    for (const request of requests ?? []) {
      const typed = request as {
        id: string;
        short_code: number | null;
        reason: string | null;
      };
      if (!typed.id) continue;
      requestById.set(typed.id, {
        short_code: typed.short_code ?? null,
        reason: typed.reason ?? null,
      });
    }
  }

  return rows.map((row) => {
    const request = row.source_request_id
      ? requestById.get(row.source_request_id)
      : undefined;
    return {
      ...row,
      request_short_code: request?.short_code ?? null,
      request_reason: request?.reason ?? null,
    };
  });
}

export async function getLatestCashSnapshot(
  supabase: SupabaseClient,
  shopCode: string
): Promise<TigerPayCashSnapshot | null> {
  const { data, error } = await tigerPay(supabase)
    .from("cash_snapshot")
    .select(
      "id,captured_at,biz_day,trigger,change_ready,change_level,change_reasons,items,total_baht,cash_box_items,cash_box_total_baht,shop_code"
    )
    .eq("shop_code", shopCode)
    .order("captured_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return mapCashSnapshot(data);
}

export async function getDailyClose(
  supabase: SupabaseClient,
  input: { date: string; shopCode: string }
): Promise<TigerPayDailyClose | null> {
  const { data, error } = await tigerPay(supabase)
    .from("daily_close")
    .select(
      "biz_day,shop_code,closed_at,trigger,opening_snapshot_id,closing_snapshot_id,report,locked"
    )
    .eq("biz_day", input.date)
    .eq("shop_code", input.shopCode)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return mapDailyClose(data);
}

export async function insertCashCommand(
  supabase: SupabaseClient,
  input: {
    command: "refresh" | "close";
    shopCode: string;
    date?: string;
    requestedBy?: string | null;
  }
) {
  const { data, error } = await tigerPay(supabase)
    .from("cash_command")
    .insert({
      command: input.command,
      shop_code: input.shopCode,
      biz_day: input.date ?? null,
      requested_by: input.requestedBy ?? null,
    })
    .select("id,command,status,requested_at,error,snapshot_id")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function getCashCommand(
  supabase: SupabaseClient,
  id: string
) {
  const { data, error } = await tigerPay(supabase)
    .from("cash_command")
    .select("id,command,status,requested_at,started_at,finished_at,error,snapshot_id")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

const KBANK_QR_PAGE = 1000;

type KbankQrTigerQueryRow = {
  total_pay: string | number | null;
  amount: string | number | null;
  payment_no: string | null;
  ref_no_1: string | null;
  ref_no_2: string | null;
};

type KbankQrCloudQueryRow = {
  paid_amount: string | number | null;
  amount: string | number | null;
  ref1: string | null;
  ref2: string | null;
};

async function listKbankQrTigerRowsForMonth(
  supabase: SupabaseClient,
  input: { shopCode: string; fromIso: string; toIso: string }
): Promise<KbankQrTigerQueryRow[]> {
  const rows: KbankQrTigerQueryRow[] = [];
  for (let page = 0; page < 20; page += 1) {
    const from = page * KBANK_QR_PAGE;
    const { data, error } = await tigerPay(supabase)
      .from("payment_transaction")
      .select("total_pay,amount,payment_no,ref_no_1,ref_no_2")
      .eq("shop_code", input.shopCode)
      .eq("payment_type", "qr")
      .eq("status", "success")
      .gte("tiger_created_at", input.fromIso)
      .lt("tiger_created_at", input.toIso)
      .order("tiger_payment_id", { ascending: true })
      .range(from, from + KBANK_QR_PAGE - 1);
    if (error) throw new Error(error.message);
    const batch = (data ?? []) as KbankQrTigerQueryRow[];
    rows.push(...batch);
    if (batch.length < KBANK_QR_PAGE) break;
  }
  return rows;
}

/**
 * Successful BackOffice cloud QR rows settled in the Bangkok month window.
 * Uses paid_at (actual settlement), status C only — cancelled / failed omitted.
 */
async function listKbankQrCloudRowsForMonth(
  supabase: SupabaseClient,
  input: { fromIso: string; toIso: string }
): Promise<KbankQrCloudQueryRow[]> {
  const rows: KbankQrCloudQueryRow[] = [];
  for (let page = 0; page < 20; page += 1) {
    const from = page * KBANK_QR_PAGE;
    const { data, error } = await tigerPay(supabase)
      .from("cloud_qr_payment")
      .select("paid_amount,amount,ref1,ref2")
      .eq("status", "C")
      .not("paid_at", "is", null)
      .gte("paid_at", input.fromIso)
      .lt("paid_at", input.toIso)
      .order("paid_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + KBANK_QR_PAGE - 1);
    if (error) throw new Error(error.message);
    const batch = (data ?? []) as KbankQrCloudQueryRow[];
    rows.push(...batch);
    if (batch.length < KBANK_QR_PAGE) break;
  }
  return rows;
}

/**
 * Successful KBANK QR settlements in the Bangkok month of `date`.
 * Includes Tiger box `qr` (paymentGateway KBANK) and BackOffice
 * `cloud_qr_payment`, deduped by ref so the bank API limit check is accurate.
 */
export async function getTigerPayKbankQrMonthSum(
  supabase: SupabaseClient,
  input: { date: string; shopCode: string }
): Promise<TigerPayKbankQrMonth> {
  const window = bangkokMonthWindow(input.date);
  const [tigerRows, cloudRows] = await Promise.all([
    listKbankQrTigerRowsForMonth(supabase, {
      shopCode: input.shopCode,
      fromIso: window.fromIso,
      toIso: window.toIso,
    }),
    listKbankQrCloudRowsForMonth(supabase, {
      fromIso: window.fromIso,
      toIso: window.toIso,
    }),
  ]);

  return {
    yearMonth: window.yearMonth,
    ...mergeKbankQrMonthPaid({ tigerRows, cloudRows }),
  };
}

export async function getTigerPayWithdrawalsForWindow(
  supabase: SupabaseClient,
  input: { fromIso: string; toIso: string; shopCode?: string }
): Promise<TigerPayWithdrawRow[]> {
  let query = tigerPay(supabase)
    .from("cash_withdraw")
    .select(
      "tiger_transaction_id,transaction_no,amount,status,ref_no,note,submitted_by_name,tiger_created_at,payload"
    )
    .eq("status", "success")
    .gte("tiger_created_at", input.fromIso)
    .lt("tiger_created_at", input.toIso)
    .order("tiger_created_at", { ascending: true })
    .limit(1000);
  if (input.shopCode) query = query.eq("shop_code", input.shopCode);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown) as TigerPayWithdrawRow[];
}

type PostgrestErrorLike = { code?: string; message?: string };

/** Pre-migration schema: external_transfer has no category / tr_qr_id yet. */
function isMissingCategoryColumn(error: PostgrestErrorLike | null): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  if (!/category|tr_qr_id/i.test(message)) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    /does not exist|could not find/i.test(message)
  );
}

function isMissingTrQrTable(error: PostgrestErrorLike): boolean {
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const message = error.message ?? "";
  return (
    /tr_transfer_qr/i.test(message) &&
    /does not exist|could not find the table/i.test(message) &&
    error.code !== "42703"
  );
}

const EXTERNAL_TRANSFER_WINDOW_COLUMNS =
  "id,pos_bill_number,bill_amount,slip_amount,amount_match,ai_status,slip_path,status,submitted_by_name,created_at";

export async function getTigerPayExternalTransfersForWindow(
  supabase: SupabaseClient,
  input: { fromIso: string; toIso: string }
): Promise<TigerPayExternalTransferRow[]> {
  const run = (columns: string) =>
    tigerPay(supabase)
      .from("external_transfer")
      .select(columns)
      .eq("status", "recorded")
      .gte("created_at", input.fromIso)
      .lt("created_at", input.toIso)
      .order("created_at", { ascending: false })
      .limit(1000);
  let { data, error } = await run(
    `${EXTERNAL_TRANSFER_WINDOW_COLUMNS},${TIGER_PAY_EXTERNAL_TRANSFER_CATEGORY_COLUMNS}`
  );
  if (isMissingCategoryColumn(error)) {
    ({ data, error } = await run(EXTERNAL_TRANSFER_WINDOW_COLUMNS));
  }
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown) as TigerPayExternalTransferRow[];
}

/** Pending TR K SHOP QRs created in the window. [] before the migration. */
export async function getTigerPayPendingTrQrForWindow(
  supabase: SupabaseClient,
  input: { fromIso: string; toIso: string }
): Promise<TigerPayTrTransferQr[]> {
  const { data, error } = await tigerPay(supabase)
    .from("tr_transfer_qr")
    .select(TIGER_PAY_TR_TRANSFER_QR_COLUMNS)
    .eq("status", "pending")
    .gte("created_at", input.fromIso)
    .lt("created_at", input.toIso)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) {
    if (isMissingTrQrTable(error)) return [];
    throw new Error(error.message);
  }
  return ((data ?? []) as unknown) as TigerPayTrTransferQr[];
}

function bangkokDayStartIso(day: string): string {
  return `${day}T00:00:00+07:00`;
}

export async function searchTigerPayExternalTransfers(
  supabase: SupabaseClient,
  input: TigerPayExternalTransferQuery = {}
): Promise<QueryResult<TigerPayExternalTransfer>> {
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, input.pageSize ?? 50));
  const offset = (page - 1) * pageSize;
  const category = input.category && input.category !== "all" ? input.category : null;

  const run = (withCategory: boolean) => {
    let query = tigerPay(supabase)
      .from("external_transfer")
      .select(
        withCategory
          ? `${TIGER_PAY_EXTERNAL_TRANSFER_COLUMNS},${TIGER_PAY_EXTERNAL_TRANSFER_CATEGORY_COLUMNS}`
          : TIGER_PAY_EXTERNAL_TRANSFER_COLUMNS,
        { count: "exact" }
      );
    if (withCategory && category) query = query.eq("category", category);

    const term = input.search?.trim();
    if (term) {
      const escaped = term.replace(/[,()]/g, " ");
      const pattern = `%${escaped}%`;
      const parts = [
        `pos_bill_number.ilike.${pattern}`,
        `ai_reference.ilike.${pattern}`,
        `submitted_by_name.ilike.${pattern}`,
        `note.ilike.${pattern}`,
      ];
      const numeric = term.replace(/[,฿\s]/g, "");
      if (numeric !== "" && Number.isFinite(Number(numeric))) {
        parts.push(`bill_amount.eq.${numeric}`, `slip_amount.eq.${numeric}`);
      }
      query = query.or(parts.join(","));
    }
    if (input.fromDay) query = query.gte("created_at", bangkokDayStartIso(input.fromDay));
    if (input.toDay) {
      const next = new Date(`${input.toDay}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      query = query.lt(
        "created_at",
        bangkokDayStartIso(next.toISOString().slice(0, 10))
      );
    }
    if (input.flaggedOnly) {
      query = query.eq("status", "recorded").or("amount_match.eq.false,ai_status.neq.ok");
    } else if (input.includeCancelled === false) {
      query = query.eq("status", "recorded");
    }

    return query
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);
  };

  let { data, error, count } = await run(true);
  if (isMissingCategoryColumn(error)) {
    // Before the migration every row is "external".
    if (category === "tr_qr") return { rows: [], count: 0, page, pageSize };
    ({ data, error, count } = await run(false));
  }
  if (error) throw new Error(error.message);

  return {
    rows: (((data ?? []) as unknown) as TigerPayExternalTransfer[]).map((row) => ({
      ...row,
      category: externalTransferCategory(row.category),
    })),
    count: count ?? null,
    page,
    pageSize,
  };
}
