"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import {
  BadgeCheck,
  Camera,
  Check,
  ChevronDown,
  Columns3,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Loader2,
  Receipt,
  RefreshCw,
  Upload,
  Wallet,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

import { formatBaht, formatCount } from "@/lib/bi/sales-format";
import SalesKpiCard from "@/components/bi/sales/SalesKpiCard";
import SalesBillDetailDialog, {
  type SalesBillTarget,
} from "@/components/sales/SalesBillDetailDialog";
import ToBillDialog from "@/components/sales/ToBillDialog";
import { cn } from "@/lib/utils";
import VatOnlineBillSheet from "@/components/vat/VatOnlineBillSheet";
import VatReceiptSheet from "@/components/vat/VatReceiptSheet";
import VatWarehouseSyncBar from "@/components/vat/VatWarehouseSyncBar";
import { isGeneratedVatBill } from "@/lib/vat/generated-bill";
import { isOnlineTaxVatBill } from "@/lib/vat/online-bill";
import {
  VAT_FILE_ACCEPT_ATTR,
  isVatUploadCandidate,
  prepareVatUploadFile,
  VatUploadPrepareError,
} from "@/lib/vat/prepare-upload-file";
import {
  compareVatRegisterRows,
  filterVatDocTrackingRows,
  filterVatRegisterBySheets,
  filterVatRegisterRows,
  groupVatRowsByParty,
  isIssuedToBill,
  summarizeVatRegister,
  summarizeVatRegisterMoney,
  fullInvoiceLineKey,
  monthStartIso,
  purchaseShowsBnRef,
  pruneVatSheetSelection,
  splitInclusiveVat,
  tadRefFromToRemark,
  toggleVatSheetSelection,
  resolveVatReceiptDate,
  vatAccountingMonth,
  vatBillDrill,
  vatCanSetDocMonth,
  vatDocumentDate,
  vatTaxPeriodMonth,
  VAT_DOC_MONTH_REQUIRES_INVOICE,
  VAT_DOC_TRACK_FROM,
  vatDocTrackingManualOnly,
  vatDocTrackingOutstanding,
  summarizeVatDocTracking,
  vatInvoiceCount,
  vatInvoiceLabel,
  vatInvoiceOutstanding,
  vatLineKey,
  vatReceiptDateFromUpload,
  vatReceiptOutstanding,
  vatRegisterCanceled,
  vatRegisterExcludedFromTotals,
  vatTaxIdReviewLabel,
  vatRegisterInDateRange,
  vatRegisterInUploadDateRange,
  vatRegisterMatchesQuery,
  vatRegisterSheetTabs,
  vatReportingMonth,
  vatRequiresReceipt,
  vatSheetLabel,
  vatSheetSelectionExportParam,
  vatSheetSelectionHasAny,
  vatSheetSelectionIsAll,
  vatTracksPayment,
  type VatAccountUseFilter,
  type VatDocTrackKind,
  type VatExpenseImage,
  type VatFileKind,
  type VatPaidStatus,
  type VatRegisterFile,
  type VatRegisterKpiKey,
  type VatRegisterRow,
  type VatRegisterSide,
  type VatSheetSelection,
} from "@/lib/vat/register";
import {
  isVatRegisterColumnId,
  visibleVatRegisterColumns,
  vatRegisterFooterPieces,
  VAT_REGISTER_COLUMNS,
  type VatRegisterColumnId,
} from "@/lib/vat/table-columns";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const COLUMN_STORAGE_KEY = "kcw-vat-register-columns";

type BranchFilter = "ALL" | "HQ" | "SYP";
type SideFilter = "ALL" | VatRegisterSide;
type ViewFilter = "BOOK" | "DOC" | "TRACK";
type TrackKindFilter = "ALL" | VatDocTrackKind;
const PAGE_SIZE = 100;

function readHiddenColumns(): VatRegisterColumnId[] {
  try {
    const raw = window.localStorage.getItem(COLUMN_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isVatRegisterColumnId);
  } catch {
    return [];
  }
}

function thaiDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-");
  if (!year || !month || !day) return iso;
  return `${day}/${month}/${Number(year) + 543}`;
}

function thaiMonthYear(isoMonth: string): string {
  const [year, month] = isoMonth.slice(0, 7).split("-");
  if (!year || !month) return isoMonth;
  return `${month}/${Number(year) + 543}`;
}

function partyHeading(side: VatRegisterSide): string {
  return side === "purchase" ? "ชื่อผู้ขายสินค้า" : "ชื่อผู้ซื้อสินค้า";
}

function moneyColumn(id: VatRegisterColumnId): boolean {
  return id === "before" || id === "vat" || id === "after";
}

function plainNowrap(id: VatRegisterColumnId): boolean {
  return id === "date" || id === "bill" || id === "taxId" || id === "status";
}

function vatCell(id: VatRegisterColumnId, row: VatRegisterRow, index: number): ReactNode {
  switch (id) {
    case "index":
      return index + 1;
    case "date":
      {
        const documentDate = vatDocumentDate(row);
        const bill = thaiDate(documentDate);
        const documentMonth = documentDate.slice(0, 7);
        const taxMonth = vatTaxPeriodMonth(row);
        const acctMonth =
          row.accounting_month?.slice(0, 7) ?? row.doc_month?.slice(0, 7) ?? null;
        const showTaxPeriod = Boolean(taxMonth && documentMonth && taxMonth !== documentMonth);
        const showDocMonth = Boolean(acctMonth && acctMonth !== documentMonth);
        if (!showTaxPeriod && !showDocMonth) return bill;
        return (
          <span className="inline-flex flex-col leading-tight">
            <span>{bill}</span>
            {showTaxPeriod && taxMonth ? (
              <span className="text-[11px] text-slate-600">
                งวดภาษี: {thaiMonthYear(taxMonth)}
              </span>
            ) : null}
            {showDocMonth && acctMonth ? (
              <span className="text-[11px] text-amber-700">
                เอกสารบัญชี: {thaiMonthYear(acctMonth)}
              </span>
            ) : null}
          </span>
        );
      }
    case "bill":
      return <BillNumber row={row} />;
    case "party":
      return (
        <span className="block max-w-[16rem]">
          <PartyLines row={row} />
        </span>
      );
    case "taxId": {
      const review = vatTaxIdReviewLabel(row);
      if (review) {
        return (
          <span className="text-xs font-medium text-amber-700" title={row.tax_id_note ?? undefined}>
            {review}
          </span>
        );
      }
      if (row.tax_id_status === "registry") {
        return (
          <span className="inline-flex flex-col leading-tight" title={row.tax_id_note ?? undefined}>
            <span>{row.tax_id}</span>
            <span className="text-[11px] text-slate-500">จากทะเบียนเจ้าหนี้</span>
          </span>
        );
      }
      return row.tax_id || "—";
    }
    case "before":
    case "vat":
    case "after": {
      const value =
        id === "before" ? row.before_vat : id === "vat" ? row.vat : row.after_vat;
      if (!row.amount_overridden) return formatBaht(value, true);
      return (
        <span className="inline-flex flex-col items-end leading-tight">
          <span>{formatBaht(value, true)}</span>
          <span className="text-[11px] text-amber-700">แก้ตามเอกสาร</span>
        </span>
      );
    }
    case "detail":
      return (
        <span className="block max-w-[14rem] truncate" title={row.detail ?? undefined}>
          {row.detail || "—"}
        </span>
      );
    case "status":
      if (vatRegisterCanceled(row)) {
        return <span className="font-medium text-red-600">ยกเลิก</span>;
      }
      return paymentLabel(row) ?? "—";
    case "docs":
      {
        const label = documentLabel(row);
        const uploaded =
          row.first_uploaded_at && row.last_uploaded_at
            ? row.first_uploaded_at.slice(0, 10) === row.last_uploaded_at.slice(0, 10)
              ? `อัปโหลด: ${thaiDate(row.first_uploaded_at)}`
              : `อัปโหลด: ${thaiDate(row.first_uploaded_at)} – ${thaiDate(row.last_uploaded_at)}`
            : row.first_uploaded_at
              ? `อัปโหลด: ${thaiDate(row.first_uploaded_at)}`
              : null;
        if (!uploaded) return label;
        return (
          <span className="inline-flex flex-col leading-tight">
            <span>{label}</span>
            <span className="text-[11px] text-slate-500">{uploaded}</span>
          </span>
        );
      }
  }
}

