import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { fetchTicketPage } from "./list-query";

/** Real supabase-js client over a fake fetch, so the actual URL is asserted. */
function clientWith(respond: (req: { url: URL; method: string }) => Response) {
  const calls: { url: URL; method: string }[] = [];
  const supabase = createClient("http://supabase.test", "anon", {
    auth: { persistSession: false },
    global: {
      fetch: async (input, init) => {
        const call = {
          url: new URL(String(input)),
          method: init?.method ?? "GET",
        };
        calls.push(call);
        return respond(call);
      },
    },
  });
  return { supabase, calls };
}

const rows = (data: unknown[], total: number) =>
  new Response(JSON.stringify(data), {
    status: 206,
    headers: { "content-range": `0-9/${total}` },
  });

describe("fetchTicketPage", () => {
  it("filters, searches and pages in the database", async () => {
    const { supabase, calls } = clientWith(() => rows([{ id: "a" }], 345));
    const result = await fetchTicketPage(supabase, {
      userId: "u1",
      filter: "open",
      titleQuery: "สต็อก",
      page: 3,
    });

    expect(result).toEqual({ tickets: [{ id: "a" }], total: 345, page: 3 });
    const params = calls[0].url.searchParams;
    expect(params.get("created_by")).toBe("eq.u1");
    expect(params.get("status")).toBe("in.(pending,running,waiting,failed)");
    expect(params.get("title")).toBe("ilike.%สต็อก%");
    expect(params.get("offset")).toBe("20");
    expect(params.get("limit")).toBe("10");
    expect(params.get("select")).not.toMatch(/\*|body|target_meta/);
  });

  it("applies no status or title filter for ทั้งหมด", async () => {
    const { supabase, calls } = clientWith(() => rows([], 0));
    await fetchTicketPage(supabase, {
      userId: "u1",
      filter: "all",
      titleQuery: " ",
      page: 1,
    });
    expect(calls[0].url.searchParams.has("status")).toBe(false);
    expect(calls[0].url.searchParams.has("title")).toBe(false);
  });

  it("falls back to the last page when the requested one is gone", async () => {
    const { supabase, calls } = clientWith(({ url, method }) => {
      if (method === "HEAD") return rows([], 20);
      if (url.searchParams.get("offset") === "20") {
        return new Response(JSON.stringify({ code: "PGRST103" }), {
          status: 416,
        });
      }
      return rows([{ id: "b" }], 20);
    });
    const result = await fetchTicketPage(supabase, {
      userId: "u1",
      filter: "waiting",
      titleQuery: "",
      page: 3,
    });
    expect(result).toEqual({ tickets: [{ id: "b" }], total: 20, page: 2 });
    expect(calls).toHaveLength(3);
  });

  it("throws on database errors", async () => {
    const { supabase } = clientWith(
      () => new Response(JSON.stringify({ code: "XX000" }), { status: 500 })
    );
    await expect(
      fetchTicketPage(supabase, {
        userId: "u1",
        filter: "open",
        titleQuery: "",
        page: 1,
      })
    ).rejects.toBeTruthy();
  });
});
