-- Document-tracking opt-in flags for pre-cutoff bills (Tab ติดตามเอกสาร).
-- Auto rules live in the app; these flags only force older / unpaid lines into
-- the queue. Completeness still comes from vat_line_files counts — no duplicates.

ALTER TABLE ops.vat_line_evidence
  ADD COLUMN IF NOT EXISTS watch_invoice boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS watch_receipt boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN ops.vat_line_evidence.watch_invoice IS
  'Opt-in: track missing tax invoice even when bill_date is before 2026-11-01.';
COMMENT ON COLUMN ops.vat_line_evidence.watch_receipt IS
  'Opt-in: track missing receipt even when unpaid or paid_on is before 2026-11-01.';

-- Keep watch flags when bill identity (sheet/bill_no/bill_date) changes.
CREATE OR REPLACE FUNCTION ops.rekey_vat_line_evidence(
  p_from text,
  p_to text,
  p_doc_type text DEFAULT NULL,
  p_bill_no text DEFAULT NULL,
  p_bill_date date DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ops, pg_temp
AS $$
DECLARE
  src ops.vat_line_evidence%ROWTYPE;
  tgt_exists boolean;
  tgt_file_count int;
  tgt_expense_count int;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR btrim(p_from) = '' OR btrim(p_to) = '' THEN
    RETURN false;
  END IF;
  IF p_from = p_to THEN
    RETURN false;
  END IF;

  SELECT * INTO src
  FROM ops.vat_line_evidence
  WHERE line_key = p_from;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM ops.vat_line_evidence WHERE line_key = p_to
  ) INTO tgt_exists;

  SELECT count(*)::int INTO tgt_file_count
  FROM ops.vat_line_files
  WHERE line_key = p_to;

  SELECT count(*)::int INTO tgt_expense_count
  FROM ops.vat_line_expense_invoice_images
  WHERE line_key = p_to;

  -- Do not merge into a target that already has uploads (staff may have re-uploaded).
  IF tgt_file_count > 0 OR tgt_expense_count > 0 THEN
    RETURN false;
  END IF;

  IF NOT tgt_exists THEN
    INSERT INTO ops.vat_line_evidence (
      line_key,
      branch,
      side,
      doc_type,
      bill_no,
      bill_date,
      paid_status,
      paid_on,
      note,
      updated_by,
      updated_at,
      accounting_unused,
      doc_month,
      override_before_vat,
      override_vat,
      override_after_vat,
      receipt_date,
      watch_invoice,
      watch_receipt
    ) VALUES (
      p_to,
      src.branch,
      src.side,
      coalesce(nullif(btrim(p_doc_type), ''), src.doc_type),
      coalesce(nullif(btrim(p_bill_no), ''), src.bill_no),
      coalesce(p_bill_date, src.bill_date),
      src.paid_status,
      src.paid_on,
      src.note,
      src.updated_by,
      now(),
      src.accounting_unused,
      src.doc_month,
      src.override_before_vat,
      src.override_vat,
      src.override_after_vat,
      src.receipt_date,
      coalesce(src.watch_invoice, false),
      coalesce(src.watch_receipt, false)
    );
  ELSE
    UPDATE ops.vat_line_evidence AS t
    SET
      doc_type = coalesce(nullif(btrim(p_doc_type), ''), t.doc_type),
      bill_no = coalesce(nullif(btrim(p_bill_no), ''), t.bill_no),
      bill_date = coalesce(p_bill_date, t.bill_date),
      paid_status = CASE
        WHEN t.paid_status = 'paid' OR src.paid_status = 'paid' THEN 'paid'
        ELSE t.paid_status
      END,
      paid_on = coalesce(t.paid_on, src.paid_on),
      note = coalesce(t.note, src.note),
      accounting_unused = t.accounting_unused OR src.accounting_unused,
      doc_month = coalesce(t.doc_month, src.doc_month),
      override_before_vat = coalesce(t.override_before_vat, src.override_before_vat),
      override_vat = coalesce(t.override_vat, src.override_vat),
      override_after_vat = coalesce(t.override_after_vat, src.override_after_vat),
      receipt_date = coalesce(t.receipt_date, src.receipt_date),
      watch_invoice = coalesce(t.watch_invoice, false) OR coalesce(src.watch_invoice, false),
      watch_receipt = coalesce(t.watch_receipt, false) OR coalesce(src.watch_receipt, false),
      updated_at = now()
    WHERE t.line_key = p_to;
  END IF;

  UPDATE ops.vat_line_files
  SET line_key = p_to
  WHERE line_key = p_from;

  UPDATE ops.vat_line_expense_invoice_images
  SET line_key = p_to
  WHERE line_key = p_from;

  DELETE FROM ops.vat_line_evidence
  WHERE line_key = p_from;

  RETURN true;
END;
$$;

COMMENT ON FUNCTION ops.rekey_vat_line_evidence(text, text, text, text, date) IS
  'Move vat_line_evidence + files (+ watch flags) from an orphaned line_key to the current register key. Returns false if source missing or target already has files.';

-- Expose watch flags on the register JSON used by BOOK and tracking views.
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
          'paid_from_reminder', rem.payment_date IS NOT NULL,
          'note', e.note,
          'accounting_unused', coalesce(e.accounting_unused, false),
          'doc_month', e.doc_month,
          'watch_invoice', coalesce(e.watch_invoice, false),
          'watch_receipt', coalesce(e.watch_receipt, false),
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
  'VAT book lines plus evidence counts and watch_invoice/watch_receipt flags. paid_from_reminder includes payment_reminder and/or paid PVMAS (VOUCDATE) via PIMAS.NOTENO.';
