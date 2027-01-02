"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import {
  formatBaht as formatBahtBi,
  formatCount,
} from "@/lib/bi/sales-format";
import {
  formatBaht,
  formatBangkokDateTime,
  formatPaymentType,
  tigerPaySlipUrl,
  TR_QR_LABEL,
} from "@/lib/bank/tiger-pay-format";
import {
  TIGER_PAY_DENOMS,
  countMap,
  hopperItemCounts,
  type TigerPayCashSnapshot,
  type TigerPayDailyClose,
  type TigerPayDailyRollup,
} from "@/lib/bank/tiger-pay-daily";
import { TigerPayStatusBadge } from "@/components/bank/TigerPayStatusBadge";
import TigerPayDailyReport from "@/components/bank/TigerPayDailyReport";
import TigerPayTransactionDetail from "@/components/bank/TigerPayTransactionDetail";
import type { TigerPayTransaction } from "@/lib/bank/tiger-pay-types";
import { cn } from "@/lib/utils";

const WATCH_DENOMS = new Set([100, 50, 20, 10, 5, 1]);

type DailyResponse = {
  date: string;
  shop: string;
  today: TigerPayDailyRollup;
  previous: TigerPayDailyRollup;
  hopper: TigerPayCashSnapshot | null;
  dailyClose: TigerPayDailyClose | null;
};

type ListRow = Omit<TigerPayTransaction, "payload">;

