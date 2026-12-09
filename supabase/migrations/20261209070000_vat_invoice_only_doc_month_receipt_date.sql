-- DOC month follows invoice uploads only. Receipt uploads track receipt_date
-- and must not move accounting_month.

ALTER TABLE ops.vat_line_evidence
  ADD COLUMN IF NOT EXISTS receipt_date date;

COMMENT ON COLUMN ops.vat_line_evidence.receipt_date IS
  'Editable receipt tracking date (YYYY-MM-DD). When null, derived from first receipt upload (Bangkok calendar day).';

COMMENT ON FUNCTION ops.vat_register_accounting_month(date, timestamptz, text, date, boolean) IS
  'VAT DOC-view month: doc_month, else bill month for TAR*/TO/TAD*, else first invoice upload Bangkok − 10 days (receipts ignored).';

DROP VIEW IF EXISTS ops.vw_vat_register_accounting;

CREATE VIEW ops.vw_vat_register_accounting AS
WITH base AS MATERIALIZED (
  SELECT
    line_key,
    report_month,
    branch,
    side,
    sheet,
    source,
    source_ref,
    bill_date,
    date_trunc('month', bill_date)::date AS bill_month,
    bill_no,
    display_bill_no,
    party_name,
    tax_id,
    before_vat,
    vat,
    after_vat,
    detail,
    remark
  FROM curated_kcw.vw_vat_register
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
),
issued_to AS MATERIALIZED (
  SELECT DISTINCT upper(btrim(tad_billno)) AS tad_billno
  FROM to_bill.invoices
  WHERE status = 'issued'
    AND upper(btrim(docno)) ~ '^TO[0-9]{4}-[0-9]{3,}$'
)
SELECT
  b.line_key,
  b.report_month,
  b.branch,
  b.side,
  b.sheet,
  b.source,
  b.source_ref,
  b.bill_date,
  b.bill_month,
  b.bill_no,
  b.display_bill_no,
  b.party_name,
  b.tax_id,
  coalesce(e.override_before_vat, b.before_vat) AS before_vat,
  coalesce(e.override_vat, b.vat) AS vat,
  coalesce(e.override_after_vat, b.after_vat) AS after_vat,
  b.detail,
  b.remark,
  e.paid_status,
  e.paid_on,
  e.accounting_unused,
  e.doc_month,
  ops.vat_register_accounting_month(
    e.doc_month,
    f.first_invoice_uploaded_at,
    b.sheet,
    b.bill_date,
    ito.tad_billno IS NOT NULL
  ) AS accounting_month,
  f.first_uploaded_at,
  f.last_uploaded_at,
  f.first_invoice_uploaded_at,
  f.first_receipt_uploaded_at,
  f.last_receipt_uploaded_at,
  coalesce(
    e.receipt_date,
    CASE
      WHEN f.first_receipt_uploaded_at IS NOT NULL
        THEN (f.first_receipt_uploaded_at AT TIME ZONE 'Asia/Bangkok')::date
      ELSE NULL
    END
  ) AS receipt_date,
  coalesce(f.invoice_count, 0) AS invoice_count,
  coalesce(f.receipt_count, 0) AS receipt_count,
  b.before_vat AS book_before_vat,
  b.vat AS book_vat,
  b.after_vat AS book_after_vat,
  (e.override_after_vat IS NOT NULL) AS amount_overridden
FROM base b
LEFT JOIN ops.vat_line_evidence e ON e.line_key = b.line_key
LEFT JOIN files f ON f.line_key = b.line_key
LEFT JOIN issued_to ito ON ito.tad_billno = upper(btrim(b.bill_no));

REVOKE ALL ON ops.vw_vat_register_accounting FROM PUBLIC;
GRANT SELECT ON ops.vw_vat_register_accounting TO service_role;

