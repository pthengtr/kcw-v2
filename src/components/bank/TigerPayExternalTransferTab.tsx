"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  ServerPagedTable,
  type Column,
} from "@/components/bank/ServerPagedTable";
import {
  formatBaht,
  formatBangkokDateTime,
  isExternalTransferFlagged,
} from "@/lib/bank/tiger-pay-format";
import type { TigerPayExternalTransfer } from "@/lib/bank/tiger-pay-types";

type Row = TigerPayExternalTransfer & { slip_url?: string | null };

function warnings(row: Row): string[] {
  return Array.isArray(row.ai_warnings)
    ? row.ai_warnings.filter((w): w is string => typeof w === "string")
    : [];
}

function TransferBadge({ row }: { row: Row }) {
  if (row.status === "cancelled") {
    return <Badge variant="destructive">ยกเลิก</Badge>;
  }
  if (isExternalTransferFlagged(row)) {
    return (
      <Badge
        variant="outline"
        className="border-amber-200 bg-amber-50 text-amber-900"
      >
        {row.ai_status === "ok" ? "ยอดไม่ตรง" : "รอตรวจ"}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="border-emerald-200 bg-emerald-50 text-emerald-800"
    >
      ยอดตรง
    </Badge>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-2 text-sm">
      <div className="text-muted-foreground">{label}</div>
      <div className="break-words">{value}</div>
    </div>
  );
}

function TransferDetail({
  row,
  onOpenChange,
}: {
  row: Row | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={row !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        {row ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                โอนนอกระบบ · {row.pos_bill_number}
                <TransferBadge row={row} />
              </DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <DetailRow label="ยอดบิล" value={formatBaht(row.bill_amount)} />
              <DetailRow label="ยอดสลิป (AI)" value={formatBaht(row.slip_amount)} />
              {row.amount_diff != null && Number(row.amount_diff) !== 0 ? (
                <DetailRow label="ส่วนต่าง" value={formatBaht(row.amount_diff)} />
              ) : null}
              <DetailRow label="วันที่ในสลิป" value={row.ai_transfer_date ?? "—"} />
              <DetailRow label="อ้างอิง" value={row.ai_reference ?? "—"} />
              <DetailRow
                label="บันทึกโดย"
                value={`${row.submitted_by_name ?? row.submitted_by ?? "—"} · ${formatBangkokDateTime(row.created_at)}`}
              />
              {row.note ? <DetailRow label="หมายเหตุ" value={row.note} /> : null}
              {row.status === "cancelled" ? (
                <DetailRow
                  label="ยกเลิก"
                  value={`${row.cancel_reason ?? ""} · ${row.cancelled_by_name ?? ""} · ${formatBangkokDateTime(row.cancelled_at)}`}
                />
              ) : null}
            </div>
            {warnings(row).length > 0 ? (
              <ul className="list-disc pl-5 text-sm text-amber-800">
                {warnings(row).map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            ) : null}
            {row.slip_url ? (
              <a href={row.slip_url} target="_blank" rel="noopener noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={row.slip_url}
                  alt="สลิปโอน"
                  className="mx-auto max-h-[50dvh] rounded-md border object-contain"
                />
              </a>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export default function TigerPayExternalTransferTab({
  refreshToken,
}: {
  refreshToken: number;
}) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [flagged, setFlagged] = useState(false);

  const [rows, setRows] = useState<Row[]>([]);
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Row | null>(null);

  const fetchRows = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (search) params.set("search", search);
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        if (flagged) params.set("flagged", "true");
        params.set("limit", String(limit));
        params.set("offset", String(offset));
        const res = await fetch(
          `/api/bank/tiger-pay/external-transfers?${params.toString()}`,
          { cache: "no-store", signal }
        );
        if (!res.ok) throw new Error("load failed");
        const data = (await res.json()) as {
          rows: Row[];
          count: number | null;
        };
        setRows(data.rows ?? []);
        setCount(data.count ?? null);
      } catch (e) {
        if (signal?.aborted || String(e).includes("AbortError")) return;
        setError("ไม่สามารถโหลดรายการโอนนอกระบบได้");
        setRows([]);
        setCount(null);
      } finally {
        setLoading(false);
      }
    },
    [search, from, to, flagged, limit, offset]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchRows(controller.signal);
    return () => controller.abort();
  }, [fetchRows, refreshToken]);

  function applySearch() {
    setOffset(0);
    setSearch(searchInput.trim());
  }

  function clearFilters() {
    setSearchInput("");
    setSearch("");
    setFrom("");
    setTo("");
    setFlagged(false);
    setOffset(0);
  }

  const columns: Column<Row>[] = useMemo(
    () => [
      {
        key: "status",
        header: "สถานะ",
        render: (r) => <TransferBadge row={r} />,
      },
      {
        key: "created_at",
        header: "บันทึกเมื่อ",
        className: "whitespace-nowrap",
        render: (r) => formatBangkokDateTime(r.created_at),
      },
      { key: "bill", header: "บิล POS", render: (r) => r.pos_bill_number },
      {
        key: "bill_amount",
        header: "ยอดบิล",
        className: "text-right",
        render: (r) => formatBaht(r.bill_amount),
      },
      {
        key: "slip_amount",
        header: "ยอดสลิป",
        className: "text-right",
        render: (r) => formatBaht(r.slip_amount),
      },
      {
        key: "reference",
        header: "อ้างอิง",
        className: "hidden lg:table-cell",
        render: (r) => r.ai_reference ?? "—",
      },
      {
        key: "submitted_by_name",
        header: "ผู้บันทึก",
        render: (r) => r.submitted_by_name ?? "—",
      },
    ],
    []
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 rounded-md border bg-slate-50 p-3 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5 xl:items-end">
          <div className="sm:col-span-2">
            <div className="mb-1 text-xs text-muted-foreground">ค้นหา</div>
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applySearch();
              }}
              placeholder="เลขบิล / ยอด / เลขอ้างอิง / ผู้บันทึก / หมายเหตุ"
            />
          </div>
          <div>
            <div className="mb-1 text-xs text-muted-foreground">ตั้งแต่วันที่</div>
            <Input
              type="date"
              value={from}
              onChange={(e) => {
                setOffset(0);
                setFrom(e.target.value);
              }}
            />
          </div>
          <div>
            <div className="mb-1 text-xs text-muted-foreground">ถึงวันที่</div>
            <Input
              type="date"
              value={to}
              onChange={(e) => {
                setOffset(0);
                setTo(e.target.value);
              }}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={flagged}
              onChange={(e) => {
                setOffset(0);
                setFlagged(e.target.checked);
              }}
            />
            เฉพาะรอตรวจ (ยอดไม่ตรง / AI อ่านไม่ได้)
          </label>
        </div>
        <div className="flex gap-2">
          <Button type="button" onClick={applySearch}>
            ค้นหา
          </Button>
          <Button type="button" variant="outline" onClick={clearFilters}>
            ล้าง
          </Button>
        </div>
      </div>

      {error ? <div className="text-sm text-red-600">{error}</div> : null}

      <ServerPagedTable
        columns={columns}
        rows={rows}
        count={count}
        limit={limit}
        offset={offset}
        onLimitChange={setLimit}
        onOffsetChange={setOffset}
        onRowClick={setSelected}
        loading={loading}
        tableMinWidthClassName="min-w-[44rem]"
        rowKey={(r) => r.id}
      />

      <TransferDetail
        row={selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      />
    </div>
  );
}
