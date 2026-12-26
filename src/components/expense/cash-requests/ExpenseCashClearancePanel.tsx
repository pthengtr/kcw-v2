"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Link2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";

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
  expenseCashClearanceKindsLabel,
  formatExpenseCashMoney,
  roundExpenseCashMoney,
  type ExpenseCashClearance,
  type ExpenseCashExpenseKind,
  type ExpenseCashExpenseLink,
} from "@/lib/expense/cash-request-clearance";
import {
  buildCompanyExpensePrefillUrl,
  buildGeneralExpensePrefillUrl,
} from "@/lib/expense/cash-request-link-nav";
import {
  formatBaht,
  type ExpenseCashRequest,
} from "@/lib/expense/cash-request";
import { createClient } from "@/lib/supabase/client";

type ReturnRow = {
  id: string;
  short_code: number;
  amount: number;
  status: string;
  returned_at: string | null;
};

export default function ExpenseCashClearancePanel({
  request,
  canUpdateAccounting,
  onRequestPatched,
}: {
  request: ExpenseCashRequest;
  canUpdateAccounting: boolean;
  onRequestPatched?: (patch: {
    accounting_status?: ExpenseCashRequest["accounting_status"];
    clearance?: ExpenseCashClearance | null;
  }) => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<ExpenseCashExpenseLink[]>([]);
  const [returns, setReturns] = useState<ReturnRow[]>([]);
  const [clearance, setClearance] = useState<ExpenseCashClearance | null>(null);

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkKind, setLinkKind] = useState<ExpenseCashExpenseKind>("general");
  const [billQuery, setBillQuery] = useState("");
  const [billOptions, setBillOptions] = useState<
    Array<{ id: string; label: string; total: number }>
  >([]);
  const [selectedBillId, setSelectedBillId] = useState<string>("");
  const [allocated, setAllocated] = useState<string>("");
  const [searching, setSearching] = useState(false);

  const load = useCallback(async () => {
    if (request.status !== "paid") {
      setLinks([]);
      setReturns([]);
      setClearance(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/expense/cash-requests/${request.id}/links`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "โหลดยอดเคลียร์ไม่สำเร็จ");
        return;
      }
      setLinks(json.links ?? []);
      setReturns(json.returns ?? []);
      setClearance(json.clearance ?? null);
      onRequestPatched?.({
        accounting_status: json.accounting_status,
        clearance: json.clearance ?? null,
      });
    } catch {
      setError("โหลดยอดเคลียร์ไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, [onRequestPatched, request.id, request.status]);

  useEffect(() => {
    void load();
  }, [load]);

  async function searchBills() {
    setSearching(true);
    setError(null);
    try {
      const supabase = createClient();
      const q = billQuery.trim();
      if (linkKind === "general") {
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

  function openLinkDialog(kind: ExpenseCashExpenseKind) {
    const remaining = roundExpenseCashMoney(
      clearance?.remaining ?? (Number(request.amount) || 0)
    );
    // Already-cleared rows must not default to full draw amount — that false-triggers
    // "ยอดเคลียร์เกิน" (e.g. #29/#38 after linking PV6911020 at exact remaining).
    if (!(remaining > 0)) {
      setError("เคลียร์ครบแล้ว — ไม่สามารถเชื่อมบิลเพิ่มได้");
      return;
    }
    setLinkKind(kind);
    setBillQuery("");
    setBillOptions([]);
    setSelectedBillId("");
    setAllocated(String(remaining));
    setLinkOpen(true);
    setError(null);
  }

  /** The link may still have been saved (e.g. timeout), so reload before showing why. */
  async function showLinkFailure(message: string) {
    setLinkOpen(false);
    await load();
    setError(message);
  }

  async function createLink(allowOverClear = false) {
    if (!selectedBillId) {
      setError("กรุณาเลือกบิล");
      return;
    }
    const amount = roundExpenseCashMoney(allocated);
    if (!(amount > 0)) {
      setError("ยอดเคลียร์ต้องมากกว่า 0");
      return;
    }
    setActing(true);
    setError(null);
    try {
      const res = await fetch(`/api/expense/cash-requests/${request.id}/links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: linkKind,
          general_uuid: linkKind === "general" ? selectedBillId : null,
          receipt_uuid: linkKind === "company" ? selectedBillId : null,
          allocated_amount: amount,
          allow_over_clear: allowOverClear,
        }),
      });
      const json = await res.json();
      if (res.status === 409 && json.requires_over_clear_confirm) {
        const shortCode =
          Number(json.short_code) || Number(request.short_code) || 0;
        const excess = Number(json.excess ?? json.clearance?.excess) || 0;
        const detail =
          shortCode > 0 && excess > 0
            ? ` (#${shortCode} เกิน ${formatExpenseCashMoney(excess)} บาท)`
            : "";
        if (
          window.confirm(
            `ยอดที่ลงเกินยอดค้างเคลียร์${detail} ต้องการยืนยันลงเกินหรือไม่?`
          )
        ) {
          await createLink(true);
        }
        return;
      }
      if (!res.ok) {
        await showLinkFailure(json.error || "เชื่อมบิลไม่สำเร็จ");
        return;
      }
      setLinkOpen(false);
      setClearance(json.clearance ?? null);
      onRequestPatched?.({
        accounting_status: json.accounting_status,
        clearance: json.clearance ?? null,
      });
      await load();
    } catch {
      await showLinkFailure(
        "ไม่ได้รับผลการเชื่อมบิล — กรุณาตรวจสอบยอดค้างล่าสุดก่อนเชื่อมซ้ำ"
      );
    } finally {
      setActing(false);
    }
  }

  async function deleteLink(linkId: string) {
    if (!window.confirm("ยกเลิกการเชื่อมบิลนี้?")) return;
    setActing(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/expense/cash-requests/links/${linkId}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "ยกเลิกการเชื่อมไม่สำเร็จ");
        return;
      }
      onRequestPatched?.({
        accounting_status: json.accounting_status,
        clearance: json.clearance ?? null,
      });
      await load();
    } catch {
      setError("ยกเลิกการเชื่อมไม่สำเร็จ");
    } finally {
      setActing(false);
    }
  }

  if (request.status !== "paid") return null;

  const remaining = roundExpenseCashMoney(
    clearance?.remaining ?? (Number(request.amount) || 0)
  );
  const canLinkMore =
    canUpdateAccounting &&
    request.accounting_status !== "skipped" &&
    !loading &&
    clearance != null &&
    remaining > 0;
  const kindsLabel = expenseCashClearanceKindsLabel(
    clearance?.expense_kinds ?? []
  );

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800">
          เคลียร์ค่าใช้จ่าย
        </h3>
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
        ) : null}
      </div>

      {error ? (
        <div className="rounded border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-800">
          {error}
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:text-sm">
        <dt className="text-slate-500">ยอดเบิก</dt>
        <dd className="text-right tabular-nums">
          {formatBaht(clearance?.amount ?? request.amount)}
        </dd>
        <dt className="text-slate-500">ยอดคืนแล้ว</dt>
        <dd className="text-right tabular-nums">
          {formatBaht(clearance?.returned_sum ?? 0)}
        </dd>
        <dt className="text-slate-500">ยอดลงค่าใช้จ่าย</dt>
        <dd className="text-right tabular-nums">
          {formatBaht(clearance?.linked_sum ?? 0)}
        </dd>
        <dt className="font-medium text-slate-700">ยอดค้างเคลียร์</dt>
        <dd className="text-right font-semibold tabular-nums">
          {formatBaht(clearance?.remaining ?? request.amount)}
        </dd>
        {kindsLabel ? (
          <>
            <dt className="text-slate-500">ประเภทที่ลง</dt>
            <dd className="text-right text-slate-700">{kindsLabel}</dd>
          </>
        ) : null}
      </dl>

      {returns.filter((r) => r.status === "returned").length > 0 ? (
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-600">รายการคืนเงิน</div>
          <ul className="space-y-1 text-xs text-slate-600">
            {returns
              .filter((r) => r.status === "returned")
              .map((r) => (
                <li key={r.id} className="flex justify-between gap-2">
                  <span>EXR{r.short_code}</span>
                  <span className="tabular-nums">{formatBaht(r.amount)}</span>
                </li>
              ))}
          </ul>
        </div>
      ) : null}

      {links.length > 0 ? (
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-600">บิลที่เชื่อม</div>
          <ul className="space-y-1.5">
            {links.map((link) => (
              <li
                key={link.id}
                className="flex items-start justify-between gap-2 rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-800">
                    {EXPENSE_CASH_EXPENSE_KIND_LABEL[link.expense_kind]}
                  </div>
                  <div className="truncate text-slate-500">
                    {link.bill_ref ||
                      link.general_uuid ||
                      link.receipt_uuid ||
                      "—"}
                  </div>
                  <div className="tabular-nums text-slate-700">
                    เคลียร์ {formatBaht(link.allocated_amount)}
                    {link.bill_total != null &&
                    link.bill_total + 1e-9 < link.allocated_amount ? (
                      <span className="ml-1 text-amber-700">
                        (บิล {formatBaht(link.bill_total)} — น้อยกว่ายอดเคลียร์)
                      </span>
                    ) : null}
                  </div>
                </div>
                {canUpdateAccounting &&
                request.accounting_status !== "skipped" ? (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 shrink-0"
                    disabled={acting}
                    onClick={() => void deleteLink(link.id)}
                    aria-label="ยกเลิกการเชื่อม"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-slate-500">ยังไม่มีบิลที่เชื่อม</p>
      )}

      {canUpdateAccounting && request.accounting_status !== "skipped" ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canLinkMore}
            title={
              canLinkMore ? undefined : "เคลียร์ครบแล้ว — ไม่ต้องลงหรือเชื่อมเพิ่ม"
            }
            onClick={() =>
              router.push(buildGeneralExpensePrefillUrl(request, remaining))
            }
          >
            ลงทั่วไป
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canLinkMore}
            title={
              canLinkMore ? undefined : "เคลียร์ครบแล้ว — ไม่ต้องลงหรือเชื่อมเพิ่ม"
            }
            onClick={() =>
              router.push(buildCompanyExpensePrefillUrl(request, remaining))
            }
          >
            ลงบริษัท
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!canLinkMore}
            title={
              canLinkMore ? undefined : "เคลียร์ครบแล้ว — ไม่ต้องลงหรือเชื่อมเพิ่ม"
            }
            onClick={() => openLinkDialog("general")}
          >
            <Link2 className="h-3.5 w-3.5" />
            ลิงก์บิลทั่วไป
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!canLinkMore}
            title={
              canLinkMore ? undefined : "เคลียร์ครบแล้ว — ไม่ต้องลงหรือเชื่อมเพิ่ม"
            }
            onClick={() => openLinkDialog("company")}
          >
            <Link2 className="h-3.5 w-3.5" />
            ลิงก์บิลบริษัท
          </Button>
        </div>
      ) : null}

      <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              ลิงก์บิล{EXPENSE_CASH_EXPENSE_KIND_LABEL[linkKind]}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>
                {linkKind === "general" ? "ค้นหาคำอธิบาย" : "ค้นหาเลขที่บิล"}
              </Label>
              <div className="flex gap-2">
                <Input
                  value={billQuery}
                  onChange={(e) => setBillQuery(e.target.value)}
                  placeholder={
                    linkKind === "general" ? "เช่น ค่าขนส่ง" : "เลขที่เอกสาร"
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
              <div className="max-h-40 space-y-1 overflow-y-auto rounded border border-slate-200 p-2">
                {billOptions.map((opt) => (
                  <label
                    key={opt.id}
                    className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-slate-50"
                  >
                    <input
                      type="radio"
                      name="cash-link-bill"
                      checked={selectedBillId === opt.id}
                      onChange={() => {
                        setSelectedBillId(opt.id);
                        const billTotal = roundExpenseCashMoney(
                          Math.abs(opt.total)
                        );
                        // Cap at ค้างเคลียร์ only — never fill the whole bill total
                        // when remaining is already 0 (that caused false over-clear).
                        const def = roundExpenseCashMoney(
                          Math.min(billTotal || remaining, remaining)
                        );
                        setAllocated(String(def > 0 ? def : 0));
                      }}
                    />
                    <span className="min-w-0 flex-1 text-xs">
                      <span className="block truncate font-medium">
                        {opt.label}
                      </span>
                      <span className="tabular-nums text-slate-500">
                        {formatBaht(opt.total)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="allocated-amount">ยอดเคลียร์จากคำขอนี้</Label>
              <Input
                id="allocated-amount"
                type="number"
                min={0.01}
                step="0.01"
                value={allocated}
                onChange={(e) => setAllocated(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setLinkOpen(false)}
              disabled={acting}
            >
              ยกเลิก
            </Button>
            <Button
              type="button"
              disabled={acting}
              onClick={() => void createLink(false)}
            >
              {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              เชื่อมบิล
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
