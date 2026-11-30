-- Manual-only expense PV for director advance refunds from series 6911+.
-- Replaces auto-issue-on-payment_date: ops pass the voucher date at issue time.
-- Format unchanged: [3?]PV + Buddhist YYMM + 3-digit seq.

CREATE OR REPLACE FUNCTION public.fn_issue_expense_pv(
  p_receipt_uuid uuid,
  p_voucher_date date
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt public.expense_receipt%ROWTYPE;
  v_payment_description text;
  v_prefix text;
  v_year int;
  v_month int;
  v_yy text;
  v_mm text;
  v_yymm text;
  v_series text;
  v_seq int;
  v_pv text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF p_voucher_date IS NULL THEN
    RAISE EXCEPTION 'voucher_date required to issue PV';
  END IF;

  SELECT * INTO v_receipt
  FROM public.expense_receipt
  WHERE receipt_uuid = p_receipt_uuid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'expense_receipt not found: %', p_receipt_uuid;
  END IF;

  -- Idempotent: never reassign (incl. soft-cancelled).
  IF v_receipt.pv_number IS NOT NULL THEN
    RETURN v_receipt.pv_number;
  END IF;

  IF v_receipt.doc_type = 'CREDIT_NOTE' THEN
    RAISE EXCEPTION 'credit notes cannot receive a PV';
  END IF;

  SELECT pm.payment_description
    INTO v_payment_description
  FROM public.payment_method pm
  WHERE pm.payment_uuid = v_receipt.payment_uuid;

  IF v_payment_description IS DISTINCT FROM 'คืนเงินสำรองจ่ายกรรมการ' THEN
    RAISE EXCEPTION 'PV issue is only allowed for คืนเงินสำรองจ่ายกรรมการ';
  END IF;

  v_year := EXTRACT(YEAR FROM p_voucher_date)::int;
  v_month := EXTRACT(MONTH FROM p_voucher_date)::int;
  v_yy := lpad(((v_year + 543) % 100)::text, 2, '0');
  v_mm := lpad(v_month::text, 2, '0');
  v_yymm := v_yy || v_mm;

  IF v_yymm < '6911' THEN
    RAISE EXCEPTION 'PV issue starts from series 6911 (November 2569 bill cycle)';
  END IF;

  v_prefix := CASE
    WHEN v_receipt.branch_uuid = '4975a5a1-90e6-443a-9921-c6c637f4631c' THEN '3'
    ELSE ''
  END;
  v_series := v_prefix || 'PV' || v_yymm;

  SELECT COALESCE(MAX(SUBSTRING(r.pv_number FROM length(v_series) + 1)::int), 0) + 1
    INTO v_seq
  FROM public.expense_receipt r
  WHERE r.pv_number LIKE v_series || '%'
    AND r.pv_number ~ ('^' || v_series || '[0-9]{3}$');

  IF v_seq > 999 THEN
    RAISE EXCEPTION 'PV sequence exhausted for series %', v_series;
  END IF;

  v_pv := v_series || lpad(v_seq::text, 3, '0');

  UPDATE public.expense_receipt
  SET pv_number = v_pv,
      payment_date = p_voucher_date,
      pv_cancelled_at = NULL
  WHERE receipt_uuid = p_receipt_uuid
    AND pv_number IS NULL;

  SELECT pv_number INTO v_pv
  FROM public.expense_receipt
  WHERE receipt_uuid = p_receipt_uuid;

  RETURN v_pv;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_issue_expense_pv(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_issue_expense_pv(uuid, date)
  TO authenticated, service_role;

-- Stop auto-assignment: ensure* only returns an existing number (or NULL).
CREATE OR REPLACE FUNCTION public.fn_ensure_expense_pv_number(
  p_receipt_uuid uuid,
  p_force boolean DEFAULT false
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt public.expense_receipt%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT * INTO v_receipt
  FROM public.expense_receipt
  WHERE receipt_uuid = p_receipt_uuid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'expense_receipt not found: %', p_receipt_uuid;
  END IF;

  -- Legacy force path redirects to manual issue when payment_date is already set.
  IF p_force AND v_receipt.pv_number IS NULL THEN
    IF v_receipt.payment_date IS NULL THEN
      RAISE EXCEPTION 'use fn_issue_expense_pv with an explicit voucher date';
    END IF;
    RETURN public.fn_issue_expense_pv(p_receipt_uuid, v_receipt.payment_date);
  END IF;

  RETURN v_receipt.pv_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_ensure_expense_pv_numbers(p_receipt_uuids uuid[])
RETURNS TABLE (receipt_uuid uuid, pv_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF p_receipt_uuids IS NULL THEN
    RETURN;
  END IF;

  FOREACH id IN ARRAY p_receipt_uuids LOOP
    RETURN QUERY
      SELECT id, public.fn_ensure_expense_pv_number(id, false);
  END LOOP;
END;
$$;

-- Soft-cancel any remaining active non-director Nov 2569 PVs (idempotent).
UPDATE public.expense_receipt r
SET pv_cancelled_at = coalesce(r.pv_cancelled_at, now())
FROM public.payment_method pm
WHERE r.payment_uuid = pm.payment_uuid
  AND r.pv_number IS NOT NULL
  AND r.pv_cancelled_at IS NULL
  AND r.pv_number ~ '^(3)?PV6911[0-9]{3}$'
  AND pm.payment_description IS DISTINCT FROM 'คืนเงินสำรองจ่ายกรรมการ';

NOTIFY pgrst, 'reload schema';
