import type { SupportTicket, SupportTicketEvent } from "./types";

export type SupportTicketDetail = {
  ticket: SupportTicket;
  events: SupportTicketEvent[];
};

/** Poll response: ticket is null when it has not changed since the last load. */
export type SupportTicketPoll = {
  ticket: SupportTicket | null;
  events: SupportTicketEvent[];
};

/** Query string asking the detail API for only what changed since `detail`. */
export function ticketPollParams(detail: SupportTicketDetail): string {
  const lastEventId = detail.events.reduce((max, ev) => Math.max(max, ev.id), 0);
  return new URLSearchParams({
    since: detail.ticket.updated_at,
    afterEvent: String(lastEventId),
  }).toString();
}

/** Returns the same object when nothing changed, so React skips the re-render. */
export function mergeTicketPoll(
  detail: SupportTicketDetail,
  poll: SupportTicketPoll
): SupportTicketDetail {
  const known = new Set(detail.events.map((ev) => ev.id));
  const added = poll.events.filter((ev) => !known.has(ev.id));
  if (!poll.ticket && added.length === 0) return detail;
  return {
    ticket: poll.ticket ?? detail.ticket,
    events: added.length > 0 ? [...detail.events, ...added] : detail.events,
  };
}
