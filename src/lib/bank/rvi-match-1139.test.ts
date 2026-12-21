import { describe, expect, it } from "vitest";

import {
  absoluteDayGap,
  classifyRviDateTier,
  decideRviMatch1139,
  inferMarketplaceChannel,
  rviAcctMatchesChannel,
  rviDateMismatchNotePrefix,
} from "./rvi-match-1139";

describe("rvi-match-1139 date tiers", () => {
  it("keeps same-day auto and near ±5 review, extends to ±14", () => {
    expect(classifyRviDateTier(0)).toBe("same_day");
    expect(classifyRviDateTier(5)).toBe("near_review");
    expect(classifyRviDateTier(6)).toBe("extended_review");
    expect(classifyRviDateTier(14)).toBe("extended_review");
    expect(classifyRviDateTier(15)).toBe("out_of_window");
  });

  it("measures absolute day gaps for Dec examples", () => {
    expect(absoluteDayGap("2026-12-08", "2026-12-14")).toBe(6);
    expect(absoluteDayGap("2026-12-09", "2026-12-17")).toBe(8);
  });
});

describe("rvi-match-1139 channel evidence", () => {
  it("maps statement text to Shopee / Lazada / TikTok", () => {
    expect(inferMarketplaceChannel("TR from 9825080752 Shopeepay (Thailand)C")).toBe(
      "shopee"
    );
    expect(inferMarketplaceChannel("BPS/017/01/Lazada Ltd./108682")).toBe("lazada");
    expect(inferMarketplaceChannel("004-1521670041 Future Amount: 49428.18")).toBe(
      "tiktok"
    );
    expect(inferMarketplaceChannel("unknown transfer")).toBeNull();
  });

  it("matches RVI ACCTNAME to channel", () => {
    expect(
      rviAcctMatchesChannel("คุณลูกค้าทั่วไป SHOPEE (PNT TRACTOR)", "shopee")
    ).toBe(true);
    expect(
      rviAcctMatchesChannel("คุณลูกค้าทั่วไป LAZADA (KC INDUSTRY)", "lazada")
    ).toBe(true);
    expect(rviAcctMatchesChannel("ICE TIKTOK SHOP", "tiktok")).toBe(true);
    expect(rviAcctMatchesChannel("LAZADA (KC INDUSTRY)", "shopee")).toBe(false);
  });
});

describe("decideRviMatch1139", () => {
  const shopeeDesc = "TR from 9825080752 Shopeepay (Thailand)C";
  const lazadaDesc = "BPS/017/01/Lazada Ltd./108682";

  it("auto-matches unique same-day exact amount", () => {
    const decision = decideRviMatch1139({
      txnDate: "2026-12-08",
      amount: 52530,
      description: shopeeDesc,
      candidates: [
        {
          voucno: "RVI6912-001",
          voucdate: "2026-12-08",
          payamt: 52530,
          acctname: "SHOPEE (PNT TRACTOR)",
        },
      ],
    });
    expect(decision).toMatchObject({
      kind: "rvi_same_day",
      match_status: "matched",
    });
  });

  it("reviews unique near ±5 day hits without requiring channel", () => {
    const decision = decideRviMatch1139({
      txnDate: "2026-12-08",
      amount: 1000,
      description: "mystery",
      candidates: [
        {
          voucno: "RVI6912-099",
          voucdate: "2026-12-11",
          payamt: 1000,
          acctname: "UNKNOWN SHOP",
        },
      ],
    });
    expect(decision).toMatchObject({
      kind: "rvi_near_review",
      match_status: "review",
      days_apart: 3,
    });
  });

  it("reviews unique 6–14 day hits when channel and shop agree (Dec examples)", () => {
    const cases = [
      {
        txnDate: "2026-12-08",
        amount: 52530,
        description: shopeeDesc,
        voucno: "RVI6912-012",
        voucdate: "2026-12-14",
        acctname: "คุณลูกค้าทั่วไป SHOPEE (PNT TRACTOR)",
        days: 6,
      },
      {
        txnDate: "2026-12-09",
        amount: 5449.16,
        description: lazadaDesc,
        voucno: "RVI6912-015",
        voucdate: "2026-12-17",
        acctname: "คุณลูกค้าทั่วไป LAZADA (Tractor Group )",
        days: 8,
      },
      {
        txnDate: "2026-12-09",
        amount: 28124.63,
        description: lazadaDesc,
        voucno: "RVI6912-016",
        voucdate: "2026-12-17",
        acctname: "คุณลูกค้าทั่วไป LAZADA (KC INDUSTRY)",
        days: 8,
      },
      {
        txnDate: "2026-12-09",
        amount: 37862.93,
        description: lazadaDesc,
        voucno: "RVI6912-017",
        voucdate: "2026-12-17",
        acctname: "คุณลูกค้าทั่วไป LAZADA ( PNT TRACTOR)",
        days: 8,
      },
    ] as const;

    for (const c of cases) {
      const decision = decideRviMatch1139({
        txnDate: c.txnDate,
        amount: c.amount,
        description: c.description,
        candidates: [
          {
            voucno: c.voucno,
            voucdate: c.voucdate,
            payamt: c.amount,
            acctname: c.acctname,
          },
        ],
      });
      expect(decision).toMatchObject({
        kind: "rvi_extended_review",
        match_status: "review",
        days_apart: c.days,
      });
      expect(rviDateMismatchNotePrefix(c.days)).toContain(`${c.days} วัน`);
    }
  });

  it("does not auto-pick extended window when channel is unclear", () => {
    const decision = decideRviMatch1139({
      txnDate: "2026-12-08",
      amount: 52530,
      description: "TR fr unknown party",
      candidates: [
        {
          voucno: "RVI6912-012",
          voucdate: "2026-12-14",
          payamt: 52530,
          acctname: "SHOPEE (PNT TRACTOR)",
        },
      ],
    });
    expect(decision.kind).toBe("channel_unclear");
    expect(decision.match_status).toBe("unmatched");
  });

  it("does not auto-pick when multiple extended candidates share the channel", () => {
    const decision = decideRviMatch1139({
      txnDate: "2026-12-09",
      amount: 1000,
      description: lazadaDesc,
      candidates: [
        {
          voucno: "RVI6912-A",
          voucdate: "2026-12-17",
          payamt: 1000,
          acctname: "LAZADA A",
        },
        {
          voucno: "RVI6912-B",
          voucdate: "2026-12-18",
          payamt: 1000,
          acctname: "LAZADA B",
        },
      ],
    });
    expect(decision).toMatchObject({
      kind: "ambiguous",
      match_status: "review",
    });
  });

  it("leaves amounts beyond ±14 unmatched", () => {
    const decision = decideRviMatch1139({
      txnDate: "2026-12-01",
      amount: 1000,
      description: shopeeDesc,
      candidates: [
        {
          voucno: "RVI6912-Z",
          voucdate: "2026-12-16",
          payamt: 1000,
          acctname: "SHOPEE X",
        },
      ],
    });
    expect(decision).toMatchObject({
      kind: "out_of_window",
      match_status: "unmatched",
    });
  });

  it("ignores canceled vouchers", () => {
    const decision = decideRviMatch1139({
      txnDate: "2026-12-08",
      amount: 52530,
      description: shopeeDesc,
      candidates: [
        {
          voucno: "RVI6912-012",
          voucdate: "2026-12-14",
          payamt: 52530,
          acctname: "SHOPEE (PNT TRACTOR)",
          canceled: "Y",
        },
      ],
    });
    expect(decision.kind).toBe("no_candidate");
  });
});