function ZReportPanel({ close }: { close: TigerPayDailyClose }) {
  const report = close.report;
  const opening = countMap(report.hopper_opening);
  const expected = countMap(report.hopper_expected);
  const actual = countMap(report.hopper_actual);
  const variance = countMap(report.variance);
  const denoms = TIGER_PAY_DENOMS.filter(
    (denom) =>
      (opening[String(denom)] ?? 0) ||
      (expected[String(denom)] ?? 0) ||
      (actual[String(denom)] ?? 0) ||
      (variance[String(denom)] ?? 0) ||
      denom >= 20
  );

  return (
    <section className="rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm font-semibold">Z-report ที่ปิดแล้ว</div>
        <Badge variant="secondary">
          {formatBangkokDateTime(close.closed_at)} · {close.trigger}
        </Badge>
      </div>
      <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>ยอดสำเร็จ {formatBahtBi(Number(report.billed ?? 0), true)}</div>
        <div>รับเข้า {formatBahtBi(Number(report.cash_in ?? 0), true)}</div>
        <div>ทอน {formatBahtBi(Number(report.change_out ?? 0), true)}</div>
        <div>สุทธิ {formatBahtBi(Number(report.cash_net ?? 0), true)}</div>
      </div>
      {Number(report.unspecified_in ?? 0) > 0 ? (
        <p className="mt-2 text-sm text-amber-800">
          ไม่ระบุใบ {formatBahtBi(Number(report.unspecified_in), true)} — ไม่นับ variance รายใบสำหรับยอดนี้
        </p>
      ) : null}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 pr-3">มูลค่า</th>
              <th className="py-1 pr-3 text-right">เปิดวัน</th>
              <th className="py-1 pr-3 text-right">คาดจากบิล</th>
              <th className="py-1 pr-3 text-right">hopper จริง</th>
              <th className="py-1 text-right">ผลต่าง</th>
            </tr>
          </thead>
          <tbody>
            {denoms.map((denom) => {
              const key = String(denom);
              const diff = variance[key] ?? 0;
              return (
                <tr key={denom} className="border-t">
                  <td className="py-1.5 pr-3">฿{denom}</td>
                  <td className="py-1.5 pr-3 text-right">{opening[key] ?? 0}</td>
                  <td className="py-1.5 pr-3 text-right">{expected[key] ?? 0}</td>
                  <td className="py-1.5 pr-3 text-right">{actual[key] ?? 0}</td>
                  <td
                    className={cn(
                      "py-1.5 text-right",
                      diff !== 0 && "font-medium text-amber-800"
                    )}
                  >
                    {diff}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function TigerPayDailyStatus({
  refreshToken,
  shop = "1",
  date,
  onHopperChange,
  onDailyCloseChange,
  onViewDetails,
  zReportTick = 0,
}: {
  refreshToken: number;
  shop?: string;
  date: string;
  onHopperChange?: (hopper: TigerPayCashSnapshot | null) => void;
  onDailyCloseChange?: (close: TigerPayDailyClose | null) => void;
  onViewDetails?: () => void;
  zReportTick?: number;
}) {
  const hopperCb = useRef(onHopperChange);
  hopperCb.current = onHopperChange;
  const closeCb = useRef(onDailyCloseChange);
  closeCb.current = onDailyCloseChange;
  const zReportRef = useRef<HTMLDivElement | null>(null);

  const [data, setData] = useState<DailyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ListRow | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ date, shop });
        const res = await fetch(`/api/bank/tiger-pay/daily?${params}`, {
          cache: "no-store",
          signal,
        });
        if (!res.ok) throw new Error("load failed");
        const json = (await res.json()) as DailyResponse;
        setData(json);
        hopperCb.current?.(json.hopper);
        closeCb.current?.(json.dailyClose);
      } catch (e) {
        if (signal?.aborted || String(e).includes("AbortError")) return;
        setError("โหลดสรุปรายวันไม่สำเร็จ");
        setData(null);
        hopperCb.current?.(null);
        closeCb.current?.(null);
      } finally {
        setLoading(false);
      }
    },
    [date, shop]
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, refreshToken]);

  useEffect(() => {
    if (!zReportTick) return;
    zReportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [zReportTick]);

  const today = data?.today;
  const hopperCounts = hopperItemCounts(data?.hopper?.items);
  const disabledDenoms = useMemo(() => {
    const values = new Set<number>();
    for (const item of data?.hopper?.items ?? []) {
      if (item.enabled === false) values.add(item.value);
    }
    return values;
  }, [data?.hopper?.items]);
  const denomRows = useMemo(() => {
    if (!today) return [];
    return TIGER_PAY_DENOMS.map((denom) => {
      const key = String(denom);
      const inbound = today.denomIn[key] ?? 0;
      const outbound = today.denomOut[key] ?? 0;
      return {
        denom,
        inbound,
        outbound,
        net: inbound - outbound,
        hopper: hopperCounts[key] ?? 0,
      };
    }).filter(
      (row) => row.inbound || row.outbound || row.hopper || row.denom >= 20
    );
  }, [today, hopperCounts]);

  const lateBills =
    today && data?.dailyClose
      ? today.bills.filter(
          (bill) => bill.at && bill.at > data.dailyClose!.closed_at
        )
      : [];

  return (
    <div className="flex flex-col gap-5">
      {error ? <div className="text-sm text-red-600">{error}</div> : null}
      {loading && !today ? (
        <div className="text-sm text-muted-foreground">กำลังโหลด…</div>
      ) : null}

      {today ? (
        <>
          <TigerPayDailyReport today={today} onViewDetails={onViewDetails} />

          <div className="flex flex-col gap-4 pt-2">
            <h3 className="text-sm font-semibold text-slate-800">
              รายละเอียดเพิ่มเติม
            </h3>
            <section
            className={cn(
              "rounded-md border p-3",
              today.cashFloorRemainder > 0
                ? "border-amber-200 bg-amber-50/40"
                : "border-slate-200"
            )}
          >
            <div className="text-sm font-semibold">
              ปัดลงเงินสด {formatBahtBi(today.cashFloorRemainder, true)}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              ตัวเลขนี้ไม่ใช่เงินที่เครื่องขยับ — เป็นส่วนต่าง POS กับยอดที่เครื่องรับจริง
              (เงินสดถูกปัดลงเป็นบาทเต็ม)
            </p>
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
              <div>
                POS ขอ {formatBahtBi(today.posBilled, true)}
              </div>
              <div>
                เครื่องรับ {formatBahtBi(today.billed, true)}
              </div>
              <div>
                ปัดลง {formatBahtBi(today.cashFloorRemainder, true)}
              </div>
            </div>
            {today.flooredBills.length > 0 ? (
              <ul className="mt-2 space-y-1 text-sm">
                {today.flooredBills.map((row) => (
                  <li key={`${row.paymentNo}-${row.posBillNumber ?? ""}`}>
                    {row.posBillNumber ?? row.paymentNo}
                    {row.posBillNumber?.toUpperCase().startsWith("TR")
                      ? " · VAT เงินสด (TR)"
                      : ""}
                    {" · "}
                    {formatBahtBi(row.posAmount, true)} →{" "}
                    {formatBahtBi(row.tigerAmount, true)}
                    {" · ปัดลง "}
                    {formatBahtBi(row.remainder, true)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">ไม่มีบิลที่ถูกปัดลงวันนี้</p>
            )}
          </section>

          <section className="rounded-md border p-3">
            <div className="text-sm font-semibold">
              {TR_QR_LABEL} {formatBahtBi(today.trQrIn ?? 0, true)}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              ชำระแล้ว {formatCount(today.trQrCount ?? 0)} บิล
              {(today.trQrFlaggedCount ?? 0) > 0
                ? ` · รอตรวจ ${formatCount(today.trQrFlaggedCount)} รายการ`
                : ""}
              {(today.trQrPending ?? []).length > 0
                ? ` · รอชำระ ${formatCount(today.trQrPending.length)} บิล (ไม่นับในยอด)`
                : ""}
              {" — รวมในยอด POS ขอ / เครื่องรับด้านบน ไม่รวมในยอดสุทธิของเครื่อง"}
            </p>
          </section>

          {today.methodMix.length > 0 ? (
            <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
              {today.methodMix.map((row) => (
                <Badge key={row.key} variant="outline">
                  {formatPaymentType(row.key)} {formatCount(row.count)} ·{" "}
                  {formatBahtBi(row.baht, true)}
                </Badge>
              ))}
            </div>
          ) : null}

          <section className="rounded-md border overflow-x-auto">
            <div className="border-b px-3 py-2">
              <div className="text-sm font-semibold">
                ใบเงินรับเข้า / ทอนออก / ในเครื่อง
              </div>
              {today.voucherUsedAmount > 0 || today.expenseCashOutAmount > 0 ? (
                <p className="text-xs text-muted-foreground">
                  รายใบมาจากบิลเงินสดเท่านั้น
                  {today.voucherUsedAmount > 0
                    ? ` — จ่าย CN ${formatBahtBi(today.voucherUsedAmount, true)}`
                    : ""}
                  {today.expenseCashOutAmount > 0
                    ? ` — เบิกเงิน ${formatBahtBi(today.expenseCashOutAmount, true)}`
                    : ""}{" "}
                  ไม่แยกรายใบ
                </p>
              ) : null}
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="px-3 py-2">มูลค่า</th>
                  <th className="px-3 py-2 text-right">รับเข้า</th>
                  <th className="px-3 py-2 text-right">ทอนออก</th>
                  <th className="px-3 py-2 text-right">สุทธิจากบิล</th>
                  <th className="px-3 py-2 text-right">hopper ล่าสุด</th>
                </tr>
              </thead>
              <tbody>
                {denomRows.map((row) => (
                  <tr key={row.denom} className="border-t">
                    <td className="px-3 py-1.5">฿{row.denom}</td>
                    <td className="px-3 py-1.5 text-right">{row.inbound}</td>
                    <td className="px-3 py-1.5 text-right">{row.outbound}</td>
                    <td className="px-3 py-1.5 text-right">{row.net}</td>
                    <td
                      className={cn(
                        "px-3 py-1.5 text-right",
                        WATCH_DENOMS.has(row.denom) &&
                          row.hopper <= 10 &&
                          "font-medium text-amber-800",
                        WATCH_DENOMS.has(row.denom) &&
                          row.hopper <= 2 &&
                          "text-rose-700"
                      )}
                    >
                      {row.hopper}
                      {disabledDenoms.has(row.denom) ? (
                        <span className="ml-2 text-xs font-medium text-amber-800">ปิด</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="rounded-md border p-3">
            <div className="text-sm font-semibold">รายชั่วโมง</div>
            <div className="mt-2 grid grid-cols-6 gap-1 sm:grid-cols-12">
              {today.hourly.map((row) => (
                <div
                  key={row.hour}
                  className="rounded bg-slate-50 px-1 py-1 text-center"
                >
                  <div className="text-[10px] text-muted-foreground">
                    {String(row.hour).padStart(2, "0")}
                  </div>
                  <div className="text-xs font-medium">{row.count || "—"}</div>
                </div>
              ))}
            </div>
          </section>

          {today.exceptions.length > 0 ? (
            <section className="rounded-md border border-amber-200 bg-amber-50/40 p-3">
              <div className="text-sm font-semibold">
                รายการที่ขยับเงินสดผิดปกติ
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                {today.exceptions.map((row) => (
                  <li key={`${row.paymentNo}-${row.status}-${row.remark ?? ""}`}>
                    {row.paymentNo} · {row.status} ·{" "}
                    {formatPaymentType(row.paymentType)} ·{" "}
                    {formatBaht(row.totalPay)} / ทอน {formatBaht(row.changeAmount)}
                    {row.remark ? ` · ${row.remark}` : ""}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {(today.vouchers ?? []).length > 0 ? (
            <section className="rounded-md border overflow-x-auto">
              <div className="border-b px-3 py-2">
                <div className="text-sm font-semibold">ใบลดหนี้ / voucher</div>
                <p className="text-xs text-muted-foreground">
                  จ่ายแล้ว = เงินออกจากเครื่อง · ยกเลิกก่อนจ่าย = ยังไม่ใช้
                  voucher ไม่มีเงินเข้าเครื่อง
                </p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="px-3 py-2">สถานะ</th>
                    <th className="px-3 py-2">เวลา</th>
                    <th className="px-3 py-2">บิล CN</th>
                    <th className="px-3 py-2">Voucher</th>
                    <th className="px-3 py-2 text-right">มูลค่าใบ</th>
                    <th className="px-3 py-2 text-right">เงินขยับ</th>
                    <th className="px-3 py-2">ผู้ส่ง</th>
                  </tr>
                </thead>
                <tbody>
                  {today.vouchers.map((row) => {
                    const moved = row.cashMoved > 0;
                    const label =
                      row.cashMoved > 0
                        ? "จ่ายแล้ว · เงินออก"
                        : row.status === "pending"
                          ? "ค้าง · ยังไม่จ่าย"
                          : row.superseded
                            ? "ยกเลิกก่อนจ่าย (มีใบใหม่)"
                            : row.status === "cancelled" || row.status === "cancel"
                              ? "ยกเลิกก่อนจ่าย"
                              : row.status;
                    const movedBaht = row.cashMoved > 0 ? -row.cashMoved : 0;
                    return (
                      <tr
                        key={row.id}
                        className={cn("border-t", !moved && "text-muted-foreground")}
                      >
                        <td className="px-3 py-1.5">{label}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          {formatBangkokDateTime(row.at)}
                        </td>
                        <td className="px-3 py-1.5">{row.posBillNumber ?? "—"}</td>
                        <td className="px-3 py-1.5">{row.voucherNum ?? "—"}</td>
                        <td className="px-3 py-1.5 text-right">{formatBaht(row.amount)}</td>
                        <td className="px-3 py-1.5 text-right">
                          {moved ? formatBaht(movedBaht) : "฿0"}
                        </td>
                        <td className="px-3 py-1.5">{row.submittedByName ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ) : null}

          {(today.expenseCashReturns ?? []).length > 0 ? (
            <section className="rounded-md border overflow-x-auto">
              <div className="border-b px-3 py-2">
                <div className="text-sm font-semibold">คืนเงินเข้าตู้</div>
                <p className="text-xs text-muted-foreground">
                  เงินเหลือจากคำขอเบิกที่นำกลับเข้าเครื่อง · รวม{" "}
                  {formatBahtBi(today.expenseCashReturnIn, true)} (
                  {formatCount(today.expenseCashReturnCount)} รายการ) — นับในเงินสดเครื่อง
                  แต่หักออกจากยอดเทียบ PARTS9
                </p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="px-3 py-2">เวลา</th>
                    <th className="px-3 py-2">EXR</th>
                    <th className="px-3 py-2">คำขอเบิก</th>
                    <th className="px-3 py-2">เหตุผล</th>
                    <th className="px-3 py-2 text-right">ยอด</th>
                    <th className="px-3 py-2">Payment</th>
                    <th className="px-3 py-2">ผู้คืน</th>
                  </tr>
                </thead>
                <tbody>
                  {today.expenseCashReturns.map((row) => (
                    <tr key={row.id} className="border-t">
                      <td className="px-3 py-1.5 whitespace-nowrap">
                        {formatBangkokDateTime(row.at)}
                      </td>
                      <td className="px-3 py-1.5">
                        {row.returnShortCode != null
                          ? `EXR${row.returnShortCode}`
                          : "—"}
                      </td>
                      <td className="px-3 py-1.5">
                        {row.requestShortCode != null
                          ? `#${row.requestShortCode}`
                          : "—"}
                      </td>
                      <td
                        className="px-3 py-1.5 max-w-[14rem] truncate"
                        title={row.reason}
                      >
                        {row.reason}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        {formatBaht(row.amount)}
                      </td>
                      <td className="px-3 py-1.5">
                        {row.tigerPaymentNo ?? "—"}
                      </td>
                      <td className="px-3 py-1.5">
                        {row.returnerName ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}

          {(today.expenseCash ?? []).length > 0 ? (
            <section className="rounded-md border overflow-x-auto">
              <div className="border-b px-3 py-2">
                <div className="text-sm font-semibold">เบิกเงิน (แชทบอท)</div>
                <p className="text-xs text-muted-foreground">
                  ถอนแล้ว = เงินออกจากเครื่อง Tiger ตามคำขอเบิกเงิน · รวม{" "}
                  {formatBahtBi(today.expenseCashOutAmount, true)} (
                  {formatCount(today.expenseCashOutCount)} รายการ)
                </p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="px-3 py-2">สถานะ</th>
                    <th className="px-3 py-2">เวลา</th>
                    <th className="px-3 py-2">รหัส</th>
                    <th className="px-3 py-2">เหตุผล</th>
                    <th className="px-3 py-2">ผู้ขอ</th>
                    <th className="px-3 py-2">Voucher</th>
                    <th className="px-3 py-2 text-right">มูลค่า</th>
                    <th className="px-3 py-2 text-right">เงินขยับ</th>
                    <th className="px-3 py-2">ผู้อนุมัติ</th>
                  </tr>
                </thead>
                <tbody>
                  {today.expenseCash.map((row) => {
                    const moved = row.cashMoved > 0;
                    const label =
                      row.cashMoved > 0
                        ? "ถอนแล้ว · เงินออก"
                        : row.status === "pending"
                          ? "ค้าง · ยังไม่ถอน"
                          : row.superseded
                            ? "ยกเลิกก่อนถอน (มีใบใหม่)"
                            : row.status === "cancelled" || row.status === "cancel"
                              ? "ยกเลิกก่อนถอน"
                              : row.status;
                    const movedBaht = row.cashMoved > 0 ? -row.cashMoved : 0;
                    const code =
                      row.shortCode != null
                        ? `#${row.shortCode}`
                        : row.posBillNumber ?? "—";
                    return (
                      <tr
                        key={row.id}
                        className={cn("border-t", !moved && "text-muted-foreground")}
                      >
                        <td className="px-3 py-1.5">{label}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          {formatBangkokDateTime(row.at)}
                        </td>
                        <td className="px-3 py-1.5">{code}</td>
                        <td className="px-3 py-1.5 max-w-[14rem] truncate" title={row.reason}>
                          {row.reason}
                        </td>
                        <td className="px-3 py-1.5">{row.requesterName ?? "—"}</td>
                        <td className="px-3 py-1.5">{row.voucherNum ?? "—"}</td>
                        <td className="px-3 py-1.5 text-right">{formatBaht(row.amount)}</td>
                        <td className="px-3 py-1.5 text-right">
                          {moved ? formatBaht(movedBaht) : "฿0"}
                        </td>
                        <td className="px-3 py-1.5">{row.reviewedByName ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ) : null}

          <div ref={zReportRef}>
            {data?.dailyClose ? <ZReportPanel close={data.dailyClose} /> : null}
          </div>

          {lateBills.length > 0 ? (
            <p className="text-sm text-amber-800">
              มีรายการหลังปิดวัน {lateBills.length} บิล — ตัวเลขบนแท็บนี้รวมแล้ว
              แต่ Z-report ที่ปิดไว้ไม่เปลี่ยน
            </p>
          ) : null}

          <section className="rounded-md border overflow-x-auto">
            <div className="border-b px-3 py-2 text-sm font-semibold">บิลวันนี้</div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="px-3 py-2">สถานะ</th>
                  <th className="px-3 py-2">เวลา</th>
                  <th className="px-3 py-2">บิล POS</th>
                  <th className="px-3 py-2">Payment</th>
                  <th className="px-3 py-2">ช่องทาง</th>
                  <th className="px-3 py-2 text-right">ยอด</th>
                  <th className="px-3 py-2 text-right">รับ/ทอน</th>
                  <th className="px-3 py-2">ผู้ส่ง</th>
                </tr>
              </thead>
              <tbody>
                {today.bills.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">
                      ไม่มีรายการวันนี้
                    </td>
                  </tr>
                ) : (
                  today.bills.map((bill, index) => (
                    <tr
                      key={bill.tigerPaymentId ?? `${bill.paymentType}-${bill.paymentNo}-${index}`}
                      className="border-t cursor-pointer hover:bg-slate-50"
                      onClick={() => {
                        if (bill.externalTransfer) {
                          const slip = tigerPaySlipUrl(bill.externalTransfer.slipPath);
                          if (slip) window.open(slip, "_blank", "noopener,noreferrer");
                          return;
                        }
                        if (bill.tigerPaymentId == null) return;
                        const at = bill.at ?? "";
                        setSelected({
                          tiger_payment_id: bill.tigerPaymentId,
                          payment_no: bill.paymentNo ?? "",
                          payment_type: bill.paymentType,
                          status: bill.status,
                          amount: bill.amount,
                          total_pay: bill.totalPay,
                          change_amount: bill.changeAmount,
                          ref_no_1: null,
                          ref_no_2: null,
                          note: null,
                          remark: null,
                          shop_code: shop,
                          shop_name: null,
                          branch_name: null,
                          tiger_created_at: bill.at,
                          tiger_updated_at: bill.at,
                          first_received_at: at,
                          last_received_at: at,
                          last_event_id: null,
                        });
                        setDetailOpen(true);
                      }}
                    >
                      <td className="px-3 py-1.5">
                        <TigerPayStatusBadge status={bill.status} />
                      </td>
                      <td className="px-3 py-1.5 whitespace-nowrap">
                        {formatBangkokDateTime(bill.at)}
                      </td>
                      <td className="px-3 py-1.5">{bill.posBillNumber ?? "—"}</td>
                      <td className="px-3 py-1.5">{bill.paymentNo}</td>
                      <td className="px-3 py-1.5">
                        {formatPaymentType(bill.paymentType)}
                        {bill.reversedByWithdraw ? (
                          <Badge
                            variant="outline"
                            className="ml-1 border-rose-200 bg-rose-50 text-rose-900"
                          >
                            ถอนคืนแล้ว
                          </Badge>
                        ) : null}
                        {bill.withdraw?.note ? (
                          <span className="ml-1 text-xs text-muted-foreground">
                            {bill.withdraw.note}
                          </span>
                        ) : null}
                        {bill.expenseCashReturn ? (
                          <Badge
                            variant="outline"
                            className="ml-1 border-rose-200 bg-rose-50 text-rose-900"
                          >
                            คืนเข้าตู้
                            {bill.expenseCashReturn.requestShortCode != null
                              ? ` #${bill.expenseCashReturn.requestShortCode}`
                              : ""}
                          </Badge>
                        ) : null}
                        {bill.externalTransfer?.flagged ? (
                          <Badge
                            variant="outline"
                            className="ml-1 border-amber-200 bg-amber-50 text-amber-900"
                          >
                            รอตรวจ
                          </Badge>
                        ) : null}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        {formatBaht(bill.amount)}
                        {bill.cashFloorRemainder > 0 ? (
                          <div className="text-xs text-amber-800">
                            POS {formatBaht(bill.posAmount)} · ปัดลง{" "}
                            {formatBaht(bill.cashFloorRemainder)}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        {formatBaht(bill.totalPay)} / {formatBaht(bill.changeAmount)}
                      </td>
                      <td className="px-3 py-1.5">{bill.submittedByName ?? "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
          </div>
        </>
      ) : null}

      <TigerPayTransactionDetail
        open={detailOpen}
        onOpenChange={setDetailOpen}
        selected={selected}
      />
    </div>
  );
}
