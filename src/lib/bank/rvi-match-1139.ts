/**
 * Account 248-0-42113-9 (KTB …1139) marketplace RVI date-window rules.
 * Used by the bank-statement match prompt and UI link expectations.
 * See prompts/bank-statement-match-1139.md.
 */

export const ACCOUNT_1139 = "248-0-42113-9";

/** Same-day auto-match (exact or ±0.01 rounding). */
export const RVI_AUTO_MAX_DAYS = 0;

/** Near-date review: unique amount is enough (legacy ±5). */
export const RVI_NEAR_REVIEW_MAX_DAYS = 5;

/** Extended review: unique amount + channel/store evidence required. */
export const RVI_EXTENDED_REVIEW_MAX_DAYS = 14;

export type RviDateTier =
  | "same_day"
  | "near_review"
  | "extended_review"
  | "out_of_window";

export type MarketplaceChannel = "shopee" | "lazada" | "tiktok" | null;

export type RviMatchDecision =
  | {
      kind: "rvi_same_day" | "rvi_rounding";
      match_status: "matched";
      match_reason: string;
      match_confidence: number;
    }
  | {
      kind: "rvi_near_review" | "rvi_extended_review";
      match_status: "review";
      match_reason: string;
      match_confidence: number;
      days_apart: number;
    }
  | {
      kind: "ambiguous" | "no_candidate" | "channel_unclear" | "out_of_window";
      match_status: "review" | "unmatched";
      match_reason: string;
      match_confidence: number;
    };

/** Absolute calendar-day gap between ISO dates (YYYY-MM-DD). */
export function absoluteDayGap(a: string, b: string): number | null {
  const da = parseIsoDateUtc(a);
  const db = parseIsoDateUtc(b);
  if (!da || !db) return null;
  return Math.abs(Math.round((db.getTime() - da.getTime()) / 86_400_000));
}

export function classifyRviDateTier(daysApart: number): RviDateTier {
  if (!Number.isFinite(daysApart) || daysApart < 0) return "out_of_window";
  if (daysApart <= RVI_AUTO_MAX_DAYS) return "same_day";
  if (daysApart <= RVI_NEAR_REVIEW_MAX_DAYS) return "near_review";
  if (daysApart <= RVI_EXTENDED_REVIEW_MAX_DAYS) return "extended_review";
  return "out_of_window";
}

/** Infer marketplace channel from KTB statement description / detail text. */
export function inferMarketplaceChannel(text: string | null | undefined): MarketplaceChannel {
  const t = (text ?? "").toLowerCase();
  if (!t.trim()) return null;
  if (
    t.includes("shopee") ||
    t.includes("9825080752") ||
    t.includes("004-8471012131") ||
    t.includes("0048471012131")
  ) {
    return "shopee";
  }
  if (t.includes("lazada")) return "lazada";
  if (
    t.includes("tiktok") ||
    t.includes("004-1521670041") ||
    t.includes("0041521670041") ||
    t.includes("024-6993647915") ||
    t.includes("0246993647915")
  ) {
    return "tiktok";
  }
  return null;
}

/** Whether RVI ACCTNAME is consistent with the statement channel. */
export function rviAcctMatchesChannel(
  acctName: string | null | undefined,
  channel: MarketplaceChannel
): boolean {
  if (!channel) return false;
  const name = (acctName ?? "").toLowerCase();
  if (!name.trim()) return false;
  if (channel === "shopee") return name.includes("shopee");
  if (channel === "lazada") return name.includes("lazada");
  if (channel === "tiktok") return name.includes("tiktok");
  return false;
}

export type RviCandidate = {
  voucno: string;
  voucdate: string;
  payamt: number;
  acctname: string | null;
  canceled?: string | null;
};

/**
 * Decide how to apply a unique (or colliding) RVI candidate set for one statement line.
 * Does not write to the DB — callers enforce "not already claimed" before including candidates.
 */