CREATE OR REPLACE FUNCTION public.fn_vat_register_accounting_json(
  p_month date,
  p_branch text DEFAULT NULL,
  p_side text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, curated_kcw, raw_kcw, billgen, ops, to_bill
SET statement_timeout = '60s'
AS $$
  WITH p AS (
    SELECT
      p_month AS month_start,
      (p_month + INTERVAL '1 month - 1 day')::date AS month_end
  ),
  files AS (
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
  ),
  issued_to AS (
    SELECT DISTINCT upper(btrim(tad_billno)) AS tad_billno
    FROM to_bill.invoices
    WHERE status = 'issued'
      AND upper(btrim(docno)) ~ '^TO[0-9]{4}-[0-9]{3,}$'
  ),
  -- Lines that belong to this accounting month but were billed in another month.
  out_keys AS (
    SELECT e.line_key, e.bill_date
    FROM ops.vat_line_evidence e
    LEFT JOIN files f ON f.line_key = e.line_key
    LEFT JOIN issued_to ito
      ON ito.tad_billno = upper(btrim(e.bill_no))
     AND upper(btrim(e.doc_type)) = 'TAD'
    CROSS JOIN p
    WHERE p.month_start IS NOT NULL
      AND e.bill_date IS NOT NULL
      AND (e.bill_date < p.month_start OR e.bill_date > p.month_end)
      AND ops.vat_register_accounting_month(
        e.doc_month,
        f.first_invoice_uploaded_at,
        e.doc_type,
        e.bill_date,
        ito.tad_billno IS NOT NULL
      ) = p.month_start
  ),
  bounds AS (
    SELECT
      CASE
        WHEN p.month_start IS NULL THEN DATE '1900-01-01'
        ELSE LEAST(
          p.month_start,
          coalesce((SELECT min(bill_date) FROM out_keys), p.month_start)
        )
      END AS d_from,
      CASE
        WHEN p.month_start IS NULL THEN CURRENT_DATE
        ELSE GREATEST(
          p.month_end,
          coalesce((SELECT max(bill_date) FROM out_keys), p.month_end)
        )
      END AS d_to
    FROM p
  ),
  books AS (
    SELECT r.*
    FROM bounds b
    CROSS JOIN LATERAL public.fn_vat_register(b.d_from, b.d_to, 'created') r
  ),
  rows AS (
    SELECT
      b.line_key,
      b.report_month,
      b.branch,
      b.side,
      b.sheet,
      b.source,
      b.source_ref,
      b.bill_date,
      date_trunc('month', b.bill_date)::date AS bill_month,
      b.bill_no,
      b.display_bill_no,
      b.party_name,
      b.tax_id,
      coalesce(e.override_before_vat, b.before_vat) AS before_vat,
      coalesce(e.override_vat, b.vat) AS vat,
      coalesce(e.override_after_vat, b.after_vat) AS after_vat,
      b.before_vat AS book_before_vat,
      b.vat AS book_vat,
      b.after_vat AS book_after_vat,
      (e.override_after_vat IS NOT NULL) AS amount_overridden,
      b.detail,
      b.remark,
      e.paid_status,
      e.paid_on,
      e.accounting_unused,
      e.doc_month,
      ops.vat_register_accounting_month(
        e.doc_month,
        f.first_invoice_uploaded_at,
        b.sheet,
        b.bill_date,
        ito.tad_billno IS NOT NULL
      ) AS accounting_month,
      f.first_uploaded_at,
      f.last_uploaded_at,
      f.first_invoice_uploaded_at,
      f.first_receipt_uploaded_at,
      f.last_receipt_uploaded_at,
      coalesce(
        e.receipt_date,
        CASE
          WHEN f.first_receipt_uploaded_at IS NOT NULL
            THEN (f.first_receipt_uploaded_at AT TIME ZONE 'Asia/Bangkok')::date
          ELSE NULL
        END
      ) AS receipt_date,
      coalesce(f.invoice_count, 0) AS invoice_count,
      coalesce(f.receipt_count, 0) AS receipt_count
    FROM books b
    LEFT JOIN ops.vat_line_evidence e ON e.line_key = b.line_key
    LEFT JOIN files f ON f.line_key = b.line_key
    LEFT JOIN issued_to ito
      ON ito.tad_billno = upper(btrim(b.bill_no))
     AND upper(btrim(b.sheet)) = 'TAD'
    CROSS JOIN p
    WHERE (p.month_start IS NULL OR ops.vat_register_accounting_month(
        e.doc_month,
        f.first_invoice_uploaded_at,
        b.sheet,
        b.bill_date,
        ito.tad_billno IS NOT NULL
      ) = p.month_start)
      AND (p_branch IS NULL OR b.branch = p_branch)
      AND (p_side IS NULL OR b.side = p_side)
  )
  SELECT coalesce(
    jsonb_agg(to_jsonb(r) ORDER BY r.bill_date, r.bill_no),
    '[]'::jsonb
  )
  FROM rows r;
$$;

REVOKE ALL ON FUNCTION public.fn_vat_register_accounting_json(date, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.fn_vat_register_accounting_json(date, text, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_vat_register_accounting_json(date, text, text) TO service_role;

COMMENT ON FUNCTION public.fn_vat_register_accounting_json(date, text, text) IS
  'VAT book lines for accounting by document month. TAR*/TO/TAD* use bill month; other lines use first invoice upload Bangkok − 10 days (receipts do not set DOC month).';

-- Bill-month JSON: same invoice-only accounting_month + receipt_date fields.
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
      nullif(btrim(p."NOTENO"), '') AS noteno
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
    SELECT DISTINCT ON (k.line_key)
      k.line_key,
      pr.payment_date
    FROM line_keys k
    JOIN paid_reminders pr ON pr.note_key = k.note_key
    WHERE pr.note_count = 1
       OR (
         k.party_key IS NOT NULL
         AND pr.party_key = k.party_key
       )
    ORDER BY k.line_key, pr.payment_date DESC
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
