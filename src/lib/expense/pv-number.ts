/** Same bill-cycle cutoff as `BILL_CYCLE_DATE` in `@/lib/utils` (day < 11 → prior month). */
export const PV_BILL_CYCLE_DAY = 11;

/** HQ / SYP branch UUIDs used by expense vouchers. */
export const EXPENSE_HQ_BRANCH_UUID = "c93efb5f-07c9-4229-b6b3-568ce1c0a9ab";
export const EXPENSE_SYP_BRANCH_UUID = "4975a5a1-90e6-443a-9921-c6c637f4631c";

/** Permanent PV document number: `PV6911001` (HQ) or `3PV6911001` (SYP). */
export const PV_NUMBER_RE = /^(3)?PV(\d{2})(\d{2})(\d{3})$/;

export type PvNumberParts = {
  branchPrefix: "" | "3";
  buddhistYear2: string;
  month2: string;
  seq: number;
};

export type PvEligibleReceipt = {
  receipt_uuid: string;
  branch_uuid: string;
  payment_uuid: string;
  receipt_date: string | Date;
  receipt_number: string;
  created_at: string | Date;
  doc_type?: string | null;
  pv_number?: string | null;
};

/** SYP prints `3PV…`; HQ prints `PV…`. */
export function pvBranchPrefix(branchUuid: string): "" | "3" {
  return branchUuid === EXPENSE_SYP_BRANCH_UUID ? "3" : "";
}

/**
 * Voucher month from receipt `created_at` (same bill cycle as the voucher UI:
 * day < PV_BILL_CYCLE_DAY → previous calendar month).
 */
export function voucherMonthFromCreatedAt(createdAt: Date | string): {
  year: number;
  month: number; // 0-based
} {
  const d = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(d.getTime())) {
    throw new Error("Invalid created_at for voucher month");
  }
  const year = d.getFullYear();
  const month = d.getMonth();
  const day = d.getDate();
  if (day < PV_BILL_CYCLE_DAY) {
    if (month === 0) return { year: year - 1, month: 11 };
    return { year, month: month - 1 };
  }
  return { year, month };
}

export function formatPvNumber(args: {
  branchUuid: string;
  year: number;
  month: number; // 0-based
  seq: number;
}): string {
  if (!Number.isInteger(args.seq) || args.seq < 1 || args.seq > 999) {
    throw new Error(`PV sequence out of range: ${args.seq}`);
  }
  const yy = String((args.year + 543) % 100).padStart(2, "0");
  const mm = String(args.month + 1).padStart(2, "0");
  return `${pvBranchPrefix(args.branchUuid)}PV${yy}${mm}${String(args.seq).padStart(3, "0")}`;
}

export function parsePvNumber(value: string | null | undefined): PvNumberParts | null {
  const text = String(value ?? "").trim();
  const m = PV_NUMBER_RE.exec(text);
  if (!m) return null;
  return {
    branchPrefix: m[1] === "3" ? "3" : "",
    buddhistYear2: m[2],
    month2: m[3],
    seq: Number(m[4]),
  };
}

export function pvSeriesKey(args: {
  branchUuid: string;
  year: number;
  month: number;
}): string {
  const yy = String((args.year + 543) % 100).padStart(2, "0");
  const mm = String(args.month + 1).padStart(2, "0");
  return `${pvBranchPrefix(args.branchUuid)}PV${yy}${mm}`;
}

function sortKey(receipt: PvEligibleReceipt): string {
  const date =
    receipt.receipt_date instanceof Date
      ? receipt.receipt_date.toISOString()
      : String(receipt.receipt_date);
  return `${date}\0${receipt.receipt_number}\0${receipt.receipt_uuid}`;
}

/**
 * Freeze display-order PV numbers the way the voucher screen used to compute them:
 * skip `voucher_type=skip`, order by receipt_date + receipt_number, sequential per
 * branch + voucher month.
 */
export function assignDisplayOrderPvNumbers(
  receipts: PvEligibleReceipt[],
  skipPaymentUuids: ReadonlySet<string>
): Map<string, string> {
  const bySeries = new Map<string, PvEligibleReceipt[]>();

  for (const receipt of receipts) {
    if (receipt.doc_type === "CREDIT_NOTE") continue;
    if (skipPaymentUuids.has(receipt.payment_uuid)) continue;

    const created =
      receipt.created_at instanceof Date
        ? receipt.created_at
        : new Date(receipt.created_at);
    const { year, month } = voucherMonthFromCreatedAt(created);
    const key = `${receipt.branch_uuid}|${year}|${month}`;
    const list = bySeries.get(key) ?? [];
    list.push(receipt);
    bySeries.set(key, list);
  }

  const out = new Map<string, string>();
  for (const [key, list] of bySeries) {
    const [branchUuid, yearText, monthText] = key.split("|");
    const year = Number(yearText);
    const month = Number(monthText);
    list.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    let seq = 1;
    for (const receipt of list) {
      out.set(
        receipt.receipt_uuid,
        formatPvNumber({ branchUuid, year, month, seq: seq++ })
      );
    }
  }
  return out;
}

/**
 * Merge preferred (e.g. bank-statement) PV mappings onto a display-order baseline.
 * Preferred wins when the PV is free or already owned by that receipt; collisions
 * keep the baseline number for the other receipt.
 */
export function mergePreferredPvNumbers(
  baseline: Map<string, string>,
  preferred: Map<string, string>
): Map<string, string> {
  const result = new Map(baseline);
  const ownerByPv = new Map<string, string>();
  for (const [uuid, pv] of result) ownerByPv.set(pv, uuid);

  for (const [uuid, pv] of preferred) {
    if (!parsePvNumber(pv)) continue;
    const currentOwner = ownerByPv.get(pv);
    if (currentOwner && currentOwner !== uuid) {
      // Bank-anchored number wins; previous owner falls back later if needed.
      const displacedPv = result.get(currentOwner);
      if (displacedPv) ownerByPv.delete(displacedPv);
      result.delete(currentOwner);
    }
    const previous = result.get(uuid);
    if (previous) ownerByPv.delete(previous);
    result.set(uuid, pv);
    ownerByPv.set(pv, uuid);
  }

  // Re-assign any receipts dropped by displacement to the next free seq in-series.
  const missing = [...baseline.keys()].filter((id) => !result.has(id));
  for (const uuid of missing) {
    const baselinePv = baseline.get(uuid);
    if (!baselinePv) continue;
    const parts = parsePvNumber(baselinePv);
    if (!parts) continue;
    const series = `${parts.branchPrefix}PV${parts.buddhistYear2}${parts.month2}`;
    let seq = parts.seq;
    let candidate = `${series}${String(seq).padStart(3, "0")}`;
    while (ownerByPv.has(candidate)) {
      seq += 1;
      if (seq > 999) {
        throw new Error(`No free PV sequence left in series ${series}`);
      }
      candidate = `${series}${String(seq).padStart(3, "0")}`;
    }
    result.set(uuid, candidate);
    ownerByPv.set(candidate, uuid);
  }

  return result;
}

/** Next sequence after the highest assigned number in a series prefix (`PV6911` / `3PV6911`). */
export function nextPvSequence(existing: Iterable<string>, seriesPrefix: string): number {
  let max = 0;
  for (const value of existing) {
    if (!value.startsWith(seriesPrefix)) continue;
    const parts = parsePvNumber(value);
    if (!parts) continue;
    const series = `${parts.branchPrefix}PV${parts.buddhistYear2}${parts.month2}`;
    if (series !== seriesPrefix) continue;
    if (parts.seq > max) max = parts.seq;
  }
  return max + 1;
}
