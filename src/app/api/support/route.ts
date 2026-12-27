import { NextResponse } from "next/server";
import { z } from "zod";

import {
  getSupportTarget,
  targetMetaSnapshot,
} from "@/lib/support/catalog";
import { TICKET_LIST_FILTER_VALUES } from "@/lib/support/list-filters";
import { fetchTicketPage } from "@/lib/support/list-query";
import { requireStaffUser } from "@/lib/support/require-staff";

const CreateSchema = z.object({
  id: z.string().uuid().optional(),
  kind: z.enum(["bug", "improvement", "data_query"]),
  targetSource: z.enum(["kcw-api", "kcw-v2", "hq-data"]),
  targetId: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().max(20000).default(""),
  attachmentPaths: z.array(z.string().min(1)).max(10).default([]),
});

const ListSchema = z.object({
  status: z.enum(TICKET_LIST_FILTER_VALUES).default("open"),
  q: z.string().trim().max(200).default(""),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

export async function GET(req: Request) {
  const auth = await requireStaffUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const parsed = ListSchema.safeParse(
    Object.fromEntries(new URL(req.url).searchParams)
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid query", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const result = await fetchTicketPage(auth.supabase, {
      userId: auth.userId,
      filter: parsed.data.status,
      titleQuery: parsed.data.q,
      page: parsed.data.page,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("support list", error);
    return NextResponse.json({ error: "Unable to list tickets" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireStaffUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const target = getSupportTarget(
    parsed.data.targetSource,
    parsed.data.targetId
  );
  if (!target) {
    return NextResponse.json(
      { error: "Unknown target — pick a catalog service, page, or data domain" },
      { status: 400 }
    );
  }

  const isDataQuery = parsed.data.kind === "data_query";
  if (isDataQuery && target.source !== "hq-data") {
    return NextResponse.json(
      { error: "data_query must use an HQ data target" },
      { status: 400 }
    );
  }
  if (!isDataQuery && target.source === "hq-data") {
    return NextResponse.json(
      { error: "HQ data targets are only for data_query" },
      { status: 400 }
    );
  }

  const row = {
    ...(parsed.data.id ? { id: parsed.data.id } : {}),
    created_by: auth.userId,
    kind: parsed.data.kind,
    target_source: target.source,
    target_id: target.id,
    target_label: target.label,
    target_meta: targetMetaSnapshot(target),
    title: parsed.data.title,
    body: parsed.data.body,
    attachment_paths: parsed.data.attachmentPaths,
    status: "pending" as const,
  };

  const { data: ticket, error } = await auth.supabase
    .from("support_tickets")
    .insert(row)
    .select("*")
    .single();

  if (error || !ticket) {
    console.error("support create", error);
    return NextResponse.json({ error: "Unable to create ticket" }, { status: 500 });
  }

  await auth.supabase.from("support_ticket_events").insert({
    ticket_id: ticket.id,
    event_type: "created",
    actor_id: auth.userId,
    meta: {
      kind: ticket.kind,
      target_source: ticket.target_source,
      target_id: ticket.target_id,
    },
  });

  return NextResponse.json({ ticket }, { status: 201 });
}