export default function VatRegisterPage({ readOnly = false }: { readOnly?: boolean }) {
  const initialMonth = vatReportingMonth();
  const [month, setMonth] = useState(initialMonth);
  /** Empty = no bill-date limit (default); month filter alone applies. */
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  /** Empty = no upload-date limit (default). */
  const [uploadFrom, setUploadFrom] = useState("");
  const [uploadTo, setUploadTo] = useState("");
  const [branch, setBranch] = useState<BranchFilter>("ALL");
  const [side, setSide] = useState<SideFilter>("ALL");
  const [view, setView] = useState<ViewFilter>("BOOK");
  const [trackKind, setTrackKind] = useState<TrackKindFilter>("ALL");
  const [selectedSheets, setSelectedSheets] = useState<VatSheetSelection>("ALL");
  const [kpiOpen, setKpiOpen] = useState(true);
  /** Date-range / accounting-use filters stay collapsed unless the user opens them. */
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  /** Default USED = hide accounting_unused rows; ALL / UNUSED override. */
  const [accountUse, setAccountUse] = useState<VatAccountUseFilter>("USED");
  const [kpi, setKpi] = useState<VatRegisterKpiKey | null>(null);
  const [rows, setRows] = useState<VatRegisterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Supporting docs (expense images / picks) failed — DOC totals may under-count. */
  const [incomplete, setIncomplete] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [selected, setSelected] = useState<VatRegisterRow | null>(null);
  const [addOldOpen, setAddOldOpen] = useState(false);
  const [hiddenColumns, setHiddenColumns] = useState<VatRegisterColumnId[]>([]);
  const [columnsHydrated, setColumnsHydrated] = useState(false);
  const [query, setQuery] = useState("");
  const [savingUse, setSavingUse] = useState<ReadonlySet<string>>(new Set());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const loadSeq = useRef(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setError(null);
    setIncomplete(false);
    try {
      if (view === "TRACK") {
        const params = new URLSearchParams();
        if (branch !== "ALL") params.set("branch", branch);
        if (side !== "ALL") params.set("side", side);
        const res = await fetch(`/api/vat/register/outstanding?${params.toString()}`, {
          cache: "no-store",
          signal,
        });
        const json = (await res.json().catch(() => null)) as {
          rows?: VatRegisterRow[];
          incomplete?: boolean;
          error?: string;
          detail?: string;
        } | null;
        if (signal?.aborted || seq !== loadSeq.current) return;
        if (!res.ok || !json) {
          const base = json?.error || `โหลดรายการค้างไม่สำเร็จ (${res.status})`;
          const detail = json?.detail?.trim();
          throw new Error(detail ? `${base} (${detail})` : base);
        }
        setRows(json.rows ?? []);
        setIncomplete(json.incomplete === true);
      } else {
        const params = new URLSearchParams({ month });
        if (branch !== "ALL") params.set("branch", branch);
        if (side !== "ALL") params.set("side", side);
        if (view === "DOC") params.set("view", "doc");
        const res = await fetch(`/api/vat/register?${params.toString()}`, {
          cache: "no-store",
          signal,
        });
        const json = (await res.json().catch(() => null)) as {
          rows?: VatRegisterRow[];
          incomplete?: boolean;
          error?: string;
        } | null;
        if (signal?.aborted || seq !== loadSeq.current) return;
        if (!res.ok || !json) {
          throw new Error(json?.error || `โหลดรายงานไม่สำเร็จ (${res.status})`);
        }
        setRows(json.rows ?? []);
        setIncomplete(json.incomplete === true);
      }
      setUpdatedAt(new Date());
      setPage(1);
    } catch (err) {
      if (signal?.aborted || seq !== loadSeq.current) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setRows([]);
      setIncomplete(false);
      setError(err instanceof Error ? err.message : "โหลดรายงานไม่สำเร็จ");
    } finally {
      if (!signal?.aborted && seq === loadSeq.current) setLoading(false);
    }
  }, [month, branch, side, view]);

  useEffect(() => {
    const ac = new AbortController();
    void load(ac.signal);
    return () => ac.abort();
  }, [load]);

  /** Totals/KPI/Excel only when a complete load finished (not mid-flight / incomplete). */
  const totalsReady = !loading && !error && !incomplete;

  useEffect(() => {
    setHiddenColumns(readHiddenColumns());
    setColumnsHydrated(true);
  }, []);

  useEffect(() => {
    if (!columnsHydrated) return;
    try {
      window.localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(hiddenColumns));
    } catch {
      // private mode / disabled storage
    }
  }, [columnsHydrated, hiddenColumns]);

  const sheets = useMemo(() => {
    const observed = Array.from(new Set(rows.map((row) => row.sheet)));
    return vatRegisterSheetTabs({ sheets: observed, side, branch });
  }, [rows, side, branch]);

  useEffect(() => {
    setSelectedSheets((current) => pruneVatSheetSelection(current, sheets));
  }, [sheets]);

  const allSheetsSelected = vatSheetSelectionIsAll(selectedSheets, sheets);
  const hasSheetSelection = vatSheetSelectionHasAny(selectedSheets);

  const tracking = view === "TRACK";

  const sheetRows = useMemo(() => {
    const filtered = filterVatRegisterBySheets(rows, selectedSheets);
    return [...filtered].sort(compareVatRegisterRows);
  }, [rows, selectedSheets]);

  const datedRows = useMemo(
    () =>
      tracking
        ? sheetRows
        : sheetRows.filter(
            (row) =>
              vatRegisterInDateRange(row, dateFrom, dateTo) &&
              vatRegisterInUploadDateRange(row, uploadFrom, uploadTo)
          ),
    [sheetRows, dateFrom, dateTo, uploadFrom, uploadTo, tracking]
  );

  const inUseRows = useMemo(
    () => datedRows.filter((row) => !vatRegisterExcludedFromTotals(row)),
    [datedRows]
  );
  const kpis = useMemo(() => summarizeVatRegister(inUseRows), [inUseRows]);
  const taxReviewRows = useMemo(
    () => inUseRows.filter((row) => vatTaxIdReviewLabel(row) !== null),
    [inUseRows]
  );
  const showPayment =
    selectedSheets === "ALL" ||
    (selectedSheets.size > 0 && [...selectedSheets].some((name) => vatTracksPayment(name)));
  const showReceipts =
    selectedSheets === "ALL" ||
    (selectedSheets.size > 0 && [...selectedSheets].some((name) => vatRequiresReceipt(name)));
  const shownColumns = useMemo(
    () => visibleVatRegisterColumns(hiddenColumns, showPayment),
    [hiddenColumns, showPayment]
  );

  function setColumnVisible(id: VatRegisterColumnId, nextVisible: boolean) {
    setHiddenColumns((current) => {
      const availableIds = VAT_REGISTER_COLUMNS.filter(
        (column) => !("paymentOnly" in column && column.paymentOnly) || showPayment
      ).map((column) => column.id);
      let visibleIds = availableIds.filter((columnId) => !current.includes(columnId));
      if (visibleIds.length === 0) visibleIds = [...availableIds];
      const nextVisibleIds = nextVisible
        ? Array.from(new Set([...visibleIds, id]))
        : visibleIds.filter((columnId) => columnId !== id);
      if (nextVisibleIds.length === 0) return current;
      const unavailableHidden = current.filter((columnId) => !availableIds.includes(columnId));
      const nextHidden = availableIds.filter((columnId) => !nextVisibleIds.includes(columnId));
      return [...unavailableHidden, ...nextHidden];
    });
  }

  useEffect(() => {
    if (!showPayment && kpi === "unpaid") setKpi(null);
    if (!showReceipts && kpi === "missing_receipt") setKpi(null);
  }, [showPayment, showReceipts, kpi]);

  const trackSummary = useMemo(
    () =>
      tracking
        ? summarizeVatDocTracking(
            filterVatDocTrackingRows(datedRows, { kind: "ALL", query })
          )
        : null,
    [tracking, datedRows, query]
  );

  const visible = useMemo(() => {
    if (tracking) {
      return filterVatDocTrackingRows(datedRows, { kind: trackKind, query });
    }
    return filterVatRegisterRows(datedRows, { query, kpi, accountUse });
  }, [datedRows, query, kpi, accountUse, tracking, trackKind]);

  const partyGroups = useMemo(
    () => (tracking ? groupVatRowsByParty(visible) : []),
    [tracking, visible]
  );

  useEffect(() => {
    setPage(1);
  }, [
    dateFrom,
    dateTo,
    uploadFrom,
    uploadTo,
    accountUse,
    selectedSheets,
    query,
    kpi,
    trackKind,
    tracking,
  ]);

  // Money + unused count follow date/sheet/search/KPI, not the account-use list
  // filter — so default "บัญชีใช้" still shows “ไม่รวม X ที่บัญชีไม่ใช้”.
  const totalsScope = useMemo(
    () => (tracking ? [] : filterVatRegisterRows(datedRows, { query, kpi })),
    [tracking, datedRows, query, kpi]
  );
  const totals = useMemo(() => summarizeVatRegisterMoney(totalsScope), [totalsScope]);
  const moreFilterCount = useMemo(() => {
    let count = 0;
    if (accountUse !== "USED") count += 1;
    if (dateFrom || dateTo) count += 1;
    if (uploadFrom || uploadTo) count += 1;
    return count;
  }, [accountUse, dateFrom, dateTo, uploadFrom, uploadTo]);
  const hasMoreFilters = moreFilterCount > 0;
  const moreFilterSummary = useMemo(
    () =>
      describeMoreFilters({
        accountUse,
        dateFrom,
        dateTo,
        uploadFrom,
        uploadTo,
      }),
    [accountUse, dateFrom, dateTo, uploadFrom, uploadTo]
  );

  function clearMoreFilters() {
    setAccountUse("USED");
    setDateFrom("");
    setDateTo("");
    setUploadFrom("");
    setUploadTo("");
  }

  function showAccountingUnusedRows() {
    setAccountUse("UNUSED");
    setKpi(null);
    setMoreFiltersOpen(true);
  }
  const pageCount = useMemo(
    () => Math.max(1, Math.ceil(visible.length / PAGE_SIZE)),
    [visible]
  );
  const pagedVisible = useMemo(
    () => visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [visible, page]
  );

  useEffect(() => {
    if (page > pageCount) {
      setPage(pageCount);
    }
  }, [page, pageCount]);

  const headingSide: VatRegisterSide =
    side === "purchase" || sheetRows.every((row) => row.side === "purchase")
      ? "purchase"
      : "sales";

  async function downloadExcel() {
    if (!hasSheetSelection) {
      setDownloadError("เลือกประเภทเอกสารก่อนดาวน์โหลด");
      return;
    }
    if (!totalsReady) {
      setDownloadError(
        loading
          ? "กำลังโหลดข้อมูล — รอให้ครบก่อนดาวน์โหลด"
          : "ข้อมูลยังไม่ครบ — รีเฟรชแล้วลองดาวน์โหลดอีกครั้ง"
      );
      return;
    }
    setDownloading(true);
    setDownloadError(null);
    try {
      const params = new URLSearchParams({ month });
      if (branch !== "ALL") params.set("branch", branch);
      if (side !== "ALL") params.set("side", side);
      if (view === "DOC") params.set("view", "doc");
      if (dateFrom) params.set("from", dateFrom);
      if (dateTo) params.set("to", dateTo);
      if (uploadFrom) params.set("uploadFrom", uploadFrom);
      if (uploadTo) params.set("uploadTo", uploadTo);
      const exportSheets = vatSheetSelectionExportParam(selectedSheets, sheets);
      if (exportSheets) params.set("sheets", exportSheets.join(","));
      const res = await fetch(`/api/vat/register/export?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(json?.error || "ดาวน์โหลดไม่สำเร็จ");
      }
      const blob = await res.blob();
      const match = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "");
      const filename = match?.[1] ?? `vat_reports_${month}.xlsx`;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "ดาวน์โหลดไม่สำเร็จ");
    } finally {
      setDownloading(false);
    }
  }

  function toggleKpi(key: VatRegisterKpiKey) {
    setKpi((current) => (current === key ? null : key));
  }

  function patchRow(lineKey: string, patch: Partial<VatRegisterRow>) {
    setRows((current) =>
      current.flatMap((row) => {
        if (row.line_key !== lineKey) return [row];
        const next = { ...row, ...patch };
        if (tracking && !vatDocTrackingOutstanding(next)) return [];
        return [next];
      })
    );
    setSelected((current) => {
      if (!current || current.line_key !== lineKey) return current;
      const next = { ...current, ...patch };
      if (tracking && !vatDocTrackingOutstanding(next)) return null;
      return next;
    });
  }

  async function setAccountingUnused(row: VatRegisterRow, unused: boolean) {
    if (
      readOnly ||
      row.full_invoice_docno ||
      unused === row.accounting_unused ||
      savingUse.has(row.line_key)
    ) {
      return;
    }
    setSaveError(null);
    setSavingUse((current) => new Set(current).add(row.line_key));
    patchRow(row.line_key, { accounting_unused: unused });
    try {
      const res = await fetch(`/api/vat/register/${row.line_key}/use`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch: row.branch,
          side: row.side,
          sheet: row.sheet,
          billNo: row.bill_no,
          billDate: row.bill_date,
          sourceRef: row.source_ref,
          reportMonth: row.report_month,
          accountingUnused: unused,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "บันทึกไม่สำเร็จ");
    } catch (err) {
      patchRow(row.line_key, { accounting_unused: !unused });
      setSaveError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setSavingUse((current) => {
        const next = new Set(current);
        next.delete(row.line_key);
        return next;
      });
    }
  }

  const excelDisabled = downloading || !hasSheetSelection || !totalsReady;
  const excelTitle = !hasSheetSelection
    ? "เลือกประเภทเอกสารก่อนดาวน์โหลด"
    : loading
      ? "กำลังโหลดข้อมูล — รอให้ครบก่อนดาวน์โหลด"
      : incomplete
        ? "ข้อมูลยังไม่ครบ — รีเฟรชแล้วลองดาวน์โหลดอีกครั้ง"
        : "ไฟล์เดียวกับรายงานที่ส่งขึ้น Google Drive ตามเดือน สาขา และประเภทที่เลือก";

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-[1400px] flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold text-slate-900">
            {tracking ? "ติดตามเอกสารค้างรับ" : "รายงานภาษีขาย / ภาษีซื้อ"}
          </h1>
          <p className="text-sm text-slate-600">
            {tracking
              ? "ค้างใบกำกับจาก 1 พ.ย. 2569 · ค้างใบเสร็จตามวันที่จ่าย · แนบครบแล้วหลุดจากคิวอัตโนมัติ"
              : readOnly
                ? "ดูได้อย่างเดียว"
                : "เล่มเดียวกับรายงาน Excel แนบใบกำกับได้ ส่วน TO / TAR และ TAD·CNTAD (ตั้งแต่ 1 พ.ย. 2569) ใช้เอกสารจากระบบ ไม่ต้องอัปโหลด ขาย TD กับซื้อเครดิตแนบใบเสร็จด้วย ติ๊กรายการที่บัญชีไม่ใช้ ยอดรวมจะนับเฉพาะรายการที่ใช้งาน"}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span>
              {updatedAt
                ? `อัปเดตล่าสุด ${formatUpdatedAt(updatedAt)}`
                : loading
                  ? "กำลังโหลด…"
                  : "ยังไม่มีข้อมูล"}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={loading}
              onClick={() => void load()}
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              รีเฟรช
            </Button>
          </div>
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:items-end">
          <VatWarehouseSyncBar
            canSync={!readOnly}
            onSynced={() => void load()}
          />
          {tracking ? null : (
            <Button
              type="button"
              variant="outline"
              disabled={excelDisabled}
              title={excelTitle}
              onClick={() => void downloadExcel()}
            >
              {downloading ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />}
              ดาวน์โหลด Excel
            </Button>
          )}
        </div>
      </div>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
        <div className="flex flex-col gap-3">
          <FilterSegmented
            label="ประเภทภาษี"
            value={side}
            onChange={(value) => setSide(value as SideFilter)}
            options={[
              ["ALL", "ทั้งหมด"],
              ["sales", "ภาษีขาย"],
              ["purchase", "ภาษีซื้อ"],
            ]}
          />

          <FilterSegmented
            label="มุมมอง"
            value={view}
            onChange={(value) => setView(value as ViewFilter)}
            options={[
              ["BOOK", "เดือนเอกสาร"],
              ["DOC", "ส่งบัญชี"],
              ["TRACK", "ติดตามเอกสาร"],
            ]}
            wide
          />

          {tracking ? (
            <div className="flex flex-col gap-1 text-sm">
              <span className="text-slate-600">รายการค้าง</span>
              <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
                สะสมข้ามเดือน · ใบกำกับจาก 1 พ.ย. 2569 · ใบเสร็จตามวันที่จ่าย
              </p>
            </div>
          ) : (
            <label className="flex max-w-xs flex-col gap-1 text-sm">
              <span className="text-slate-600">
                {view === "DOC" ? "เดือนเอกสารบัญชี" : "เดือนรายงาน"}
              </span>
              <Input
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
                className="w-full"
              />
            </label>
          )}

          <FilterRadio
            name="branch"
            label="สาขา"
            value={branch}
            onChange={(value) => setBranch(value as BranchFilter)}
            options={[
              ["ALL", "ทั้งหมด"],
              ["HQ", "สำนักงานใหญ่"],
              ["SYP", "สาขา 00003"],
            ]}
          />

          <label className="flex max-w-xl flex-col gap-1 text-sm">
            <span className="text-slate-600">ค้นหาบิล</span>
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="เลขที่บิล ชื่อคู่ค้า หรือเลขผู้เสียภาษี"
            />
          </label>

          {tracking ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
              <FilterSegmented
                label="ประเภทค้าง"
                value={trackKind}
                onChange={(value) => setTrackKind(value as TrackKindFilter)}
                options={[
                  [
                    "ALL",
                    trackSummary
                      ? `ทั้งหมด (${trackSummary.total.toLocaleString("th-TH")})`
                      : "ทั้งหมด",
                  ],
                  [
                    "invoice",
                    trackSummary
                      ? `ค้างใบกำกับ (${trackSummary.missingInvoice.toLocaleString("th-TH")})`
                      : "ค้างใบกำกับ",
                  ],
                  [
                    "receipt",
                    trackSummary
                      ? `ค้างใบเสร็จ (${trackSummary.missingReceipt.toLocaleString("th-TH")})`
                      : "ค้างใบเสร็จ",
                  ],
                ]}
              />
              {readOnly ? null : (
                <Button type="button" variant="outline" onClick={() => setAddOldOpen(true)}>
                  เพิ่มเอกสารเก่า
                </Button>
              )}
            </div>
          ) : null}
        </div>

        {tracking ? null : (
        <div className="border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              className="inline-flex items-center gap-1 text-sm font-medium text-slate-900"
              aria-expanded={moreFiltersOpen}
              onClick={() => setMoreFiltersOpen((open) => !open)}
            >
              ตัวกรองเพิ่มเติม
              {hasMoreFilters ? (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-amber-900 ring-1 ring-amber-200">
                  {moreFilterCount}
                </span>
              ) : null}
              <ChevronDown
                className={cn(
                  "h-4 w-4 text-slate-500 transition-transform",
                  moreFiltersOpen && "rotate-180"
                )}
              />
            </button>
            {hasMoreFilters ? (
              <span className="inline-flex flex-wrap items-center gap-2 text-xs text-amber-800">
                <span className="text-slate-600">{moreFilterSummary}</span>
                <button
                  type="button"
                  className="font-medium text-slate-700 underline-offset-2 hover:underline"
                  onClick={clearMoreFilters}
                >
                  ล้างตัวกรองเพิ่มเติม
                </button>
              </span>
            ) : null}
          </div>
          {moreFiltersOpen ? (
            <div className="mt-3 flex flex-col gap-3">
              <FilterSegmented
                label="การใช้บัญชี"
                value={accountUse}
                onChange={(value) => setAccountUse(value as VatAccountUseFilter)}
                options={[
                  ["ALL", "ทั้งหมด"],
                  ["USED", "บัญชีใช้"],
                  ["UNUSED", "บัญชีไม่ใช้"],
                ]}
              />
              <fieldset className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
                <legend className="px-1 text-xs font-medium text-slate-600">วันที่บิล</legend>
                <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-slate-600">จาก</span>
                    <Input
                      type="date"
                      value={dateFrom}
                      max={dateTo || undefined}
                      onChange={(event) => setDateFrom(event.target.value)}
                      className="w-full bg-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-slate-600">ถึง</span>
                    <Input
                      type="date"
                      value={dateTo}
                      min={dateFrom || undefined}
                      onChange={(event) => setDateTo(event.target.value)}
                      className="w-full bg-white"
                    />
                  </label>
                </div>
              </fieldset>
              <fieldset className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
                <legend className="px-1 text-xs font-medium text-slate-600">
                  วันที่อัปโหลด
                </legend>
                <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-slate-600">จาก</span>
                    <Input
                      type="date"
                      value={uploadFrom}
                      max={uploadTo || undefined}
                      onChange={(event) => setUploadFrom(event.target.value)}
                      className="w-full bg-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-slate-600">ถึง</span>
                    <Input
                      type="date"
                      value={uploadTo}
                      min={uploadFrom || undefined}
                      onChange={(event) => setUploadTo(event.target.value)}
                      className="w-full bg-white"
                    />
                  </label>
                </div>
              </fieldset>
              {hasMoreFilters ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    className="text-sm font-medium text-slate-700 underline-offset-2 hover:underline"
                    onClick={clearMoreFilters}
                  >
                    ล้างตัวกรองเพิ่มเติม
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        )}
      </section>

      {tracking ? null : (
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-4">
          <button
            type="button"
            className="flex shrink-0 items-center gap-1 text-left text-sm font-medium text-slate-900"
            aria-expanded={kpiOpen}
            onClick={() => setKpiOpen((open) => !open)}
          >
            สรุปเดือนนี้
            <ChevronDown
              className={cn("h-4 w-4 text-slate-500 transition-transform", kpiOpen && "rotate-180")}
            />
          </button>
          {!totalsReady ? (
            <div
              className="grid w-full grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-end"
              aria-busy="true"
              aria-label="กำลังโหลดยอดรวม"
            >
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="flex min-w-0 flex-col gap-1 sm:min-w-[7.5rem]">
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className="h-5 w-24" />
                </div>
              ))}
            </div>
          ) : (
            <dl
              className="grid w-full grid-cols-1 gap-x-6 gap-y-2 text-sm min-[420px]:grid-cols-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-end"
              aria-label="ยอดรวมตามตัวกรอง"
            >
              <SummaryFigure
                label="จำนวนรายการ"
                value={formatCount(totals.used)}
                unused={totals.unused}
                onShowUnused={showAccountingUnusedRows}
              />
              <SummaryFigure
                label="มูลค่าก่อน VAT"
                value={formatBaht(totals.before, true)}
                amount={totals.before}
              />
              <SummaryFigure
                label="ภาษีมูลค่าเพิ่ม"
                value={formatBaht(totals.vat, true)}
                amount={totals.vat}
              />
              <SummaryFigure
                label="ยอดสุทธิ"
                value={formatBaht(totals.after, true)}
                amount={totals.after}
                strong
              />
            </dl>
          )}
        </div>
        {kpiOpen ? (
          <div className="grid gap-3 border-t border-slate-100 px-3 py-3 sm:grid-cols-2 xl:grid-cols-4">
            {!totalsReady ? (
              Array.from({ length: showReceipts && showPayment ? 4 : showReceipts || showPayment ? 3 : 2 }, (_, index) => (
                <Skeleton key={index} className="h-24 rounded-xl" />
              ))
            ) : (
              <>
                {showReceipts ? (
                  <KpiFilterCard
                    title="ใบเสร็จที่ยังไม่มี"
                    value={formatCount(kpis.missingReceipts)}
                    hint={formatBaht(kpis.missingReceiptAmount, true)}
                    icon={<Receipt className="h-4 w-4" />}
                    pressed={kpi === "missing_receipt"}
                    alert={kpis.missingReceipts > 0}
                    onClick={() => toggleKpi("missing_receipt")}
                  />
                ) : null}
                <KpiFilterCard
                  title="ใบกำกับที่ยังไม่มี"
                  value={formatCount(kpis.missingInvoices)}
                  hint={formatBaht(kpis.missingInvoiceAmount, true)}
                  icon={<FileText className="h-4 w-4" />}
                  pressed={kpi === "missing_invoice"}
                  alert={kpis.missingInvoices > 0}
                  onClick={() => toggleKpi("missing_invoice")}
                />
                {showPayment ? (
                  <KpiFilterCard
                    title="ยังไม่จ่าย"
                    value={formatCount(kpis.unpaid)}
                    hint={formatBaht(kpis.unpaidAmount, true)}
                    icon={<Wallet className="h-4 w-4" />}
                    pressed={kpi === "unpaid"}
                    onClick={() => toggleKpi("unpaid")}
                  />
                ) : null}
                <KpiFilterCard
                  title="เอกสารครบ"
                  value={`${kpis.completePct}%`}
                  hint={`${formatCount(kpis.complete)} / ${formatCount(kpis.total)} รายการ`}
                  icon={<BadgeCheck className="h-4 w-4" />}
                  pressed={kpi === "complete"}
                  onClick={() => toggleKpi("complete")}
                />
              </>
            )}
          </div>
        ) : null}
      </section>
      )}

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        <SheetButton active={allSheetsSelected} onClick={() => setSelectedSheets("ALL")}>
          ทั้งหมด
        </SheetButton>
        {sheets.map((name) => {
          // When "ทั้งหมด" is active, only that chip is highlighted; type chips
          // get ✓/fill once the user narrows to a multi-select subset.
          const active =
            !allSheetsSelected &&
            selectedSheets !== "ALL" &&
            selectedSheets.has(name);
          return (
            <SheetButton
              key={name}
              active={active}
              showCheck={active}
              onClick={() =>
                setSelectedSheets((current) => toggleVatSheetSelection(current, name, sheets))
              }
            >
              {vatSheetLabel(name)}
            </SheetButton>
          );
        })}
        <SheetButton
          active={false}
          muted
          disabled={!hasSheetSelection}
          onClick={() => setSelectedSheets(new Set())}
        >
          ล้างการเลือก
        </SheetButton>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {!loading && incomplete ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between"
        >
          <p>
            โหลดข้อมูลเอกสารประกอบไม่ครบ ยอดสรุปและ Excel อาจไม่ตรงกับเล่มบัญชี —
            รีเฟรชแล้วลองใหม่
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0 border-amber-300 bg-white"
            onClick={() => void load()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            โหลดใหม่
          </Button>
        </div>
      ) : null}
      {saveError ? <p className="text-sm text-red-600">{saveError}</p> : null}
      {downloadError ? <p className="text-sm text-red-600">{downloadError}</p> : null}

      {tracking && (loading || !error) ? (
        <TrackingList
          loading={loading}
          groups={partyGroups}
          empty={visible.length === 0}
          query={query}
          summary={trackSummary}
          onSelect={setSelected}
        />
      ) : null}

      {tracking ? null : (
      <>
      {totalsReady && taxReviewRows.length > 0 ? (
        <details className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <summary className="cursor-pointer">
            เลขผู้เสียภาษีต้องตรวจกับใบกำกับจริง {taxReviewRows.length} ใบ
          </summary>
          <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
            {taxReviewRows.map((row) => (
              <li key={row.line_key}>
                <button
                  type="button"
                  className="text-left hover:underline"
                  onClick={() => setSelected(row)}
                >
                  <span className="font-medium">{row.display_bill_no || row.bill_no}</span>
                  {" · "}
                  {[row.party_code, row.party_name].filter(Boolean).join(" ")}
                  {" — "}
                  {vatTaxIdReviewLabel(row)}: {row.tax_id_note}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="flex flex-col gap-2 md:hidden">
        {loading ? (
          <div className="flex justify-center py-10 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : visible.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            {emptyVatRegisterLabel(query, kpi, !hasSheetSelection)}
          </p>
        ) : (
          <>
            {totalsReady ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                <p className="font-medium">
                  <VatRegisterTotalLabel
                    used={totals.used}
                    unused={totals.unused}
                    onShowUnused={showAccountingUnusedRows}
                  />
                </p>
                <p className="mt-1 break-words text-slate-700">
                  มูลค่า {formatBaht(totals.before, true)} · ภาษี {formatBaht(totals.vat, true)}
                </p>
                <p className="font-medium">สุทธิ {formatBaht(totals.after, true)}</p>
              </div>
            ) : incomplete ? null : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="mt-2 h-4 w-56" />
                <Skeleton className="mt-2 h-4 w-32" />
              </div>
            )}
            {pagedVisible.map((row) => {
              const paid = paymentLabel(row);
              return (
                <div
                  key={row.line_key}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelected(row)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelected(row);
                    }
                  }}
                  className={cn(
                    "rounded-xl border border-slate-200 p-3 text-left",
                    row.accounting_unused ? "bg-amber-50 text-slate-500" : "bg-white"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">
                        {row.sheet} · {thaiDate(vatDocumentDate(row))}
                      </p>
                      <BillNumber row={row} />
                      <PartyLines row={row} />
                      {vatTaxIdReviewLabel(row) ? (
                        <p className="text-xs font-medium text-amber-700">{vatTaxIdReviewLabel(row)}</p>
                      ) : null}
                    </div>
                    <p className="shrink-0 text-sm font-medium">{formatBaht(row.after_vat, true)}</p>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="text-xs text-slate-600">
                      {vatRegisterCanceled(row) ? (
                        <span className="font-medium text-red-600">ยกเลิก · </span>
                      ) : paid ? (
                        `${paid} · `
                      ) : (
                        ""
                      )}
                      {documentLabel(row)}
                    </p>
                    <AccountingUnusedToggle
                      checked={row.accounting_unused}
                      locked={Boolean(row.full_invoice_docno)}
                      disabled={readOnly || savingUse.has(row.line_key)}
                      onChange={(unused) => void setAccountingUnused(row, unused)}
                    />
                  </div>
                </div>
              );
            })}
            <div className="flex items-center justify-between py-2 text-xs text-slate-600">
              <span>
                หน้า {page} / {pageCount} • ทั้งหมด {visible.length.toLocaleString("th-TH")} รายการ
              </span>
              <div className="space-x-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  ก่อนหน้า
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page >= pageCount}
                  onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                >
                  ถัดไป
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="hidden min-w-0 max-w-full flex-col gap-2 md:flex">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-slate-600">
            {loading ? (
              "กำลังโหลด…"
            ) : incomplete ? (
              "ข้อมูลยังไม่ครบ"
            ) : visible.length === 0 ? (
              "0 รายการ"
            ) : (
              <VatRegisterTotalLabel
                used={totals.used}
                unused={totals.unused}
                onShowUnused={showAccountingUnusedRows}
              />
            )}
          </p>
          <div className="flex items-center gap-2">
            {visible.length > 0 ? (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span>
                  หน้า {page} / {pageCount}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  ก่อนหน้า
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page >= pageCount}
                  onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                >
                  ถัดไป
                </Button>
              </div>
            ) : null}
            <ColumnPicker
              hidden={hiddenColumns}
              showPayment={showPayment}
              headingSide={headingSide}
              onToggle={setColumnVisible}
              onReset={() => setHiddenColumns([])}
            />
          </div>
        </div>
        <div className="min-w-0 overflow-x-auto overscroll-x-contain rounded-xl border border-slate-200 bg-white">
          <table className="w-max min-w-full text-left text-sm text-slate-900">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th
                  className="sticky left-0 z-20 w-12 bg-slate-50 px-2 py-2 font-medium whitespace-nowrap"
                  title="ติ๊กเมื่อบัญชีไม่ใช้รายการนี้ ยอดรวมจะไม่นับ"
                >
                  ไม่ใช้
                </th>
                {shownColumns.map((column) => (
                  <th
                    key={column.id}
                    className={cn(
                      "px-3 py-2 font-medium whitespace-nowrap",
                      moneyColumn(column.id) && "text-right",
                      column.id === "index" &&
                        "sticky left-12 z-10 bg-slate-50 shadow-[1px_0_0_0_#e2e8f0]"
                    )}
                  >
                    {column.id === "party" ? partyHeading(headingSide) : column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={shownColumns.length + 1} className="px-3 py-10 text-center text-slate-500">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td colSpan={shownColumns.length + 1} className="px-3 py-10 text-center text-slate-500">
                    {emptyVatRegisterLabel(query, kpi, !hasSheetSelection)}
                  </td>
                </tr>
              ) : (
                pagedVisible.map((row, index) => (
                  <tr
                    key={row.line_key}
                    className={cn(
                      "group cursor-pointer border-t border-slate-100",
                      row.accounting_unused
                        ? "bg-amber-50 text-slate-500 hover:bg-amber-100"
                        : "hover:bg-slate-50"
                    )}
                    onClick={() => setSelected(row)}
                  >
                    <td
                      className={cn(
                        "sticky left-0 z-20 w-12 px-2 py-2",
                        row.accounting_unused
                          ? "bg-amber-50 group-hover:bg-amber-100"
                          : "bg-white group-hover:bg-slate-50"
                      )}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <AccountingUnusedToggle
                        checked={row.accounting_unused}
                        locked={Boolean(row.full_invoice_docno)}
                        disabled={readOnly || savingUse.has(row.line_key)}
                        onChange={(unused) => void setAccountingUnused(row, unused)}
                      />
                    </td>
                    {shownColumns.map((column) => (
                      <td
                        key={column.id}
                        className={cn(
                          "px-3 py-2 align-middle",
                          moneyColumn(column.id) && "text-right tabular-nums whitespace-nowrap",
                          plainNowrap(column.id) && "whitespace-nowrap",
                          column.id === "docs" && "whitespace-nowrap text-slate-600",
                          column.id === "index" &&
                            "sticky left-12 z-10 whitespace-nowrap shadow-[1px_0_0_0_#e2e8f0]",
                          column.id === "index" &&
                            (row.accounting_unused
                              ? "bg-amber-50 group-hover:bg-amber-100"
                              : "bg-white group-hover:bg-slate-50")
                        )}
                      >
                        {vatCell(column.id, row, (page - 1) * PAGE_SIZE + index)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
            {totalsReady && visible.length > 0 ? (
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50 font-medium">
                  {vatRegisterFooterPieces(["use", ...shownColumns.map((column) => column.id)]).map(
                    (piece, pieceIndex) => {
                      if (piece.type === "label") {
                        return (
                          <td key="label" className="px-3 py-2" colSpan={piece.span}>
                            <VatRegisterTotalLabel
                              used={totals.used}
                              unused={totals.unused}
                              onShowUnused={showAccountingUnusedRows}
                            />
                          </td>
                        );
                      }
                      if (piece.type === "money") {
                        return (
                          <td
                            key={piece.id}
                            className="px-3 py-2 text-right tabular-nums whitespace-nowrap"
                          >
                            {formatBaht(totals[piece.id], true)}
                          </td>
                        );
                      }
                      return <td key={`gap-${pieceIndex}`} colSpan={piece.span} />;
                    }
                  )}
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </div>
      </>
      )}

      <LineDialog
        row={selected}
        readOnly={readOnly}
        savingUse={selected != null && savingUse.has(selected.line_key)}
        onClose={() => setSelected(null)}
        onSaved={patchRow}
        onAccountingUnused={(row, unused) => void setAccountingUnused(row, unused)}
      />
      <AddOldDocDialog
        open={addOldOpen}
        branch={branch}
        side={side}
        readOnly={readOnly}
        onClose={() => setAddOldOpen(false)}
        onWatched={() => {
          setAddOldOpen(false);
          void load();
        }}
        onOpenLine={(row) => {
          setAddOldOpen(false);
          setSelected(row);
        }}
      />
    </main>
  );
}

function TrackingList({
  loading,
  groups,
  empty,
  query,
  summary,
  onSelect,
}: {
  loading: boolean;
  groups: ReturnType<typeof groupVatRowsByParty>;
  empty: boolean;
  query: string;
  summary: ReturnType<typeof summarizeVatDocTracking> | null;
  onSelect: (row: VatRegisterRow) => void;
}) {
  if (loading) {
    return (
      <div className="flex justify-center py-10 text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }
  if (empty) {
    return (
      <p className="py-10 text-center text-sm text-slate-500">
        {query.trim()
          ? "ไม่พบรายการที่ตรงกับคำค้น"
          : "ไม่มีเอกสารค้างติดตาม — ครบแล้วจะหลุดจากคิวอัตโนมัติ"}
      </p>
    );
  }
  const visibleCount = groups.reduce((sum, group) => sum + group.rows.length, 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
        <p className="font-medium text-slate-900">
          {groups.length.toLocaleString("th-TH")} คู่ค้า ·{" "}
          {visibleCount.toLocaleString("th-TH")} รายการค้าง
        </p>
        {summary ? (
          <p className="mt-1 text-xs text-slate-600 sm:text-sm">
            ค้างใบกำกับ {summary.missingInvoice.toLocaleString("th-TH")}
            {summary.invoiceOnly !== summary.missingInvoice
              ? ` (อย่างเดียว ${summary.invoiceOnly.toLocaleString("th-TH")})`
              : ""}
            {" · "}
            ค้างใบเสร็จ {summary.missingReceipt.toLocaleString("th-TH")}
            {summary.receiptOnly !== summary.missingReceipt
              ? ` (อย่างเดียว ${summary.receiptOnly.toLocaleString("th-TH")})`
              : ""}
            {summary.both > 0
              ? ` · ค้างทั้งคู่ ${summary.both.toLocaleString("th-TH")}`
              : ""}
            {" · "}
            เพิ่มเอง {summary.manualOnly.toLocaleString("th-TH")}
          </p>
        ) : null}
      </div>
      {groups.map((group) => (
        <section
          key={group.partyKey}
          className="overflow-hidden rounded-xl border border-slate-200 bg-white"
        >
          <header className="border-b border-slate-100 bg-slate-50 px-3 py-2">
            <h2 className="text-sm font-medium text-slate-900">{group.partyName}</h2>
            <p className="text-xs text-slate-500">
              {group.rows.length.toLocaleString("th-TH")} รายการ
            </p>
          </header>
          <ul className="divide-y divide-slate-100">
            {group.rows.map((row) => {
              const missingInvoice = vatInvoiceOutstanding(row);
              const missingReceipt = vatReceiptOutstanding(row);
              const manual = vatDocTrackingManualOnly(row);
              return (
                <li key={row.line_key}>
                  <button
                    type="button"
                    className="flex w-full flex-col gap-1 px-3 py-2.5 text-left hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
                    onClick={() => onSelect(row)}
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">
                        {row.branch} · {vatSheetLabel(row.sheet)} · {thaiDate(vatDocumentDate(row))}
                        {row.paid_on ? ` · จ่าย ${thaiDate(row.paid_on)}` : ""}
                      </p>
                      <BillNumber row={row} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      {manual ? (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700 ring-1 ring-slate-200">
                          เพิ่มเอง
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs",
                          missingInvoice
                            ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                            : "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                        )}
                      >
                        {missingInvoice ? "ค้างใบกำกับ" : "มีใบกำกับ"}
                      </span>
                      {vatRequiresReceipt(row.sheet) ? (
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs",
                            missingReceipt
                              ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                              : "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                          )}
                        >
                          {missingReceipt ? "ค้างใบเสร็จ" : "มีใบเสร็จ"}
                        </span>
                      ) : null}
                      <span className="text-sm font-medium tabular-nums">
                        {formatBaht(row.after_vat, true)}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function BillNumber({ row }: { row: VatRegisterRow }) {
  const showBn = purchaseShowsBnRef(row) && row.bill_no.trim() !== "";
  return (
    <span className="block min-w-0">
      <span className="block">{row.display_bill_no}</span>
      {showBn ? (
        <span className="block font-mono text-xs font-normal text-slate-500">
          BN {row.bill_no}
        </span>
      ) : null}
      {row.full_invoice_docno ? (
        <span className="block text-xs font-normal text-slate-500">
          ออกใบเต็มแล้ว: {row.full_invoice_docno}
        </span>
      ) : null}
      {vatRegisterCanceled(row) ? (
        <span className="block text-xs font-medium text-red-600">ยกเลิก</span>
      ) : null}
    </span>
  );
}

function PartyLines({ row }: { row: VatRegisterRow }) {
  const name = row.party_name?.trim() || "";
  const code = row.side === "purchase" ? row.party_code?.trim() || "" : "";
  if (!name && !code) return <>—</>;
  return (
    <span className="block min-w-0">
      {name ? <span className="block truncate">{name}</span> : null}
      {code ? <span className="block font-mono text-xs text-slate-500">{code}</span> : null}
    </span>
  );
}

function emptyVatRegisterLabel(
  query: string,
  kpi: VatRegisterKpiKey | null,
  noSheetsSelected = false
): string {
  if (noSheetsSelected) return "เลือกประเภทเอกสารเพื่อแสดงรายการ";
  if (query.trim() && kpi) return "ไม่พบบิลในกลุ่มนี้";
  if (query.trim()) return "ไม่พบบิลที่ค้นหา";
  if (kpi) return "ไม่มีรายการในกลุ่มนี้";
  return "ไม่มีรายการในเดือนนี้";
}

function VatRegisterTotalLabel({
  used,
  unused,
  onShowUnused,
}: {
  used: number;
  unused: number;
  onShowUnused?: () => void;
}) {
  const usedLabel = `รวม ${used.toLocaleString("th-TH")} รายการ`;
  if (unused === 0) return <>{usedLabel}</>;
  const unusedLabel = `ไม่รวม ${unused.toLocaleString("th-TH")} ที่บัญชีไม่ใช้`;
  if (!onShowUnused) {
    return (
      <>
        {usedLabel} · {unusedLabel}
      </>
    );
  }
  return (
    <>
      {usedLabel} ·{" "}
      <button
        type="button"
        className="font-medium text-amber-800 underline decoration-amber-300 underline-offset-2 hover:text-amber-950"
        title="แสดงเฉพาะรายการที่ติ๊กบัญชีไม่ใช้"
        onClick={(event) => {
          event.stopPropagation();
          onShowUnused();
        }}
      >
        {unusedLabel}
      </button>
    </>
  );
}

function AccountingUnusedToggle({
  checked,
  disabled,
  locked = false,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  locked?: boolean;
  onChange: (unused: boolean) => void;
}) {
  return (
    <label
      className="inline-flex items-center gap-1.5 text-xs text-slate-600"
      title={locked ? "ออกใบเต็มแล้ว จึงไม่นับใบย่อ" : "ติ๊กเมื่อบัญชีไม่ใช้รายการนี้ ยอดรวมจะไม่นับ"}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Checkbox
        checked={checked}
        disabled={disabled || locked}
        aria-label="บัญชีไม่ใช้"
        onCheckedChange={(value) => onChange(value === true)}
      />
      <span className="md:sr-only">บัญชีไม่ใช้</span>
    </label>
  );
}

function paymentLabel(row: VatRegisterRow): string | null {
  if (!vatTracksPayment(row.sheet)) return null;
  return row.paid_status === "paid" ? "จ่ายแล้ว" : "ยังไม่จ่าย";
}

function documentLabel(row: VatRegisterRow): string {
  const invoice = vatInvoiceLabel(row);
  if (!vatRequiresReceipt(row.sheet)) return invoice;
  return `${invoice} · ใบเสร็จ ${row.receipt_count}`;
}

function formatUpdatedAt(at: Date): string {
  return at.toLocaleString("th-TH", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function SummaryFigure({
  label,
  value,
  amount,
  strong = false,
  unused = 0,
  onShowUnused,
}: {
  label: string;
  value: string;
  amount?: number;
  strong?: boolean;
  unused?: number;
  onShowUnused?: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-1.5">
      <dt className="shrink-0 text-xs text-slate-500">{label}</dt>
      <dd
        className={cn(
          "min-w-0 break-words tabular-nums",
          strong ? "font-semibold" : "font-medium",
          amount != null && amount < 0 ? "text-red-600" : "text-slate-900"
        )}
      >
        <span className="whitespace-nowrap">{value}</span>
        {unused > 0 && onShowUnused ? (
          <>
            {" · "}
            <button
              type="button"
              className="inline font-medium text-amber-800 underline decoration-amber-300 underline-offset-2 hover:text-amber-950"
              title="แสดงเฉพาะรายการที่ติ๊กบัญชีไม่ใช้"
              onClick={(event) => {
                event.stopPropagation();
                onShowUnused();
              }}
            >
              ไม่รวม {unused.toLocaleString("th-TH")} ที่บัญชีไม่ใช้
            </button>
          </>
        ) : null}
      </dd>
    </div>
  );
}

function KpiFilterCard({
  title,
  value,
  hint,
  icon,
  pressed,
  alert = false,
  onClick,
}: {
  title: string;
  value: string;
  hint: string;
  icon: ReactNode;
  pressed: boolean;
  alert?: boolean;
  onClick: () => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={pressed}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onClick();
        }
      }}
      className="cursor-pointer text-left"
    >
      <SalesKpiCard
        title={title}
        value={value}
        hint={hint}
        icon={icon}
        className={cn(
          "h-full",
          alert && "border-rose-300",
          pressed && "ring-2 ring-slate-900"
        )}
      />
    </div>
  );
}

function FilterSegmented({
  label,
  value,
  onChange,
  options,
  wide = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
  wide?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <span className="text-slate-600">{label}</span>
      <div
        role="group"
        aria-label={label}
        className={cn(
          "flex w-full rounded-lg border border-slate-200 bg-slate-50 p-0.5",
          wide ? "max-w-xl" : "max-w-md"
        )}
      >
        {options.map(([id, text]) => {
          const active = value === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(id)}
              className={cn(
                "min-w-0 flex-1 rounded-md px-2 py-1.5 text-center text-sm font-medium transition-colors",
                active
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-600 hover:bg-white hover:text-slate-900"
              )}
            >
              {text}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FilterRadio({
  name,
  label,
  value,
  onChange,
  options,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="text-slate-600">{label}</legend>
      <RadioGroup
        value={value}
        onValueChange={onChange}
        className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-5 sm:gap-y-2"
      >
        {options.map(([id, text]) => {
          const inputId = `vat-filter-${name}-${id}`;
          return (
            <label
              key={id}
              htmlFor={inputId}
              className="inline-flex cursor-pointer items-center gap-2 text-slate-800"
            >
              <RadioGroupItem value={id} id={inputId} />
              <span>{text}</span>
            </label>
          );
        })}
      </RadioGroup>
    </fieldset>
  );
}

function describeMoreFilters(input: {
  accountUse: VatAccountUseFilter;
  dateFrom: string;
  dateTo: string;
  uploadFrom: string;
  uploadTo: string;
}): string {
  const parts: string[] = [];
  // USED is the default; only surface non-default account-use choices.
  if (input.accountUse === "ALL") parts.push("การใช้บัญชีทั้งหมด");
  if (input.accountUse === "UNUSED") parts.push("บัญชีไม่ใช้");
  if (input.dateFrom || input.dateTo) {
    parts.push(`วันที่บิล ${formatOptionalDateRange(input.dateFrom, input.dateTo)}`);
  }
  if (input.uploadFrom || input.uploadTo) {
    parts.push(`อัปโหลด ${formatOptionalDateRange(input.uploadFrom, input.uploadTo)}`);
  }
  return parts.join(" · ");
}

function formatOptionalDateRange(from: string, to: string): string {
  if (from && to) return `${thaiDate(from)} – ${thaiDate(to)}`;
  if (from) return `ตั้งแต่ ${thaiDate(from)}`;
  if (to) return `ถึง ${thaiDate(to)}`;
  return "";
}

function ColumnPicker({
  hidden,
  showPayment,
  headingSide,
  onToggle,
  onReset,
}: {
  hidden: readonly VatRegisterColumnId[];
  showPayment: boolean;
  headingSide: VatRegisterSide;
  onToggle: (id: VatRegisterColumnId, visible: boolean) => void;
  onReset: () => void;
}) {
  const columns = VAT_REGISTER_COLUMNS.filter(
    (column) => !("paymentOnly" in column && column.paymentOnly) || showPayment
  );
  const shown = new Set(
    visibleVatRegisterColumns(hidden, showPayment).map((column) => column.id)
  );
  const hiddenCount = columns.filter((column) => !shown.has(column.id)).length;
  const visibleCount = columns.length - hiddenCount;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5">
          <Columns3 className="h-4 w-4" />
          คอลัมน์
          {hiddenCount > 0 ? (
            <span className="text-xs text-slate-500">
              {visibleCount}/{columns.length}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>เลือกคอลัมน์</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {columns.map((column) => {
          const checked = shown.has(column.id);
          return (
            <DropdownMenuCheckboxItem
              key={column.id}
              checked={checked}
              disabled={checked && visibleCount <= 1}
              onCheckedChange={(value) => onToggle(column.id, value === true)}
              onSelect={(event) => event.preventDefault()}
            >
              {column.id === "party" ? partyHeading(headingSide) : column.label}
            </DropdownMenuCheckboxItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={hiddenCount === 0} onSelect={onReset}>
          แสดงทั้งหมด
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SheetButton({
  active,
  onClick,
  children,
  showCheck = false,
  muted = false,
  disabled = false,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  showCheck?: boolean;
  muted?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-sm",
        active
          ? "bg-slate-900 text-white"
          : muted
            ? "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
      )}
    >
      {showCheck ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
      {children}
    </button>
  );
}

function LineDialog({
  row,
  readOnly,
  savingUse,
  onClose,
  onSaved,
  onAccountingUnused,
}: {
  row: VatRegisterRow | null;
  readOnly: boolean;
  savingUse: boolean;
  onClose: () => void;
  onSaved: (lineKey: string, patch: Partial<VatRegisterRow>) => void;
  onAccountingUnused: (row: VatRegisterRow, unused: boolean) => void;
}) {
  const [paidStatus, setPaidStatus] = useState<VatPaidStatus>("unpaid");
  const [paidOn, setPaidOn] = useState("");
  const [note, setNote] = useState("");
  const [docMonth, setDocMonth] = useState("");
  const [receiptDate, setReceiptDate] = useState("");
  const [watchInvoice, setWatchInvoice] = useState(false);
  const [watchReceipt, setWatchReceipt] = useState(false);
  const [beforeVat, setBeforeVat] = useState("");
  const [vatAmount, setVatAmount] = useState("");
  const [afterVat, setAfterVat] = useState("");
  const [files, setFiles] = useState<VatRegisterFile[]>([]);
  const [expenseFiles, setExpenseFiles] = useState<VatExpenseImage[]>([]);
  const [expenseInvoiceNames, setExpenseInvoiceNames] = useState<string[]>([]);
  const [expensePending, setExpensePending] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [billTarget, setBillTarget] = useState<SalesBillTarget | null>(null);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [toDocno, setToDocno] = useState<string | null>(null);
  const detailOpen = billTarget !== null || expenseOpen || toDocno !== null;
  const drill = row ? vatBillDrill(row) : null;
  const canEditPurchaseAmount = Boolean(row && row.side === "purchase" && !readOnly);

  const loadFiles = useCallback(async (lineKey: string, reportMonth: string) => {
    const params = new URLSearchParams({ month: reportMonth });
    const res = await fetch(`/api/vat/register/${lineKey}/files?${params}`);
    const json = (await res.json()) as {
      files?: VatRegisterFile[];
      expenseFiles?: VatExpenseImage[];
      expenseInvoiceNames?: string[];
      error?: string;
    };
    if (!res.ok) throw new Error(json.error || "โหลดไฟล์ไม่สำเร็จ");
    setFiles(json.files ?? []);
    setExpenseFiles(json.expenseFiles ?? []);
    setExpenseInvoiceNames(json.expenseInvoiceNames ?? []);
    setExpensePending([]);
  }, []);

  useEffect(() => {
    if (!row) {
      setBillTarget(null);
      setExpenseOpen(false);
      setToDocno(null);
      return;
    }
    setPaidStatus(row.paid_status);
    setPaidOn(row.paid_on ?? "");
    setNote(row.note ?? "");
    setDocMonth(row.doc_month ? row.doc_month.slice(0, 7) : "");
    setReceiptDate(row.receipt_date ? row.receipt_date.slice(0, 10) : "");
    setWatchInvoice(row.watch_invoice === true);
    setWatchReceipt(row.watch_receipt === true);
    setBeforeVat(String(row.before_vat));
    setVatAmount(String(row.vat));
    setAfterVat(String(row.after_vat));
    setMessage(null);
    setFiles([]);
    setExpenseFiles([]);
    setExpenseInvoiceNames([]);
    setExpensePending([]);
    setBillTarget(null);
    setExpenseOpen(false);
    setToDocno(null);
    if (isIssuedToBill(row)) return;
    void loadFiles(row.line_key, row.report_month).catch((err: unknown) => {
      setMessage(err instanceof Error ? err.message : "โหลดไฟล์ไม่สำเร็จ");
    });
  }, [row, loadFiles]);

  async function savePaid() {
    if (!row) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/vat/register/${row.line_key}/paid`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch: row.branch,
          side: row.side,
          sheet: row.sheet,
          billNo: row.bill_no,
          billDate: row.bill_date,
          sourceRef: row.source_ref,
          reportMonth: row.report_month,
          paidStatus,
          paidOn: paidStatus === "paid" && paidOn ? paidOn : null,
          note,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "บันทึกไม่สำเร็จ");
      onSaved(row.line_key, {
        paid_status: paidStatus,
        paid_on: paidStatus === "paid" && paidOn ? paidOn : null,
        note: note.trim() || null,
      });
      setMessage("บันทึกแล้ว");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  async function saveWatch(next: {
    watchInvoice: boolean;
    watchReceipt: boolean;
  }) {
    if (!row) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/vat/register/${row.line_key}/watch`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch: row.branch,
          side: row.side,
          sheet: row.sheet,
          billNo: row.bill_no,
          billDate: row.bill_date,
          sourceRef: row.source_ref,
          reportMonth: row.report_month,
          watchInvoice: next.watchInvoice,
          watchReceipt: next.watchReceipt,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        watchInvoice?: boolean;
        watchReceipt?: boolean;
      };
      if (!res.ok) throw new Error(json.error || "บันทึกไม่สำเร็จ");
      onSaved(row.line_key, {
        watch_invoice: json.watchInvoice ?? next.watchInvoice,
        watch_receipt: json.watchReceipt ?? next.watchReceipt,
      });
      setMessage("อัปเดตการติดตามแล้ว");
    } catch (err) {
      setWatchInvoice(row.watch_invoice === true);
      setWatchReceipt(row.watch_receipt === true);
      setMessage(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  async function saveDocMonth() {
    if (!row) return;
    const nextDocMonth = docMonth || null;
    if (!vatCanSetDocMonth(row, nextDocMonth)) {
      setMessage(VAT_DOC_MONTH_REQUIRES_INVOICE);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/vat/register/${row.line_key}/doc-month`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch: row.branch,
          side: row.side,
          sheet: row.sheet,
          billNo: row.bill_no,
          billDate: row.bill_date,
          sourceRef: row.source_ref,
          reportMonth: row.report_month,
          docMonth: nextDocMonth,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        docMonth?: string | null;
        lineKeys?: string[];
      };
      if (!res.ok) throw new Error(json.error || "บันทึกไม่สำเร็จ");
      const stored = json.docMonth ?? null;
      const acct =
        stored ||
        (row.full_invoice_docno || isIssuedToBill(row)
          ? monthStartIso(row.bill_date.slice(0, 7))
          : row.accounting_month) ||
        null;
      const patch = {
        doc_month: stored,
        accounting_month: acct,
      };
      const keys = new Set(json.lineKeys?.length ? json.lineKeys : [row.line_key]);
      // Also patch the on-screen pair when API did not echo keys (older server).
      if (row.full_invoice_docno) {
        keys.add(fullInvoiceLineKey(row.full_invoice_docno, row.bill_date, row.branch));
      }
      const tadRef = tadRefFromToRemark(row.remark);
      if (tadRef) {
        keys.add(
          vatLineKey({
            branch: row.branch,
            side: "sales",
            sheet: "TAD",
            billNo: tadRef,
            billDate: row.bill_date,
            sourceRef: null,
          })
        );
      }
      for (const key of keys) onSaved(key, patch);
      setMessage("บันทึกแล้ว");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  async function saveReceiptDate() {
    if (!row) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/vat/register/${row.line_key}/receipt-date`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch: row.branch,
          side: row.side,
          sheet: row.sheet,
          billNo: row.bill_no,
          billDate: row.bill_date,
          sourceRef: row.source_ref,
          reportMonth: row.report_month,
          receiptDate: receiptDate || null,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        receiptDate?: string | null;
      };
      if (!res.ok) throw new Error(json.error || "บันทึกไม่สำเร็จ");
      const stored = json.receiptDate ?? null;
      const resolved = resolveVatReceiptDate({
        receiptDate: stored,
        firstReceiptUploadedAt: row.first_receipt_uploaded_at,
      });
      onSaved(row.line_key, { receipt_date: resolved });
      setReceiptDate(resolved ?? "");
      setMessage("บันทึกแล้ว");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  async function savePurchaseAmounts(clear = false) {
    if (!row || row.side !== "purchase") return;
    setBusy(true);
    setMessage(null);
    try {
      let payload: {
        beforeVat: number | null;
        vat: number | null;
        afterVat: number | null;
      };
      if (clear) {
        payload = { beforeVat: null, vat: null, afterVat: null };
      } else {
        const before = Number(beforeVat);
        const vat = Number(vatAmount);
        const after = Number(afterVat);
        // Credit notes (ลดหนี้ซื้อ) store negative amounts in the tax book.
        if (![before, vat, after].every((n) => Number.isFinite(n))) {
          throw new Error("ยอดต้องเป็นตัวเลข");
        }
        payload = { beforeVat: before, vat, afterVat: after };
      }
      const res = await fetch(`/api/vat/register/${row.line_key}/amounts`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch: row.branch,
          side: "purchase",
          sheet: row.sheet,
          billNo: row.bill_no,
          billDate: row.bill_date,
          sourceRef: row.source_ref,
          reportMonth: row.report_month,
          ...payload,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        beforeVat?: number | null;
        vat?: number | null;
        afterVat?: number | null;
        amountOverridden?: boolean;
      };
      if (!res.ok) throw new Error(json.error || "บันทึกยอดไม่สำเร็จ");
      const bookBefore = row.book_before_vat ?? row.before_vat;
      const bookVat = row.book_vat ?? row.vat;
      const bookAfter = row.book_after_vat ?? row.after_vat;
      const nextBefore = clear ? bookBefore : Number(payload.beforeVat);
      const nextVat = clear ? bookVat : Number(payload.vat);
      const nextAfter = clear ? bookAfter : Number(payload.afterVat);
      setBeforeVat(String(nextBefore));
      setVatAmount(String(nextVat));
      setAfterVat(String(nextAfter));
      onSaved(row.line_key, {
        before_vat: nextBefore,
        vat: nextVat,
        after_vat: nextAfter,
        book_before_vat: bookBefore,
        book_vat: bookVat,
        book_after_vat: bookAfter,
        amount_overridden: !clear,
      });
      setMessage(clear ? "คืนยอดระบบแล้ว" : "บันทึกยอดแล้ว");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "บันทึกยอดไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  function applyInclusiveTotal(raw: string) {
    setAfterVat(raw);
    const after = Number(raw);
    if (!Number.isFinite(after)) return;
    const split = splitInclusiveVat(after);
    setBeforeVat(String(split.before));
    setVatAmount(String(split.vat));
  }

  async function upload(kind: VatFileKind, incoming: File | File[] | undefined) {
    const list = !incoming
      ? []
      : Array.isArray(incoming)
        ? incoming
        : [incoming];
    if (!row || list.length === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const prepared: File[] = [];
      for (const file of list) {
        prepared.push(await prepareVatUploadFile(file));
      }
      for (const file of prepared) {
        const body = new FormData();
        body.set("kind", kind);
        body.set("file", file);
        body.set("reportMonth", row.report_month);
        const res = await fetch(`/api/vat/register/${row.line_key}/files`, {
          method: "POST",
          body,
        });
        const json = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(json.error || "อัปโหลดไม่สำเร็จ");
      }
      await loadFiles(row.line_key, row.report_month);
      const invoiceCount =
        kind === "invoice"
          ? row.invoice_count + prepared.length
          : row.invoice_count;
      const receiptCount =
        kind === "receipt"
          ? row.receipt_count + prepared.length
          : row.receipt_count;
      const uploadedAt = new Date().toISOString();
      const firstInvoiceAt =
        kind === "invoice"
          ? (row.first_invoice_uploaded_at ?? uploadedAt)
          : row.first_invoice_uploaded_at ?? null;
      const firstReceiptAt =
        kind === "receipt"
          ? (row.first_receipt_uploaded_at ?? uploadedAt)
          : row.first_receipt_uploaded_at ?? null;
      // DOC month follows invoice uploads only — never receipt.
      const acctYm = vatAccountingMonth({
        docMonth: row.doc_month,
        uploadedAt: firstInvoiceAt,
        billDate: row.bill_date,
        sheet: row.sheet,
        issuedFullInvoice: Boolean(row.full_invoice_docno),
      });
      onSaved(row.line_key, {
        invoice_count: invoiceCount,
        receipt_count: receiptCount,
        first_uploaded_at: row.first_uploaded_at ?? uploadedAt,
        last_uploaded_at: uploadedAt,
        first_invoice_uploaded_at: firstInvoiceAt,
        first_receipt_uploaded_at: firstReceiptAt,
        last_receipt_uploaded_at:
          kind === "receipt"
            ? uploadedAt
            : row.last_receipt_uploaded_at ?? null,
        receipt_date:
          kind === "receipt"
            ? resolveVatReceiptDate({
                receiptDate: row.receipt_date,
                firstReceiptUploadedAt: firstReceiptAt,
              })
            : row.receipt_date ?? null,
        accounting_month: acctYm
          ? monthStartIso(acctYm)
          : kind === "invoice"
            ? null
            : row.accounting_month,
      });
      if (kind === "receipt" && !receiptDate) {
        setReceiptDate(vatReceiptDateFromUpload(firstReceiptAt) ?? "");
      }
    } catch (err) {
      const message =
        err instanceof VatUploadPrepareError
          ? err.message
          : err instanceof Error
            ? err.message
            : "อัปโหลดไม่สำเร็จ";
      setMessage(message);
    } finally {
      setBusy(false);
    }
  }

  /** Mark or unmark original expense images as the tax invoice (source files stay put). */
  async function setExpenseInvoice(names: string[], use: boolean) {
    if (!row || names.length === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/vat/register/${row.line_key}/expense-invoice`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportMonth: row.report_month, names, use }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "บันทึกไม่สำเร็จ");
      const next = use
        ? [...new Set([...expenseInvoiceNames, ...names])]
        : expenseInvoiceNames.filter((name) => !names.includes(name));
      setExpenseInvoiceNames(next);
      setExpensePending((prev) => prev.filter((name) => !names.includes(name)));
      onSaved(row.line_key, { expense_invoice_image_count: next.length });
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  async function removeFile(fileId: string, kind: VatFileKind) {
    if (!row) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/vat/register/${row.line_key}/files/${fileId}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "ลบไฟล์ไม่สำเร็จ");
      await loadFiles(row.line_key, row.report_month);
      onSaved(row.line_key, {
        invoice_count:
          kind === "invoice" ? Math.max(0, row.invoice_count - 1) : row.invoice_count,
        receipt_count:
          kind === "receipt" ? Math.max(0, row.receipt_count - 1) : row.receipt_count,
      });
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "ลบไฟล์ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <Dialog open={row != null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={
          row && isGeneratedVatBill(row.sheet, row.bill_date)
            ? "max-h-[90vh] w-[calc(100vw-1.5rem)] overflow-y-auto p-4 sm:max-w-4xl sm:p-6"
            : "max-h-[90vh] w-[calc(100vw-1.5rem)] overflow-y-auto p-4 sm:max-w-xl sm:p-6"
        }
        onInteractOutside={(event) => {
          if (detailOpen) event.preventDefault();
        }}
        onFocusOutside={(event) => {
          // Native file/camera pickers steal focus; don't dismiss the line dialog.
          event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (detailOpen) event.preventDefault();
        }}
      >
        {row ? (
          <>
            <div
              className={
                isGeneratedVatBill(row.sheet, row.bill_date) ? "print:hidden" : undefined
              }
            >
            <DialogHeader className="text-left">
              <DialogTitle>
                {row.sheet} · {row.display_bill_no}
                {purchaseShowsBnRef(row) && row.bill_no.trim()
                  ? ` · BN ${row.bill_no}`
                  : ""}
                {vatRegisterCanceled(row) ? " · ยกเลิก" : ""}
              </DialogTitle>
              {row.full_invoice_docno ? (
                <p className="text-sm text-slate-600">ออกใบเต็มแล้ว: {row.full_invoice_docno}</p>
              ) : null}
            </DialogHeader>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-slate-500">วันที่เอกสาร</dt>
                <dd>{thaiDate(vatDocumentDate(row))}</dd>
              </div>
              <div>
                <dt className="text-slate-500">ยอดสุทธิ</dt>
                <dd>{formatBaht(row.after_vat, true)}</dd>
              </div>
              {vatDocumentDate(row) !== row.bill_date.slice(0, 10) ||
              vatTaxPeriodMonth(row) !== vatDocumentDate(row).slice(0, 7) ? (
                <>
                  <div>
                    <dt className="text-slate-500">งวดภาษี</dt>
                    <dd>{thaiMonthYear(vatTaxPeriodMonth(row))}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">วันที่ในสมุดภาษี</dt>
                    <dd>{thaiDate(row.bill_date)}</dd>
                  </div>
                </>
              ) : null}
              <div className="col-span-2">
                <dt className="text-slate-500">{partyHeading(row.side)}</dt>
                <dd>
                  <PartyLines row={row} />
                </dd>
              </div>
              {row.tax_id_status ? (
                <div className="col-span-2">
                  <dt className="text-slate-500">เลขผู้เสียภาษี</dt>
                  <dd className={vatTaxIdReviewLabel(row) ? "text-amber-700" : undefined}>
                    {row.tax_id || vatTaxIdReviewLabel(row)} — {row.tax_id_note}
                    {vatTaxIdReviewLabel(row) ? " (ตรวจกับใบกำกับจริง)" : ""}
                  </dd>
                </div>
              ) : null}
              {row.remark ? (
                <div className="col-span-2">
                  <dt className="text-slate-500">หมายเหตุ</dt>
                  <dd>{row.remark}</dd>
                </div>
              ) : null}
            </dl>

            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={row.accounting_unused}
                disabled={readOnly || savingUse || Boolean(row.full_invoice_docno)}
                aria-label="บัญชีไม่ใช้"
                onCheckedChange={(value) => onAccountingUnused(row, value === true)}
              />
              {row.full_invoice_docno
                ? "บัญชีไม่ใช้ — ออกใบเต็มแล้ว จึงไม่นับใบย่อ"
                : "บัญชีไม่ใช้ — ไม่รวมในยอดรวม"}
            </label>

            {row.full_invoice_docno || row.source === "to_bill" ? (
              <button
                type="button"
                className="text-left text-sm font-medium text-sky-800 underline"
                onClick={() => setToDocno(row.full_invoice_docno || row.bill_no)}
              >
                เปิดใบเต็ม {row.full_invoice_docno || row.bill_no}
              </button>
            ) : null}

            {drill && !isGeneratedVatBill(row.sheet, row.bill_date) ? (
              <button
                type="button"
                className="text-left text-sm font-medium text-sky-800 underline"
                onClick={() => setBillTarget(drill)}
              >
                ดูรายการในบิล
              </button>
            ) : row.source === "expense" ? (
              <button
                type="button"
                className="text-left text-sm font-medium text-sky-800 underline"
                onClick={() => setExpenseOpen(true)}
              >
                ดูรายการในบิล
              </button>
            ) : null}

            <div className="grid gap-3">
              {vatTracksPayment(row.sheet) ? (
                <>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="grid gap-1 text-sm">
                      <span>สถานะจ่ายเงิน</span>
                      <Select
                        value={paidStatus}
                        onValueChange={(value) => setPaidStatus(value as VatPaidStatus)}
                        disabled={readOnly || busy || row.paid_from_reminder}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="unpaid">ยังไม่จ่าย</SelectItem>
                          <SelectItem value="paid">จ่ายแล้ว</SelectItem>
                        </SelectContent>
                      </Select>
                    </label>
                    <label className="grid gap-1 text-sm">
                      <span>วันที่จ่าย</span>
                      <Input
                        type="date"
                        value={paidOn}
                        disabled={readOnly || busy || paidStatus !== "paid"}
                        onChange={(event) => setPaidOn(event.target.value)}
                      />
                    </label>
                  </div>
                  {row.paid_from_reminder ? (
                    <p className="text-sm text-slate-600">
                      สถานะจ่ายมาจากใบวางบิล / PVMAS ที่จ่ายแล้ว
                    </p>
                  ) : null}
                </>
              ) : null}
              <label className="grid gap-1 text-sm">
                <span>บันทึก</span>
                <Textarea
                  value={note}
                  disabled={readOnly || busy}
                  onChange={(event) => setNote(event.target.value)}
                  rows={2}
                />
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="grid gap-1 text-sm">
                  <span>เดือนเอกสารบัญชี</span>
                  <Input
                    type="month"
                    value={docMonth}
                    disabled={readOnly || busy}
                    onChange={(event) => setDocMonth(event.target.value)}
                  />
                  <span className="text-[11px] text-slate-500">
                    จากใบกำกับเท่านั้น — ใบเสร็จไม่เปลี่ยนเดือนเอกสาร
                  </span>
                  {row.side === "purchase" &&
                  docMonth &&
                  !vatCanSetDocMonth(row, docMonth) ? (
                    <span className="text-[11px] text-amber-700">
                      {VAT_DOC_MONTH_REQUIRES_INVOICE}
                    </span>
                  ) : null}
                </label>
                {vatRequiresReceipt(row.sheet) ? (
                  <label className="grid gap-1 text-sm">
                    <span>วันที่ใบเสร็จ</span>
                    <Input
                      type="date"
                      value={receiptDate}
                      disabled={readOnly || busy}
                      onChange={(event) => setReceiptDate(event.target.value)}
                    />
                    <span className="text-[11px] text-slate-500">
                      สำหรับติดตามเท่านั้น ไม่กระทบเดือนเอกสาร
                    </span>
                  </label>
                ) : null}
              </div>
              <div className="grid gap-2 rounded-md border border-slate-200 p-3">
                <p className="text-sm font-medium text-slate-800">ติดตามเอกสารค้าง</p>
                <p className="text-[11px] text-slate-500">
                  ใช้เมื่อต้องการดึงบิลเก่ารอบก่อน 1 พ.ย. 2569 เข้าคิวติดตาม (หรือบังคับติดตามใบเสร็จก่อนจ่าย)
                </p>
                <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                  <Checkbox
                    checked={watchInvoice}
                    disabled={readOnly || busy}
                    onCheckedChange={(value) => {
                      const next = value === true;
                      setWatchInvoice(next);
                      void saveWatch({ watchInvoice: next, watchReceipt });
                    }}
                  />
                  ติดตามใบกำกับ
                </label>
                {vatRequiresReceipt(row.sheet) ? (
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                    <Checkbox
                      checked={watchReceipt}
                      disabled={readOnly || busy}
                      onCheckedChange={(value) => {
                        const next = value === true;
                        setWatchReceipt(next);
                        void saveWatch({ watchInvoice, watchReceipt: next });
                      }}
                    />
                    ติดตามใบเสร็จ
                  </label>
                ) : null}
              </div>
              {row.side === "purchase" ? (
                <div className="grid gap-2 rounded-md border border-slate-200 p-3">
                  <p className="text-sm font-medium text-slate-800">
                    ยอดตามเอกสาร
                    {row.amount_overridden ? (
                      <span className="ml-2 text-xs font-normal text-amber-700">
                        แก้จากยอดระบบแล้ว
                      </span>
                    ) : null}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <label className="grid gap-1 text-sm">
                      <span>มูลค่า</span>
                      <Input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        value={beforeVat}
                        disabled={!canEditPurchaseAmount || busy}
                        onChange={(event) => setBeforeVat(event.target.value)}
                      />
                    </label>
                    <label className="grid gap-1 text-sm">
                      <span>ภาษี</span>
                      <Input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        value={vatAmount}
                        disabled={!canEditPurchaseAmount || busy}
                        onChange={(event) => setVatAmount(event.target.value)}
                      />
                    </label>
                    <label className="grid gap-1 text-sm">
                      <span>สุทธิ</span>
                      <Input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        value={afterVat}
                        disabled={!canEditPurchaseAmount || busy}
                        onChange={(event) => applyInclusiveTotal(event.target.value)}
                      />
                    </label>
                  </div>
                  {row.book_after_vat != null && row.amount_overridden ? (
                    <p className="text-xs text-slate-500">
                      ยอดระบบ {formatBaht(row.book_after_vat, true)}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500">
                      แก้สุทธิแล้วระบบจะแยกมูลค่า/ภาษี 7% ให้ หรือแก้ทีละช่องได้
                    </p>
                  )}
                  {canEditPurchaseAmount ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void savePurchaseAmounts(false)}
                        disabled={busy}
                      >
                        บันทึกยอดตามเอกสาร
                      </Button>
                      {row.amount_overridden ? (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => void savePurchaseAmounts(true)}
                          disabled={busy}
                        >
                          คืนยอดระบบ
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {readOnly ? null : (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => void savePaid()} disabled={busy}>
                    บันทึกสถานะ
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void saveDocMonth()}
                    disabled={busy}
                  >
                    บันทึกเดือนเอกสาร
                  </Button>
                  {vatRequiresReceipt(row.sheet) ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void saveReceiptDate()}
                      disabled={busy}
                    >
                      บันทึกวันที่ใบเสร็จ
                    </Button>
                  ) : null}
                </div>
              )}
            </div>
            </div>

            {isIssuedToBill(row) ? (
              <p className="text-sm text-slate-600">
                ใบกำกับมาจากใบเต็มในระบบ — ไม่ต้องอัปโหลด
              </p>
            ) : isOnlineTaxVatBill(row.sheet) &&
              isGeneratedVatBill(row.sheet, row.bill_date) ? (
              <VatOnlineBillSheet row={row} />
            ) : isGeneratedVatBill(row.sheet, row.bill_date) ? (
              <>
                <VatReceiptSheet row={row} />
                {files.some((file) => file.kind === "invoice") ? (
                  <div className="print:hidden">
                    <FileGroup
                      title="ไฟล์ที่อัปโหลดเพิ่ม"
                      files={files.filter((file) => file.kind === "invoice")}
                      readOnly={readOnly}
                      allowUpload={false}
                      busy={busy}
                      onUpload={() => undefined}
                      onDelete={(id) => void removeFile(id, "invoice")}
                    />
                  </div>
                ) : null}
              </>
            ) : (
              <FileGroup
                title="ใบกำกับ"
                files={files.filter((file) => file.kind === "invoice")}
                readOnly={readOnly}
                busy={busy}
                onUpload={(file) => void upload("invoice", file)}
                onReject={(reason) => setMessage(reason)}
                onDelete={(id) => void removeFile(id, "invoice")}
              />
            )}
            {vatRequiresReceipt(row.sheet) ? (
              <FileGroup
                title="ใบเสร็จ"
                files={files.filter((file) => file.kind === "receipt")}
                readOnly={readOnly}
                busy={busy}
                onUpload={(file) => void upload("receipt", file)}
                onReject={(reason) => setMessage(reason)}
                onDelete={(id) => void removeFile(id, "receipt")}
              />
            ) : null}

            {expenseFiles.length > 0 ? (
              <section
                className={
                  isGeneratedVatBill(row.sheet, row.bill_date)
                    ? "grid gap-2 print:hidden"
                    : "grid gap-2"
                }
              >
                <h3 className="text-sm font-medium">รูปค่าใช้จ่ายเดิม</h3>
                {row.expense_images_as_invoice ? (
                  <p className="text-xs text-slate-600">
                    ค่าใช้จ่ายออนไลน์ — ใช้รูปเดิมเป็นใบกำกับโดยอัตโนมัติ
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-3">
                  {expenseFiles.map((file) => {
                    const used =
                      row.expense_images_as_invoice ||
                      expenseInvoiceNames.includes(file.name);
                    const canPick = !readOnly && !row.expense_images_as_invoice;
                    return (
                      <div key={file.name} className="grid w-20 gap-1">
                        <a href={file.url} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={file.url}
                            alt={file.name}
                            className={cn(
                              "h-20 w-20 rounded border object-cover",
                              used && "border-emerald-500 ring-1 ring-emerald-500"
                            )}
                          />
                        </a>
                        {used ? (
                          <span className="text-xs font-medium text-emerald-700">ใบกำกับ</span>
                        ) : (
                          <span className="text-xs text-slate-500">มีรูปเอกสาร</span>
                        )}
                        {canPick && used ? (
                          <button
                            type="button"
                            className="text-left text-xs text-slate-600 underline disabled:opacity-50"
                            disabled={busy}
                            onClick={() => void setExpenseInvoice([file.name], false)}
                          >
                            ยกเลิก
                          </button>
                        ) : null}
                        {canPick && !used ? (
                          <label className="flex items-center gap-1 text-xs text-slate-600">
                            <Checkbox
                              checked={expensePending.includes(file.name)}
                              disabled={busy}
                              aria-label={`เลือก ${file.name}`}
                              onCheckedChange={(value) =>
                                setExpensePending((prev) =>
                                  value === true
                                    ? [...prev, file.name]
                                    : prev.filter((name) => name !== file.name)
                                )
                              }
                            />
                            เลือก
                          </label>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                {!readOnly && !row.expense_images_as_invoice ? (
                  <div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || expensePending.length === 0}
                      onClick={() => void setExpenseInvoice(expensePending, true)}
                    >
                      ใช้เป็นใบกำกับ
                      {expensePending.length > 0 ? ` (${expensePending.length})` : ""}
                    </Button>
                  </div>
                ) : null}
              </section>
            ) : null}

            {message ? (
              <p
                className={
                  isGeneratedVatBill(row.sheet, row.bill_date)
                    ? "text-sm text-slate-600 print:hidden"
                    : "text-sm text-slate-600"
                }
              >
                {message}
              </p>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
    <SalesBillDetailDialog
      target={billTarget}
      open={billTarget !== null}
      onOpenChange={(open) => {
        if (!open) setBillTarget(null);
      }}
    />
    <ToBillDialog
      docno={toDocno}
      open={toDocno !== null}
      onOpenChange={(open) => {
        if (!open) setToDocno(null);
      }}
      onOpenTad={(billno) =>
        setBillTarget({ billno, docType: "TAD", source: "sales" })
      }
    />
    <ExpenseLinesDialog
      lineKey={row?.line_key ?? ""}
      month={row?.report_month ?? ""}
      billNo={row?.display_bill_no ?? ""}
      open={expenseOpen}
      onOpenChange={setExpenseOpen}
    />
    </>
  );
}

type ExpenseLine = {
  id: string;
  detail: string | null;
  quantity: number;
  price: number;
  amount: number;
};

function ExpenseLinesDialog({
  lineKey,
  month,
  billNo,
  open,
  onOpenChange,
}: {
  lineKey: string;
  month: string;
  billNo: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const requestKey = open && lineKey ? `${lineKey}|${month}` : "";
  const [loadedKey, setLoadedKey] = useState("");
  const [lines, setLines] = useState<ExpenseLine[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!requestKey) return;
    let cancelled = false;
    const params = new URLSearchParams({ month });
    void fetch(`/api/vat/register/${lineKey}/lines?${params.toString()}`)
      .then(async (res) => {
        const json = (await res.json()) as { lines?: ExpenseLine[]; error?: string };
        if (!res.ok) throw new Error(json.error || "โหลดรายการไม่สำเร็จ");
        if (!cancelled) {
          setLines(json.lines ?? []);
          setError(null);
          setLoadedKey(requestKey);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLines([]);
          setError(err instanceof Error ? err.message : "โหลดรายการไม่สำเร็จ");
          setLoadedKey(requestKey);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [requestKey, lineKey, month]);

  const loading = requestKey !== "" && loadedKey !== requestKey;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="z-[80]"
        className="left-0 top-0 z-[80] flex h-[100dvh] max-h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none p-0 sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[min(92dvh,880px)] sm:w-[min(840px,calc(100vw-2rem))] sm:max-w-none sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-lg"
      >
        <DialogHeader className="shrink-0 space-y-2 border-b px-4 py-4 pr-12 text-left">
          <DialogTitle className="text-base sm:text-lg">
            {billNo || "รายการค่าใช้จ่าย"}
          </DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4">
          {loading ? (
            <p className="py-6 text-sm text-slate-500">กำลังโหลด</p>
          ) : error ? (
            <p className="py-6 text-sm text-red-600">{error}</p>
          ) : lines.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">ไม่มีรายการ</p>
          ) : (
            <div className="overflow-auto rounded-md border">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="text-left">
                    <th className="border-b bg-slate-50 p-2 font-medium">รายละเอียด</th>
                    <th className="border-b bg-slate-50 p-2 font-medium">จำนวน</th>
                    <th className="border-b bg-slate-50 p-2 font-medium">ราคา</th>
                    <th className="border-b bg-slate-50 p-2 font-medium">จำนวนเงิน</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => (
                    <tr key={line.id} className="border-b">
                      <td className="p-2">{line.detail || "—"}</td>
                      <td className="p-2 tabular-nums">{line.quantity}</td>
                      <td className="p-2 tabular-nums">{formatBaht(line.price, true)}</td>
                      <td className="p-2 tabular-nums">{formatBaht(line.amount, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FileGroup({
  title,
  files,
  readOnly,
  allowUpload = true,
  busy,
  onUpload,
  onReject,
  onDelete,
}: {
  title: string;
  files: VatRegisterFile[];
  readOnly: boolean;
  allowUpload?: boolean;
  busy: boolean;
  onUpload: (files: File | File[] | undefined) => void;
  onReject?: (reason: string) => void;
  onDelete: (id: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const canUpload = !readOnly && allowUpload;

  const takeFiles = useCallback(
    (list: FileList | File[] | null | undefined) => {
      if (!canUpload || busy || !list) return;
      const picked = Array.from(list);
      if (picked.length === 0) return;
      const accepted = picked.filter(isVatUploadCandidate);
      if (accepted.length === 0) {
        onReject?.(
          "รองรับเฉพาะรูปภาพ (JPG, PNG, WEBP, HEIC) หรือ PDF จากมือถือหรือเครื่อง"
        );
        return;
      }
      if (accepted.length < picked.length) {
        onReject?.(
          `ข้าม ${picked.length - accepted.length} ไฟล์ที่ไม่รองรับ — จะอัปโหลดเฉพาะรูปหรือ PDF`
        );
      }
      onUpload(accepted.length === 1 ? accepted[0] : accepted);
    },
    [busy, canUpload, onReject, onUpload],
  );

  const openPicker = useCallback(() => {
    if (busy || !canUpload) return;
    fileInputRef.current?.click();
  }, [busy, canUpload]);

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!canUpload || busy) return;
    setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    takeFiles(event.dataTransfer.files);
  }

  return (
    <section className="grid gap-3">
      <h3 className="text-sm font-medium">{title}</h3>

      {canUpload ? (
        <div
          role="button"
          tabIndex={0}
          aria-label={`อัปโหลด${title}`}
          className={cn(
            "rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors touch-manipulation",
            dragging
              ? "border-slate-900 bg-slate-50"
              : "border-slate-300 bg-slate-50/60",
            busy ? "pointer-events-none opacity-60" : "cursor-pointer",
          )}
          onClick={(event) => {
            if (busy) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest("button")) return;
            openPicker();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              openPicker();
            }
          }}
          onDragEnter={onDragOver}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={VAT_FILE_ACCEPT_ATTR}
            multiple
            className="hidden"
            disabled={busy}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => {
              takeFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            disabled={busy}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => {
              takeFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <div className="mx-auto flex max-w-sm flex-col items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-slate-200">
              {busy ? (
                <Loader2 className="h-5 w-5 animate-spin text-slate-600" />
              ) : (
                <Upload className="h-5 w-5 text-slate-600" />
              )}
            </div>
            <div className="grid gap-1">
              <p className="text-sm font-medium text-slate-800">
                {dragging
                  ? "วางไฟล์ที่นี่"
                  : busy
                    ? "กำลังเตรียม/อัปโหลด…"
                    : "ลากวางไฟล์ หรือเลือกจากมือถือ/เครื่อง"}
              </p>
              <p className="text-xs text-slate-500">
                รองรับ JPG, PNG, WEBP, HEIC, PDF — แปลง HEIC และลดขนาดอัตโนมัติ
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full touch-manipulation sm:w-auto"
                disabled={busy}
                onClick={(event) => {
                  event.stopPropagation();
                  openPicker();
                }}
              >
                <ImagePlus className="mr-2 h-4 w-4" />
                เลือกไฟล์
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full touch-manipulation sm:hidden"
                disabled={busy}
                onClick={(event) => {
                  event.stopPropagation();
                  cameraInputRef.current?.click();
                }}
              >
                <Camera className="mr-2 h-4 w-4" />
                ถ่ายรูป
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {files.length === 0 ? (
        <p className="text-sm text-slate-500">ยังไม่มี{title}</p>
      ) : (
        <ul className="grid gap-2">
          {files.map((file) => {
            const isPdf = file.content_type === "application/pdf";
            const isImage = Boolean(
              file.content_type?.startsWith("image/") ||
                (!file.content_type && !isPdf),
            );
            return (
              <li
                key={file.id}
                className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-2"
              >
                <a
                  href={file.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-w-0 flex-1 items-center gap-3"
                >
                  {isImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={file.url}
                      alt={title}
                      className="h-14 w-14 shrink-0 rounded-md border object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border bg-slate-50">
                      <FileText className="h-5 w-5 text-slate-500" />
                    </div>
                  )}
                  <span className="truncate text-sm underline">
                    {isPdf ? `${title} PDF` : title}
                  </span>
                </a>
                {readOnly ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-11 shrink-0 touch-manipulation px-3 text-red-600 hover:bg-red-50 hover:text-red-700"
                    disabled={busy}
                    onClick={() => onDelete(file.id)}
                  >
                    ลบ
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

    </section>
  );
}

function AddOldDocDialog({
  open,
  branch,
  side,
  readOnly,
  onClose,
  onWatched,
  onOpenLine,
}: {
  open: boolean;
  branch: BranchFilter;
  side: SideFilter;
  readOnly: boolean;
  onClose: () => void;
  onWatched: () => void;
  onOpenLine: (row: VatRegisterRow) => void;
}) {
  const [month, setMonth] = useState(() => {
    const [y, m] = VAT_DOC_TRACK_FROM.split("-").map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 1));
    return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<VatRegisterRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ month });
    if (branch !== "ALL") params.set("branch", branch);
    if (side !== "ALL") params.set("side", side);
    void fetch(`/api/vat/register?${params.toString()}`)
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as {
          rows?: VatRegisterRow[];
          error?: string;
        } | null;
        if (!res.ok || !json) {
          throw new Error(json?.error || "โหลดไม่สำเร็จ");
        }
        if (!cancelled) setRows(json.rows ?? []);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRows([]);
          setError(err instanceof Error ? err.message : "โหลดไม่สำเร็จ");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, month, branch, side]);

  const candidates = useMemo(() => {
    return rows
      .filter((row) => !vatDocTrackingOutstanding(row))
      .filter((row) => vatRegisterMatchesQuery(row, query))
      .filter(
        (row) =>
          vatInvoiceCount(row) === 0 ||
          (vatRequiresReceipt(row.sheet) && row.receipt_count === 0)
      )
      .sort(compareVatRegisterRows)
      .slice(0, 80);
  }, [rows, query]);

  async function watchRow(row: VatRegisterRow, kind: "invoice" | "receipt" | "both") {
    if (readOnly) return;
    setBusyKey(row.line_key);
    setError(null);
    try {
      const watchInvoice = kind === "invoice" || kind === "both";
      const watchReceipt =
        (kind === "receipt" || kind === "both") && vatRequiresReceipt(row.sheet);
      const res = await fetch(`/api/vat/register/${row.line_key}/watch`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch: row.branch,
          side: row.side,
          sheet: row.sheet,
          billNo: row.bill_no,
          billDate: row.bill_date,
          sourceRef: row.source_ref,
          reportMonth: row.report_month,
          watchInvoice: watchInvoice || row.watch_invoice === true,
          watchReceipt: watchReceipt || row.watch_receipt === true,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "บันทึกไม่สำเร็จ");
      onWatched();
      onOpenLine({
        ...row,
        watch_invoice: watchInvoice || row.watch_invoice === true,
        watch_receipt: watchReceipt || row.watch_receipt === true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-h-[min(92dvh,720px)] max-w-2xl overflow-hidden p-0">
        <DialogHeader className="border-b px-4 py-3 pr-12 text-left">
          <DialogTitle>เพิ่มเอกสารเก่าเข้าติดตาม</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 px-4 py-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              <span className="text-slate-600">เดือนบิล</span>
              <Input
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="text-slate-600">ค้นหา</span>
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="เลขที่บิล หรือชื่อคู่ค้า"
              />
            </label>
          </div>
          <p className="text-xs text-slate-500">
            เลือกบิลที่ยังไม่อยู่ในคิวอัตโนมัติ แล้วติดตามใบกำกับ / ใบเสร็จ — ใช้ระบบแนบเดิม
          </p>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto border-t px-2 pb-3">
          {loading ? (
            <div className="flex justify-center py-10 text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : candidates.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">ไม่พบรายการที่ต้องติดตามเพิ่ม</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {candidates.map((row) => (
                <li
                  key={row.line_key}
                  className="flex flex-col gap-2 px-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">
                      {thaiDate(vatDocumentDate(row))} · {vatSheetLabel(row.sheet)} ·{" "}
                      {row.party_name || "—"}
                    </p>
                    <BillNumber row={row} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {vatInvoiceCount(row) === 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={readOnly || busyKey === row.line_key}
                        onClick={() => void watchRow(row, "invoice")}
                      >
                        ติดตามใบกำกับ
                      </Button>
                    ) : null}
                    {vatRequiresReceipt(row.sheet) && row.receipt_count === 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={readOnly || busyKey === row.line_key}
                        onClick={() => void watchRow(row, "receipt")}
                      >
                        ติดตามใบเสร็จ
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
