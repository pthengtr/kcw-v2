import { describe, expect, it } from "vitest";

import { VAT_SYNC_JOB_TYPE } from "@/lib/vat/sync";

describe("VAT warehouse sync", () => {
  it("uses the worker job type expected by HQ", () => {
    expect(VAT_SYNC_JOB_TYPE).toBe("sync_vat");
  });
});
