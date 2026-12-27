import { NextResponse } from "next/server";
import { z } from "zod";

import { requireStaffUser } from "@/lib/support/require-staff";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("close"),
    comment: z.string().trim().max(5000).optional(),
  }),
  z.object({
    action: z.literal("reopen"),
    comment: z.string().trim().min(1).max(5000),
  }),
  z.object({
    action: z.literal("setAttachments"),
    attachmentPaths: z.array(z.string().min(1)).max(10),
  }),
]);

const EVENT_COLUMNS = "id,event_type,comment,created_at";

/** Set while the client polls a ticket it already has: return only changes. */
const PollSchema = z.object({
  since: z.string().datetime({ offset: true }),
  afterEvent: z.coerce.number().int().min(0),
});

type RouteCtx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: RouteCtx) {
  const auth = await requireStaffUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await ctx.params;
  const params = new URL(req.url).searchParams;
  let poll: z.infer<typeof PollSchema> | null = null;
  if (params.has("since")) {
    const parsed = PollSchema.safeParse(Object.fromEntries(params));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid query", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    poll = parsed.data;
  }

  let ticketQuery = auth.supabase.from("support_tickets").select("*").eq("id", id);
  let eventsQuery = auth.supabase
    .from("support_ticket_events")
    .select(EVENT_COLUMNS)
    .eq("ticket_id", id);
  if (poll) {
    ticketQuery = ticketQuery.neq("updated_at", poll.since);
    eventsQuery = eventsQuery.gt("id", poll.afterEvent);
  }

  const [{ data: ticket, error }, { data: events, error: eventsError }] =
    await Promise.all([
      ticketQuery.maybeSingle(),
      eventsQuery.order("created_at", { ascending: true }),
    ]);

  if (error || eventsError) {
    console.error("support get", error ?? eventsError);
    return NextResponse.json({ error: "Unable to load ticket" }, { status: 500 });
  }
  if (!ticket && !poll) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({ ticket, events: events ?? [] });
}

export async function PATCH(req: Request, ctx: RouteCtx) {
  const auth = await requireStaffUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await ctx.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data: ticket, error: loadError } = await auth.supabase
    .from("support_tickets")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (loadError || !ticket) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (parsed.data.action === "setAttachments") {
    if (!["pending", "failed"].includes(ticket.status)) {
      return NextResponse.json(
        { error: "Attachments can only be set before the agent starts" },
        { status: 409 }
      );
    }
    const { data: updated, error } = await auth.supabase
      .from("support_tickets")
      .update({ attachment_paths: parsed.data.attachmentPaths })
      .eq("id", id)
      .select("*")
      .single();
    if (error || !updated) {
      return NextResponse.json({ error: "Unable to update attachments" }, { status: 500 });
    }
    return NextResponse.json({ ticket: updated });
  }

  if (parsed.data.action === "close") {
    if (!["waiting", "failed"].includes(ticket.status)) {
      return NextResponse.json(
        { error: "Ticket can only be closed when waiting or failed" },
        { status: 409 }
      );
    }
    const { data: updated, error } = await auth.supabase
      .from("support_tickets")
      .update({
        status: "done",
        finished_at: new Date().toISOString(),
        error_message: null,
      })
      .eq("id", id)
      .select("*")
      .single();
    if (error || !updated) {
      return NextResponse.json({ error: "Unable to close ticket" }, { status: 500 });
    }
    await auth.supabase.from("support_ticket_events").insert({
      ticket_id: id,
      event_type: "closed",
      actor_id: auth.userId,
      comment: parsed.data.comment ?? null,
    });
    return NextResponse.json({ ticket: updated });
  }

  // reopen
  if (!["waiting", "failed", "done"].includes(ticket.status)) {
    return NextResponse.json(
      { error: "Ticket cannot be reopened in its current status" },
      { status: 409 }
    );
  }

  const { data: updated, error } = await auth.supabase
    .from("support_tickets")
    .update({
      status: "pending",
      reopen_count: (ticket.reopen_count ?? 0) + 1,
      claimed_at: null,
      finished_at: null,
      error_message: null,
      agent_session_id: null,
    })
    .eq("id", id)
    .select("*")
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: "Unable to reopen ticket" }, { status: 500 });
  }

  await auth.supabase.from("support_ticket_events").insert({
    ticket_id: id,
    event_type: "reopened",
    actor_id: auth.userId,
    comment: parsed.data.comment,
    meta: {
      prior_pr_url: ticket.pr_url,
      prior_status: ticket.status,
    },
  });

  return NextResponse.json({ ticket: updated });
}
