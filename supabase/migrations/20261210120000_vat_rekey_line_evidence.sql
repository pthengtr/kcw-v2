-- Move VAT evidence/files when bill identity (sheet/bill_no/bill_date) changes
-- so invoice/receipt images are not orphaned on a stale line_key.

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
      receipt_date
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
      src.receipt_date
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
  'Move vat_line_evidence + files from an orphaned line_key to the current register key. Returns false if source missing or target already has files.';

REVOKE ALL ON FUNCTION ops.rekey_vat_line_evidence(text, text, text, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.rekey_vat_line_evidence(text, text, text, text, date) TO service_role;

-- One-shot: reattach purchase orphans that still match a single live register row
-- by branch + bill_no, only when the target has no files yet.
DO $$
DECLARE
  rec record;
  moved int := 0;
BEGIN
  FOR rec IN
    WITH orphans AS (
      SELECT
        e.line_key AS old_key,
        e.branch,
        e.bill_no,
        e.doc_type,
        e.bill_date
      FROM ops.vat_line_evidence e
      WHERE e.side = 'purchase'
        AND NOT EXISTS (
          SELECT 1 FROM curated_kcw.vw_vat_register r WHERE r.line_key = e.line_key
        )
        AND (
          EXISTS (SELECT 1 FROM ops.vat_line_files f WHERE f.line_key = e.line_key)
          OR EXISTS (
            SELECT 1 FROM ops.vat_line_expense_invoice_images x WHERE x.line_key = e.line_key
          )
        )
    ),
    targets AS (
      SELECT
        o.old_key,
        r.line_key AS new_key,
        r.sheet,
        r.bill_no,
        r.bill_date,
        count(*) OVER (PARTITION BY o.old_key) AS match_count,
        (
          SELECT count(*)::int FROM ops.vat_line_files f WHERE f.line_key = r.line_key
        ) AS target_files,
        (
          SELECT count(*)::int
          FROM ops.vat_line_expense_invoice_images x
          WHERE x.line_key = r.line_key
        ) AS target_expense
      FROM orphans o
      JOIN curated_kcw.vw_vat_register r
        ON r.side = 'purchase'
       AND r.branch = o.branch
       AND upper(btrim(r.bill_no)) = upper(btrim(o.bill_no))
    )
    SELECT old_key, new_key, sheet, bill_no, bill_date
    FROM targets
    WHERE match_count = 1
      AND target_files = 0
      AND target_expense = 0
      AND old_key <> new_key
  LOOP
    IF ops.rekey_vat_line_evidence(
      rec.old_key,
      rec.new_key,
      rec.sheet,
      rec.bill_no,
      rec.bill_date
    ) THEN
      moved := moved + 1;
    END IF;
  END LOOP;

  RAISE NOTICE 'vat_rekey_line_evidence one-shot moved % orphan rows', moved;
END;
$$;

NOTIFY pgrst, 'reload schema';
