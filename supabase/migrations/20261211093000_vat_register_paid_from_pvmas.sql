-- Overlay VAT paid_status/paid_on from PARTS9 PVMAS (AP pay-notes ground truth)
-- in addition to the legacy public.payment_reminder match.
--
-- Why: payment_reminder.payment_date stopped updating after 2026-08-27, so
-- credit purchase lines paid in Nov–Dec 2569 still showed as unpaid in
-- fn_vat_register_json even though PVMAS had settled them.
--
-- Matching rules (aligned with ชำระเจ้าหนี้ V2 / pay-notes):
--   bill → PIMAS.BILLNO → PIMAS.NOTENO → PVMAS.NOTENO
--   paid only when PVMAS.PAID='Y' and CANCELED<>'Y'
--   and the PIMAS bill itself is PAID='Y' (partial / open note stays unpaid)
--   payment date = PVMAS.VOUCDATE (settle/voucher date), not NOTEDATE
-- Multi-bill notes share one VOUCDATE across every linked PIMAS bill.
-- Does not write ops.vat_line_evidence or touch tax amounts / accounting month.

CREATE OR REPLACE FUNCTION public.fn_vat_register_json(
  p_from date,
  p_to date,
  p_branch text DEFAULT NULL,
  p_side text DEFAULT NULL,
  p_expense text DEFAULT 'created'
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, curated_kcw, raw_kcw, billgen, ops
AS $$
  WITH books AS MATERIALIZED (
    SELECT r.*
    FROM public.fn_vat_register(p_from, p_to, p_expense) r
    WHERE (p_branch IS NULL OR r.branch = p_branch)
      AND (p_side IS NULL OR r.side = p_side)
  ),
  purchase_notes AS MATERIALIZED (
    SELECT DISTINCT ON (upper(btrim(p."BILLNO")))
      upper(btrim(p."BILLNO")) AS bill_no,
      nullif(btrim(p."NOTENO"), '') AS noteno,
      upper(btrim(coalesce(p."PAID", ''))) AS paid,
      coalesce(nullif(btrim(p."CANCELED"), ''), 'N') AS canceled
    FROM raw_kcw.raw_hq_pimas_purchase_bills p
    WHERE p."BILLDATE" >= p_from::text
      AND p."BILLDATE" < (p_to + 1)::text
      AND nullif(btrim(p."BILLNO"), '') IS NOT NULL
    ORDER BY
      upper(btrim(p."BILLNO")),
      (curated_kcw.fn_vat_num(p."TAX") = 0),
      p._ingested_at DESC NULLS LAST
  ),
  sales_notes AS MATERIALIZED (
    SELECT DISTINCT ON (upper(btrim(s."BILLNO")))
      upper(btrim(s."BILLNO")) AS bill_no,
      nullif(btrim(s."NOTENO"), '') AS noteno
    FROM curated_kcw.fact_sales_bills_all s
    WHERE s."BILLDATE" >= p_from::text
      AND s."BILLDATE" < (p_to + 1)::text
      AND nullif(btrim(s."BILLNO"), '') IS NOT NULL
      AND nullif(btrim(s."NOTENO"), '') IS NOT NULL
    ORDER BY upper(btrim(s."BILLNO"))
  ),
  reminder_keys AS MATERIALIZED (
    SELECT lower(btrim(note_id)) AS note_key, count(*)::int AS note_count
    FROM public.payment_reminder
    WHERE nullif(btrim(note_id), '') IS NOT NULL
    GROUP BY 1
  ),
  paid_reminders AS MATERIALIZED (
    SELECT
      lower(btrim(r.note_id)) AS note_key,
      nullif(lower(btrim(py.party_name)), '') AS party_key,
      r.payment_date,
      k.note_count
    FROM public.payment_reminder r
    JOIN reminder_keys k ON k.note_key = lower(btrim(r.note_id))
    LEFT JOIN public.party py ON py.party_uuid = r.party_uuid
    WHERE r.payment_date IS NOT NULL
      AND nullif(btrim(r.note_id), '') IS NOT NULL
  ),
  -- Latest active paid PVMAS voucher per NOTENO. VOUCDATE = วันที่ชำระจริง.
  paid_pvmas AS MATERIALIZED (
    SELECT DISTINCT ON (upper(btrim(v."NOTENO")))
      lower(btrim(v."NOTENO")) AS note_key,
      nullif(btrim(v."VOUCDATE"), '')::date AS payment_date
    FROM raw_kcw.raw_hq_pvmas_notes_vouchers v
    WHERE coalesce(nullif(btrim(v."CANCELED"), ''), 'N') <> 'Y'
      AND upper(btrim(coalesce(v."PAID", ''))) = 'Y'
      AND nullif(btrim(v."NOTENO"), '') IS NOT NULL
      AND nullif(btrim(v."VOUCDATE"), '') IS NOT NULL
    ORDER BY upper(btrim(v."NOTENO")), v._ingested_at DESC NULLS LAST
  ),
  line_keys AS MATERIALIZED (
    SELECT
      b.line_key,
      lower(b.bill_no) AS note_key,
      nullif(lower(btrim(b.party_name)), '') AS party_key
    FROM books b
    WHERE nullif(btrim(b.bill_no), '') IS NOT NULL

    UNION ALL

    SELECT
      b.line_key,
      lower(pn.noteno),
      nullif(lower(btrim(b.party_name)), '')
    FROM books b
    JOIN purchase_notes pn
      ON b.side = 'purchase'
     AND b.source = 'parts9'
     AND pn.bill_no = b.bill_no
    WHERE pn.noteno IS NOT NULL

    UNION ALL

    SELECT
      b.line_key,
      lower(sn.noteno),
      nullif(lower(btrim(b.party_name)), '')
    FROM books b
    JOIN sales_notes sn
      ON b.side = 'sales'
     AND b.source = 'parts9'
     AND sn.bill_no = b.bill_no
    WHERE sn.noteno IS NOT NULL

    UNION ALL

    SELECT
      b.line_key,
      lower(b.remark),
      nullif(lower(btrim(b.party_name)), '')
    FROM books b
    WHERE b.source = 'expense'
      AND nullif(btrim(b.remark), '') IS NOT NULL
  ),
  matched AS MATERIALIZED (
    SELECT DISTINCT ON (u.line_key)
      u.line_key,
      u.payment_date
    FROM (
      SELECT
        k.line_key,
        pr.payment_date
      FROM line_keys k
      JOIN paid_reminders pr ON pr.note_key = k.note_key
      WHERE pr.note_count = 1
         OR (
           k.party_key IS NOT NULL
           AND pr.party_key = k.party_key
         )

      UNION ALL

      SELECT
        b.line_key,
        pv.payment_date
      FROM books b
      JOIN purchase_notes pn
        ON b.side = 'purchase'
       AND b.source = 'parts9'
       AND pn.bill_no = b.bill_no
      JOIN paid_pvmas pv ON pv.note_key = lower(pn.noteno)
      WHERE pn.noteno IS NOT NULL
        AND pn.paid = 'Y'
        AND pn.canceled <> 'Y'
    ) u
    ORDER BY u.line_key, u.payment_date DESC NULLS LAST
  ),
  files AS MATERIALIZED (
    SELECT
      line_key,
      min(uploaded_at) AS first_uploaded_at,
      max(uploaded_at) AS last_uploaded_at,
      min(uploaded_at) FILTER (WHERE kind = 'invoice') AS first_invoice_uploaded_at,
      min(uploaded_at) FILTER (WHERE kind = 'receipt') AS first_receipt_uploaded_at,
      max(uploaded_at) FILTER (WHERE kind = 'receipt') AS last_receipt_uploaded_at,
      count(*) FILTER (WHERE kind = 'invoice')::int AS invoice_count,
      count(*) FILTER (WHERE kind = 'receipt')::int AS receipt_count
    FROM ops.vat_line_files
    GROUP BY line_key
  )
  SELECT coalesce(
    jsonb_agg(
      (
        to_jsonb(b) || jsonb_build_object(
          'paid_status', CASE
            WHEN e.paid_status = 'paid' OR rem.payment_date IS NOT NULL THEN 'paid'
            ELSE 'unpaid'
          END,
          'paid_on', CASE
            WHEN e.paid_status = 'paid' AND e.paid_on IS NOT NULL THEN e.paid_on
            WHEN rem.payment_date IS NOT NULL THEN rem.payment_date::date
            ELSE e.paid_on
          END,
          -- True when auto-matched from payment_reminder and/or PVMAS (read-only in UI).
          'paid_from_reminder', rem.payment_date IS NOT NULL,
          'note', e.note,
          'accounting_unused', coalesce(e.accounting_unused, false),
          'doc_month', e.doc_month,
          'first_uploaded_at', f.first_uploaded_at,
          'last_uploaded_at', f.last_uploaded_at,
          'first_invoice_uploaded_at', f.first_invoice_uploaded_at,
          'first_receipt_uploaded_at', f.first_receipt_uploaded_at,
          'last_receipt_uploaded_at', f.last_receipt_uploaded_at,
          'receipt_date', coalesce(
            e.receipt_date,
            CASE
              WHEN f.first_receipt_uploaded_at IS NOT NULL
                THEN (f.first_receipt_uploaded_at AT TIME ZONE 'Asia/Bangkok')::date
              ELSE NULL
            END
          ),
          'before_vat', coalesce(e.override_before_vat, b.before_vat),
          'vat', coalesce(e.override_vat, b.vat),
          'after_vat', coalesce(e.override_after_vat, b.after_vat),
          'book_before_vat', b.before_vat,
          'book_vat', b.vat,
          'book_after_vat', b.after_vat,
          'amount_overridden', e.override_after_vat IS NOT NULL,
          'accounting_month', ops.vat_register_accounting_month(
            e.doc_month,
            f.first_invoice_uploaded_at,
            b.sheet,
            b.bill_date,
            false
          ),
          'invoice_count', coalesce(f.invoice_count, 0),
          'receipt_count', coalesce(f.receipt_count, 0)
        )
      )
      ORDER BY b.bill_date, b.bill_no
    ),
    '[]'::jsonb
  )
  FROM books b
  LEFT JOIN ops.vat_line_evidence e ON e.line_key = b.line_key
  LEFT JOIN files f ON f.line_key = b.line_key
  LEFT JOIN matched rem ON rem.line_key = b.line_key;
$$;

REVOKE ALL ON FUNCTION public.fn_vat_register_json(date, date, text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.fn_vat_register_json(date, date, text, text, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_vat_register_json(date, date, text, text, text) TO service_role;

COMMENT ON FUNCTION public.fn_vat_register_json(date, date, text, text, text) IS
  'VAT book lines plus evidence counts. paid_from_reminder is true when matched to a paid payment_reminder and/or a non-cancelled paid PVMAS voucher (VOUCDATE) via PIMAS.NOTENO.';
