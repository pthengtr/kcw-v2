-- Move evidence/files/status off receive-dated line_keys onto vendor-dated keys.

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

  RAISE NOTICE 'vat_purchase_vendor_bill_date rekey moved % evidence rows', moved;
END;
$$;

NOTIFY pgrst, 'reload schema';