export function decideRviMatch1139(input: {
  txnDate: string;
  amount: number;
  description: string | null | undefined;
  candidates: RviCandidate[];
  /** When true, amount already rounded-equal within ±0.01 for same-day only. */
  roundingToleranceUsed?: boolean;
}): RviMatchDecision {
  const live = input.candidates.filter(
    (c) => (c.canceled ?? "N").toUpperCase() !== "Y" && Number.isFinite(c.payamt)
  );
  if (live.length === 0) {
    return {
      kind: "no_candidate",
      match_status: "unmatched",
      match_reason: "เงินเข้าออนไลน์ — ยังไม่พบ RVI",
      match_confidence: 0,
    };
  }

  const channel = inferMarketplaceChannel(input.description);
  const withGap = live
    .map((c) => {
      const days = absoluteDayGap(input.txnDate, c.voucdate);
      return days === null ? null : { ...c, days };
    })
    .filter((c): c is RviCandidate & { days: number } => c !== null)
    .filter((c) => classifyRviDateTier(c.days) !== "out_of_window");

  if (withGap.length === 0) {
    return {
      kind: "out_of_window",
      match_status: "unmatched",
      match_reason: "RVI วันไม่ตรงเกิน ±14 วัน",
      match_confidence: 0,
    };
  }

  const sameDay = withGap.filter((c) => c.days === 0);
  if (sameDay.length === 1) {
    if (input.roundingToleranceUsed) {
      return {
        kind: "rvi_rounding",
        match_status: "matched",
        match_reason: "ใบสำคัญรับเงินออนไลน์ RVI (ปัดเศษ)",
        match_confidence: 0.9,
      };
    }
    return {
      kind: "rvi_same_day",
      match_status: "matched",
      match_reason: "ใบสำคัญรับเงินออนไลน์ RVI (วันเดียวกัน)",
      match_confidence: 0.95,
    };
  }
  if (sameDay.length > 1) {
    return {
      kind: "ambiguous",
      match_status: "review",
      match_reason: "ใบสำคัญรับเงินออนไลน์ RVI (กำกวม)",
      match_confidence: 0.4,
    };
  }

  const near = withGap.filter((c) => {
    const tier = classifyRviDateTier(c.days);
    return tier === "near_review";
  });
  if (near.length === 1) {
    return {
      kind: "rvi_near_review",
      match_status: "review",
      match_reason: "ใบสำคัญรับเงินออนไลน์ RVI (วันไม่ตรง — รอตรวจ)",
      match_confidence: 0.55,
      days_apart: near[0].days,
    };
  }
  if (near.length > 1) {
    return {
      kind: "ambiguous",
      match_status: "review",
      match_reason: "ใบสำคัญรับเงินออนไลน์ RVI (กำกวม)",
      match_confidence: 0.4,
    };
  }

  // Extended ±6..±14: require channel/store evidence until one candidate remains.
  const extended = withGap.filter((c) => classifyRviDateTier(c.days) === "extended_review");
  if (extended.length === 0) {
    return {
      kind: "no_candidate",
      match_status: "unmatched",
      match_reason: "เงินเข้าออนไลน์ — ยังไม่พบ RVI",
      match_confidence: 0,
    };
  }

  if (!channel) {
    return {
      kind: "channel_unclear",
      match_status: "unmatched",
      match_reason: "ใบสำคัญรับเงินออนไลน์ RVI (ช่องทางไม่ชัด — รอตรวจ)",
      match_confidence: 0.2,
    };
  }

  const channelHits = extended.filter((c) => rviAcctMatchesChannel(c.acctname, channel));
  if (channelHits.length === 1) {
    return {
      kind: "rvi_extended_review",
      match_status: "review",
      match_reason: "ใบสำคัญรับเงินออนไลน์ RVI (วันห่าง 6–14 วัน — รอตรวจ)",
      match_confidence: 0.5,
      days_apart: channelHits[0].days,
    };
  }
  if (channelHits.length > 1) {
    return {
      kind: "ambiguous",
      match_status: "review",
      match_reason: "ใบสำคัญรับเงินออนไลน์ RVI (กำกวม)",
      match_confidence: 0.35,
    };
  }

  return {
    kind: "channel_unclear",
    match_status: "unmatched",
    match_reason: "ใบสำคัญรับเงินออนไลน์ RVI (ช่องทางไม่สอดคล้อง — รอตรวจ)",
    match_confidence: 0.2,
  };
}

/** Thai note prefix required for date-mismatch review rows. */
export function rviDateMismatchNotePrefix(daysApart: number): string {
  return `⚠️ วันที่ไม่ตรงช่วงปกติ: ห่าง ${daysApart} วัน —`;
}

function parseIsoDateUtc(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
}
