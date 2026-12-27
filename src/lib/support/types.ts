import type { SupportTargetMeta, SupportTargetSource } from "./catalog";

export type SupportTicketKind = "bug" | "improvement" | "data_query";
export type SupportTicketStatus =
  | "pending"
  | "running"
  | "waiting"
  | "done"
  | "failed";

export const SUPPORT_KIND_LABEL: Record<SupportTicketKind, string> = {
  bug: "Bug",
  improvement: "Improvement",
  data_query: "ถามข้อมูล (HQ agent)",
};

export type SupportTicket = {
  id: string;
  created_by: string;
  kind: SupportTicketKind;
  target_source: SupportTargetSource;
  target_id: string;
  target_label: string;
  target_meta: SupportTargetMeta;
  title: string;
  body: string;
  attachment_paths: string[];
  status: SupportTicketStatus;
  agent_session_id: string | null;
  pr_url: string | null;
  merge_sha: string | null;
  error_message: string | null;
  reopen_count: number;
  claimed_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Columns the list needs — body, meta and history load only when opened. */
export type SupportTicketListItem = Pick<
  SupportTicket,
  "id" | "title" | "status" | "kind" | "target_label" | "created_at"
>;

export type SupportTicketEvent = {
  id: number;
  event_type: string;
  comment: string | null;
  created_at: string;
};

export const SUPPORT_STATUS_LABEL: Record<SupportTicketStatus, string> = {
  pending: "รอคิว",
  running: "กำลังทำ",
  waiting: "รอตรวจ",
  done: "ปิดแล้ว",
  failed: "ล้มเหลว",
};

export const SUPPORT_BUCKET = "pictures";
export const supportAttachmentFolder = (ticketId: string) =>
  `public/support/${ticketId}`;
