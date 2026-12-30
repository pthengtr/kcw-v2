-- Purchase credit-note document date for the VAT register display.
-- Does not change bill_date, report_month, or line_key, so tax-period
-- membership, evidence, files, and paid status stay on the current book line.

CREATE OR REPLACE FUNCTION public.fn_vat_purchase_credit_note_dates(p_bill_nos text[])
RETURNS TABLE (bill_no text, vendor_cn_date date)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, hq_receive
AS $$
  SELECT DISTINCT ON (matched.bill_no)
    matched.bill_no,
    matched.vendor_cn_date
  FROM (
    SELECT
      upper(btrim(c.vendor_cn_no)) AS bill_no,
      c.vendor_cn_date,
      c.completed_at
    FROM hq_receive.credit_notes c
    WHERE c.status = 'completed'
      AND c.vendor_cn_date IS NOT NULL
      AND nullif(btrim(c.vendor_cn_no), '') IS NOT NULL

    UNION ALL

    SELECT
      upper(btrim(c.cn_billno)) AS bill_no,
      c.vendor_cn_date,
      c.completed_at
    FROM hq_receive.credit_notes c
    WHERE c.status = 'completed'
      AND c.vendor_cn_date IS NOT NULL
      AND nullif(btrim(c.cn_billno), '') IS NOT NULL
  ) matched
  WHERE p_bill_nos IS NOT NULL
    AND matched.bill_no = ANY (
      SELECT upper(btrim(x))
      FROM unnest(p_bill_nos) AS x
      WHERE nullif(btrim(x), '') IS NOT NULL
    )
  ORDER BY matched.bill_no, matched.completed_at DESC NULLS LAST;
$$;

REVOKE ALL ON FUNCTION public.fn_vat_purchase_credit_note_dates(text[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.fn_vat_purchase_credit_note_dates(text[]) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_vat_purchase_credit_note_dates(text[]) TO service_role;

COMMENT ON FUNCTION public.fn_vat_purchase_credit_note_dates(text[]) IS
  'Creditor credit-note dates for purchase VAT display. Does not change tax-book bill_date, report month, or line_key.';

NOTIFY pgrst, 'reload schema';
