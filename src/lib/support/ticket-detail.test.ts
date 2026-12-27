import { describe, expect, it } from "vitest";

import {
  mergeTicketPoll,
  ticketPollParams,
  type SupportTicketDetail,
} from "./ticket-detail";
import type { SupportTicket, SupportTicketEvent } from "./types";

const event = (id: number, event_type = "claimed"): SupportTicketEvent => ({
  id,
  event_type,
  comment: null,
  created_at: "2026-12-27T00:00:00+00:00",
});

const detail: SupportTicketDetail = {
  ticket: {
    id: "t1",
    status: "running",
    updated_at: "2026-12-27T00:00:00.123456+00:00",
  } as SupportTicket,
  events: [event(4, "created"), event(9)],
};

describe("ticketPollParams", () => {
  it("sends the loaded version and newest event, with + encoded", () => {
    const qs = ticketPollParams(detail);
    expect(qs).toContain("%2B00%3A00");
    const params = new URLSearchParams(qs);
    expect(params.get("since")).toBe(detail.ticket.updated_at);
    expect(params.get("afterEvent")).toBe("9");
  });
});

describe("mergeTicketPoll", () => {
  it("returns the same object when nothing changed", () => {
    expect(mergeTicketPoll(detail, { ticket: null, events: [] })).toBe(detail);
    expect(mergeTicketPoll(detail, { ticket: null, events: [event(9)] })).toBe(
      detail
    );
  });

  it("appends new events and swaps in the changed ticket", () => {
    const ticket = { ...detail.ticket, status: "waiting" as const };
    const next = mergeTicketPoll(detail, { ticket, events: [event(12)] });
    expect(next.ticket.status).toBe("waiting");
    expect(next.events.map((e) => e.id)).toEqual([4, 9, 12]);
  });
});
