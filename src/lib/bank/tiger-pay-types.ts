export type TigerPayTransaction = {
  tiger_payment_id: number;
  payment_no: string;
  payment_type: string;
  status: string;
  amount: string | number | null;
  total_pay: string | number | null;
  change_amount: string | number | null;
  ref_no_1: string | null;
  ref_no_2: string | null;
  note: string | null;
  remark: string | null;
  shop_code: string | null;
  shop_name: string | null;
  branch_name: string | null;
  tiger_created_at: string | null;
  tiger_updated_at: string | null;
  first_received_at: string;
  last_received_at: string;
  last_event_id: string | null;
  payload: unknown;
};

export type TigerPayWebhookEvent = {
  id: string;
  event_key: string;
  body_sha256: string;
  tiger_payment_id: number;
  payment_no: string | null;
  payment_type: string;
  payment_status: string;
  tiger_updated_at: string | null;
  received_at: string;
  payload: unknown;
  processing_error: string | null;
};

export type TigerPayStatusGroup =
  | "all"
  | "successful"
  | "pending"
  | "cancelled"
  | "other";

export type TigerPayPaymentTypeFilter =
  | "all"
  | "cash"
  | "promptpay"
  | "qr"
  | "other";

export type TigerPaySortField =
  | "last_received_at"
  | "tiger_updated_at"
  | "amount"
  | "total_pay"
  | "payment_no"
  | "status";

export type TigerPayTransactionQuery = {
  page?: number;
  pageSize?: number;
  search?: string;
  paymentType?: TigerPayPaymentTypeFilter;
  statusGroup?: TigerPayStatusGroup;
  from?: string;
  to?: string;
  sortBy?: TigerPaySortField;
  sortDir?: "asc" | "desc";
};

export type TigerPaySummary = {
  totalTransactions: number;
  successful: number;
  pending: number;
  cancelled: number;
  totalPaid: number;
};

export const TIGER_PAY_TRANSACTION_COLUMNS = [
  "tiger_payment_id",
  "payment_no",
  "payment_type",
  "status",
  "amount",
  "total_pay",
  "change_amount",
  "ref_no_1",
  "ref_no_2",
  "note",
  "remark",
  "shop_code",
  "shop_name",
  "branch_name",
  "tiger_created_at",
  "tiger_updated_at",
  "first_received_at",
  "last_received_at",
  "last_event_id",
  "payload",
].join(",");

export const TIGER_PAY_LIST_COLUMNS = [
  "tiger_payment_id",
  "payment_no",
  "payment_type",
  "status",
  "amount",
  "total_pay",
  "change_amount",
  "ref_no_1",
  "ref_no_2",
  "note",
  "remark",
  "shop_code",
  "shop_name",
  "branch_name",
  "tiger_created_at",
  "tiger_updated_at",
  "first_received_at",
  "last_received_at",
  "last_event_id",
].join(",");

export const TIGER_PAY_EVENT_COLUMNS = [
  "id",
  "event_key",
  "body_sha256",
  "tiger_payment_id",
  "payment_no",
  "payment_type",
  "payment_status",
  "tiger_updated_at",
  "received_at",
  "payload",
  "processing_error",
].join(",");

export const PENDING_STATUSES = [
  "pending",
  "pendingapproval",
  "change",
] as const;

export const KNOWN_STATUSES = [
  "success",
  "pending",
  "pendingapproval",
  "change",
  "cancel",
] as const;

export const KNOWN_PAYMENT_TYPES = ["cash", "promptpay", "qr"] as const;

export const TIGER_PAY_EXTERNAL_TRANSFER_CATEGORIES = ["external", "tr_qr"] as const;
export type TigerPayExternalTransferCategory =
  (typeof TIGER_PAY_EXTERNAL_TRANSFER_CATEGORIES)[number];
export type TigerPayExternalTransferCategoryFilter =
  | "all"
  | TigerPayExternalTransferCategory;

/** Companion โอนนอกระบบ: bill paid by bank transfer outside Tiger box / cloud QR. */
export type TigerPayExternalTransfer = {
  id: string;
  pos_bill_id: string;
  pos_bill_number: string;
  bill_amount: string | number | null;
  slip_amount: string | number | null;
  amount_match: boolean;
  amount_diff: string | number | null;
  ai_status: string;
  ai_confidence: string | null;
  ai_transfer_date: string | null;
  ai_reference: string | null;
  ai_warnings: unknown;
  slip_path: string | null;
  note: string | null;
  status: string;
  submitted_by: string | null;
  submitted_by_name: string | null;
  created_at: string;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
  /** Missing before the tr_qr migration; treat as "external". */
  category?: TigerPayExternalTransferCategory | null;
  tr_qr_id?: string | null;
};

/** tiger_pay.tr_transfer_qr: K SHOP QR issued for a TR bill. */
export type TigerPayTrTransferQr = {
  id: string;
  pos_bill_id: string | null;
  pos_bill_number: string | null;
  amount: string | number | null;
  status: "pending" | "paid" | "cancelled";
  external_transfer_id?: string | null;
  submitted_by?: string | null;
  submitted_by_name: string | null;
  created_at: string | null;
};

export const TIGER_PAY_EXTERNAL_TRANSFER_COLUMNS = [
  "id",
  "pos_bill_id",
  "pos_bill_number",
  "bill_amount",
  "slip_amount",
  "amount_match",
  "amount_diff",
  "ai_status",
  "ai_confidence",
  "ai_transfer_date",
  "ai_reference",
  "ai_warnings",
  "slip_path",
  "note",
  "status",
  "submitted_by",
  "submitted_by_name",
  "created_at",
  "cancelled_at",
  "cancelled_by_name",
  "cancel_reason",
].join(",");

export const TIGER_PAY_EXTERNAL_TRANSFER_CATEGORY_COLUMNS = "category,tr_qr_id";

export const TIGER_PAY_TR_TRANSFER_QR_COLUMNS =
  "id,pos_bill_id,pos_bill_number,amount,status,external_transfer_id,submitted_by,submitted_by_name,created_at";

export type TigerPayExternalTransferQuery = {
  page?: number;
  pageSize?: number;
  search?: string;
  /** Inclusive Bangkok business days, YYYY-MM-DD. */
  fromDay?: string;
  toDay?: string;
  flaggedOnly?: boolean;
  category?: TigerPayExternalTransferCategoryFilter;
  includeCancelled?: boolean;
};
