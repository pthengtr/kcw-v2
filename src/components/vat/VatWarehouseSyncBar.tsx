"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCcw } from "lucide-react";

import { formatPoTs } from "@/lib/po/format";
import type { JobQueueRow } from "@/lib/po/worker-jobs";
import { Button } from "@/components/ui/button";

type VatSyncMeta = {
  lastIngestedAt: string | null;
  inFlightJob: JobQueueRow | null;
  workerName: string | null;
  workerOnline: boolean;
};

export default function VatWarehouseSyncBar({
  canSync,
  onSynced,
}: {
  canSync: boolean;
  onSynced?: () => void;
}) {
  const [meta, setMeta] = useState<VatSyncMeta | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    setSyncing(false);
  }, []);

  const refreshMeta = useCallback(async () => {
    const res = await fetch("/api/vat/sync", { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as
      | (VatSyncMeta & { error?: string })
      | null;
    if (!res.ok || !json) {
      throw new Error(json?.error || "โหลดสถานะซิงค์ไม่สำเร็จ");
    }
    setMeta({
      lastIngestedAt: json.lastIngestedAt ?? null,
      inFlightJob: json.inFlightJob ?? null,
      workerName: json.workerName ?? null,
      workerOnline: Boolean(json.workerOnline),
    });
    return json;
  }, []);

  const startPolling = useCallback(
    (jobId: number) => {
      if (pollRef.current) clearInterval(pollRef.current);
      setSyncing(true);
      setMessage("กำลังดึงข้อมูลล่าสุดจาก PARTS9…");

      pollRef.current = setInterval(async () => {
        try {
          const res = await fetch(`/api/vat/sync/${jobId}`, {
            cache: "no-store",
          });
          if (!res.ok) return;
          const data = (await res.json()) as { job: JobQueueRow };
          if (data.job.status !== "done" && data.job.status !== "failed") {
            return;
          }
          stopPolling();
          if (data.job.status === "done") {
            setMessage("อัปเดตรายงานภาษีจาก PARTS9 แล้ว");
            onSynced?.();
          } else {
            setMessage(
              `อัปเดตรายงานภาษีไม่สำเร็จ: ${data.job.error_message || "ล้มเหลว"}`
            );
          }
          await refreshMeta().catch(() => undefined);
        } catch {
          // keep polling
        }
      }, 2000);
    },
    [onSynced, refreshMeta, stopPolling]
  );

  useEffect(() => {
    void refreshMeta().catch((err: unknown) => {
      setMessage(err instanceof Error ? err.message : "โหลดสถานะซิงค์ไม่สำเร็จ");
    });
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [refreshMeta]);

  useEffect(() => {
    if (!meta?.inFlightJob || syncing) return;
    startPolling(meta.inFlightJob.id);
  }, [meta, startPolling, syncing]);

  async function handleSync() {
    setMessage(null);
    setSyncing(true);
    try {
      const res = await fetch("/api/vat/sync", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        job?: JobQueueRow;
        error?: string;
      };

      if (res.status === 409 && body.job) {
        setMessage("มีงานอัปเดตรายงานภาษีกำลังรันอยู่แล้ว");
        startPolling(body.job.id);
        return;
      }

      if (res.status === 503) {
        setSyncing(false);
        setMessage("เครื่อง HQ ที่ดึงข้อมูล PARTS9 ออฟไลน์");
        return;
      }

      if (!res.ok || !body.job) {
        setSyncing(false);
        setMessage(body.error || `อัปเดตไม่สำเร็จ (${res.status})`);
        return;
      }

      startPolling(body.job.id);
    } catch (err) {
      setSyncing(false);
      setMessage(err instanceof Error ? err.message : "อัปเดตไม่สำเร็จ");
    }
  }

  const busy = syncing || Boolean(meta?.inFlightJob);
  const lastUpdateLabel = !meta
    ? "กำลังโหลด…"
    : meta.lastIngestedAt
      ? formatPoTs(meta.lastIngestedAt)
      : "ยังไม่มีข้อมูล";

  return (
    <div className="flex flex-col items-stretch gap-1 sm:items-end">
      {canSync ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void handleSync()}
        >
          {busy ? <Loader2 className="animate-spin" /> : <RefreshCcw />}
          อัปเดตข้อมูลล่าสุด
        </Button>
      ) : null}
      <p className="text-xs text-slate-600 sm:text-right">
        อัปเดตข้อมูลล่าสุด {lastUpdateLabel}
        {meta && !meta.workerOnline ? " · HQ worker ออฟไลน์" : ""}
      </p>
      {message ? (
        <p className="text-xs text-slate-600 sm:text-right">{message}</p>
      ) : null}
    </div>
  );
}
