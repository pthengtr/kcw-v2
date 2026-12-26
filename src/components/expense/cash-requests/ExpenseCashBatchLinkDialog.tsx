"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EXPENSE_CASH_EXPENSE_KIND_LABEL,
  formatExpenseCashMoney,
  formatExpenseCashOverClearDetails,
  roundExpenseCashMoney,
  type ExpenseCashClearance,
  type ExpenseCashExpenseKind,
} from "@/lib/expense/cash-request-clearance";
import {
  formatBaht,
  formatBahtNumber,
  type ExpenseCashRequest,
} from "@/lib/expense/cash-request";
import { createClient } from "@/lib/supabase/client";

type ClearanceSummary = Pick<
  ExpenseCashClearance,
  | "returned_sum"
  | "linked_sum"
  | "remaining"
  | "excess"
  | "expense_kinds"
  | "over_cleared"
>;

type BillOption = { id: string; label: string; total: number };

export default function ExpenseCashBatchLinkDialog({
  open,
  onOpenChange,
  kind,
  requests,
  clearanceById,
  onLinked,
  onLinkFailed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: ExpenseCashExpenseKind;
  requests: ExpenseCashRequest[];
  clearanceById: Record<string, ClearanceSummary>;
  onLinked: (results: Array<{
    cash_request_id: string;
    accounting_status: string;
    clearance: ExpenseCashClearance | null;
  }>) => void;
  /** Links may still have been saved (e.g. timeout) — reload ค้างเคลียร์. */
  onLinkFailed: () => void;
}) {
  const [billQuery, setBillQuery] = useState("");
  const [billOptions, setBillOptions] = useState<BillOption[]>([]);
  const [selectedBillId, setSelectedBillId] = useState("");
  const [searching, setSearching] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allocations, setAllocations] = useState<Record<string, string>>({});

  const defaults = useMemo(() => {
    const next: Record<string, string> = {};
    for (const row of requests) {
      const remaining = roundExpenseCashMoney(
        clearanceById[row.id]?.remaining ?? (Number(row.amount) || 0)
      );
      next[row.id] = remaining > 0 ? String(remaining) : "0";
    }
    return next;
  }, [clearanceById, requests]);

  useEffect(() => {
    if (!open) return;
    setBillQuery("");
    setBillOptions([]);
    setSelectedBillId("");
    setError(null);
  }, [open]);

  // Separate from the reset above so a balance reload keeps the error and bill.
  useEffect(() => {
    if (open) setAllocations(defaults);
  }, [defaults, open]);

  const allocationTotal = useMemo(
    () =>
      Object.values(allocations).reduce(
        (sum, v) => sum + (Number(v) || 0),
        0
      ),
    [allocations]
  );

  const selectedBill = billOptions.find((b) => b.id === selectedBillId);

  async function searchBills() {
    setSearching(true);
    setError(null);
    try {
      const supabase = createClient();
      const q = billQuery.trim();
      if (kind === "general") {
        let query = supabase
          .from("expense_general")
          .select("general_uuid,description,unit_price,quantity,entry_date")
          .order("entry_date", { ascending: false })
          .limit(20);
        if (q) query = query.ilike("description", `%${q}%`);
        const { data, error: err } = await query;
        if (err) throw err;
        setBillOptions(
          (data ?? []).map((row) => ({
            id: String(row.general_uuid),
            label: `${row.entry_date?.slice?.(0, 10) ?? ""} · ${
              row.description || row.general_uuid
            }`,
            total:
              (Number(row.unit_price) || 0) * (Number(row.quantity) || 0),
          }))
        );
      } else {
        let query = supabase
          .from("expense_receipt")
          .select("receipt_uuid,receipt_number,total_amount,receipt_date")
          .order("receipt_date", { ascending: false })
          .limit(20);
        if (q) query = query.ilike("receipt_number", `%${q}%`);
        const { data, error: err } = await query;
        if (err) throw err;
        setBillOptions(
          (data ?? []).map((row) => ({
            id: String(row.receipt_uuid),
            label: `${row.receipt_date?.slice?.(0, 10) ?? ""} · ${
              row.receipt_number || row.receipt_uuid
            }`,
            total: Number(row.total_amount) || 0,
          }))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "ค้นหาบิลไม่สำเร็จ");
      setBillOptions([]);
    } finally {
      setSearching(false);
    }
  }

  async function submit(allowOverClear = false) {
    if (!selectedBillId) {
      setError("กรุณาเลือกบิล");
      return;
    }
    const alreadyCleared = requests.filter((row) => {
      const remaining = roundExpenseCashMoney(
        clearanceById[row.id]?.remaining ?? (Number(row.amount) || 0)
      );
      return !(remaining > 0);
    });
    if (alreadyCleared.length > 0 && !allowOverClear) {
      setError(
        `คำขอ ${alreadyCleared
          .map((r) => `#${r.short_code}`)
          .join(", ")} เคลียร์ครบแล้ว — เอาออกจากรายการก่อนเชื่อม`
      );
      return;
    }
    const payload = requests.map((row) => ({
      cash_request_id: row.id,
      allocated_amount: roundExpenseCashMoney(allocations[row.id] || 0),
    }));
    if (payload.some((p) => !(p.allocated_amount > 0))) {
      setError("ยอดเคลียร์ของทุกคำขอต้องมากกว่า 0");
      return;
    }

    setActing(true);
    setError(null);
    try {
      const res = await fetch("/api/expense/cash-requests/links/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          general_uuid: kind === "general" ? selectedBillId : null,
          receipt_uuid: kind === "company" ? selectedBillId : null,
          allocations: payload,
          allow_over_clear: allowOverClear,
        }),
      });
      const json = await res.json();
      if (res.status === 409 && json.requires_over_clear_confirm) {
        const detail = formatExpenseCashOverClearDetails(
          Array.isArray(json.over_cleared)
            ? json.over_cleared.map(
                (row: {
                  short_code?: number;
                  excess?: number;
                  clearance?: { excess?: number };
                }) => ({
                  short_code: Number(row.short_code) || 0,
                  excess: Number(row.excess ?? row.clearance?.excess) || 0,
                })
              )
            : []
        );
        const message = detail
          ? `บางคำขอยอดที่ลงเกินยอดค้างเคลียร์ (${detail}) ต้องการยืนยันลงเกินหรือไม่?`
          : "บางคำขอยอดที่ลงเกินยอดค้างเคลียร์ ต้องการยืนยันลงเกินหรือไม่?";
        if (window.confirm(message)) {
          await submit(true);
        }
        return;
      }
      if (!res.ok) {
        setError(json.error || "เชื่อมบิลเป็นชุดไม่สำเร็จ");
        onLinkFailed();
        return;
      }
      onLinked(json.results ?? []);
      onOpenChange(false);
    } catch {
      setError(
        "ไม่ได้รับผลการเชื่อมบิล — กรุณาตรวจสอบยอดค้างล่าสุดก่อนเชื่อมซ้ำ"
      );
      onLinkFailed();
    } finally {
      setActing(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            เชื่อมหลายคำขอ → {EXPENSE_CASH_EXPENSE_KIND_LABEL[kind]} ใบเดียว
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm text-slate-600">
          เลือกบิลปลายทาง แล้วกำหนดยอดเคลียร์ต่อคำขอเบิก (ค่าเริ่มต้น =
          ยอดค้างเคลียร์ของแต่ละรายการ) เมื่อครบยอดแต่ละคำขอ
          ระบบจะเปลี่ยนเป็น “ลงค่าใช้จ่ายแล้ว” อัตโนมัติ
        </p>

        {error ? (
          <div className="rounded border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-800">
            {error}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label>
            {kind === "general" ? "ค้นหาคำอธิบายบิล" : "ค้นหาเลขที่บิล"}
          </Label>
          <div className="flex gap-2">
            <Input
              value={billQuery}
              onChange={(e) => setBillQuery(e.target.value)}
              placeholder={
                kind === "general" ? "เช่น ค่าแรงโกว" : "เลขที่เอกสาร"
              }
            />
            <Button
              type="button"
              variant="outline"
              disabled={searching}
              onClick={() => void searchBills()}
            >
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "ค้นหา"
              )}
            </Button>
          </div>
        </div>

        {billOptions.length > 0 ? (
          <div className="max-h-36 space-y-1 overflow-y-auto rounded border border-slate-200 p-2">
            {billOptions.map((opt) => (
              <label
                key={opt.id}
                className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-slate-50"
              >
                <input
                  type="radio"
                  name="batch-cash-link-bill"
                  checked={selectedBillId === opt.id}
                  onChange={() => setSelectedBillId(opt.id)}
                />
                <span className="min-w-0 flex-1 text-xs">
                  <span className="block truncate font-medium">{opt.label}</span>
                  <span className="tabular-nums text-slate-500">
                    {formatBaht(opt.total)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        ) : null}

        <div className="space-y-2 rounded border border-slate-200 p-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span>ยอดเคลียร์ต่อคำขอ ({requests.length} รายการ)</span>
            <span className="tabular-nums">
              รวม {formatBahtNumber(allocationTotal)}
              {selectedBill
                ? ` / บิล ${formatBahtNumber(selectedBill.total)}`
                : ""}
            </span>
          </div>
          <ul className="max-h-48 space-y-2 overflow-y-auto">
            {requests.map((row) => {
              const remaining = roundExpenseCashMoney(
                clearanceById[row.id]?.remaining ?? (Number(row.amount) || 0)
              );
              return (
                <li
                  key={row.id}
                  className="grid grid-cols-[1fr_7rem] items-center gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      #{row.short_code} ·{" "}
                      {row.requester_name || row.requester_line_user_id}
                    </div>
                    <div className="tabular-nums text-slate-500">
                      เบิก {formatExpenseCashMoney(row.amount)} · ค้าง{" "}
                      {formatExpenseCashMoney(remaining)}
                    </div>
                  </div>
                  <Input
                    type="number"
                    min={0.01}
                    step="0.01"
                    className="h-8"
                    value={allocations[row.id] ?? ""}
                    onChange={(e) =>
                      setAllocations((prev) => ({
                        ...prev,
                        [row.id]: e.target.value,
                      }))
                    }
                  />
                </li>
              );
            })}
          </ul>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={acting}
          >
            ยกเลิก
          </Button>
          <Button
            type="button"
            disabled={acting}
            onClick={() => void submit(false)}
          >
            {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            เชื่อม {requests.length} คำขอ
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
