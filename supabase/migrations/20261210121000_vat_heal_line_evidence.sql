-- Auto-heal: find a unique orphaned evidence row for the same bill and rekey it.

CREATE OR REPLACE FUNCTION ops.heal_vat_line_evidence(
  p_to text,
  p_branch text,
  p_side text,
  p_bill_no text,
  p_doc_type text DEFAULT NULL,
  p_bill_date date DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ops, curated_kcw, pg_temp
AS $$
DECLARE
  tgt_files int;
  tgt_expense int;
  orphan_key text;
  orphan_count int;
BEGIN
  IF p_to IS NULL OR btrim(p_to) = '' THEN
    RETURN false;
  END IF;
  IF p_branch IS NULL OR p_side IS NULL OR nullif(btrim(p_bill_no), '') IS NULL THEN
    RETURN false;
  END IF;

  SELECT count(*)::int INTO tgt_files
  FROM ops.vat_line_files
  WHERE line_key = p_to;
  SELECT count(*)::int INTO tgt_expense
  FROM ops.vat_line_expense_invoice_images
  WHERE line_key = p_to;
  IF tgt_files > 0 OR tgt_expense > 0 THEN
    RETURN false;
  END IF;

  SELECT count(*)::int, min(e.line_key)
  INTO orphan_count, orphan_key
  FROM ops.vat_line_evidence e
  WHERE e.branch = p_branch
    AND e.side = p_side
    AND upper(btrim(e.bill_no)) = upper(btrim(p_bill_no))
    AND e.line_key <> p_to
    AND NOT EXISTS (
      SELECT 1 FROM curated_kcw.vw_vat_register r WHERE r.line_key = e.line_key
    )
    AND (
      EXISTS (SELECT 1 FROM ops.vat_line_files f WHERE f.line_key = e.line_key)
      OR EXISTS (
        SELECT 1 FROM ops.vat_line_expense_invoice_images x WHERE x.line_key = e.line_key
      )
    );

  IF orphan_count <> 1 OR orphan_key IS NULL THEN
    RETURN false;
  END IF;

  RETURN ops.rekey_vat_line_evidence(
    orphan_key,
    p_to,
    p_doc_type,
    p_bill_no,
    p_bill_date
  );
END;
$$;

COMMENT ON FUNCTION ops.heal_vat_line_evidence(text, text, text, text, text, date) IS
  'If p_to has no files, rekey the unique orphaned evidence row that shares branch/side/bill_no.';

REVOKE ALL ON FUNCTION ops.heal_vat_line_evidence(text, text, text, text, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.heal_vat_line_evidence(text, text, text, text, text, date) TO service_role;

NOTIFY pgrst, 'reload schema';
