-- "ไม่ออกใบสำคัญจ่าย": staff-chosen status for bills without a PV number.
-- Nullable column => existing rows stay pending/issued. Only this column is
-- touched; expense data, payment status, documents and reports are unchanged.

ALTER TABLE public.expense_receipt
  ADD COLUMN IF NOT EXISTS pv_waived_at timestamptz;

COMMENT ON COLUMN public.expense_receipt.pv_waived_at IS
  'Set when staff chose not to issue a PV (no pv_number assigned). NULL = pending or issued.';

CREATE OR REPLACE FUNCTION public.fn_set_expense_pv_waived(
  p_receipt_uuid uuid,
  p_waived boolean
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt public.expense_receipt%ROWTYPE;
  v_at timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT * INTO v_receipt
  FROM public.expense_receipt
  WHERE receipt_uuid = p_receipt_uuid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'expense_receipt not found: %', p_receipt_uuid;
  END IF;

  IF v_receipt.pv_number IS NOT NULL THEN
    RAISE EXCEPTION 'receipt already has a PV number';
  END IF;

  IF v_receipt.doc_type = 'CREDIT_NOTE' THEN
    RAISE EXCEPTION 'credit notes cannot be marked for PV';
  END IF;

  v_at := CASE WHEN p_waived THEN now() ELSE NULL END;

  UPDATE public.expense_receipt
  SET pv_waived_at = v_at
  WHERE receipt_uuid = p_receipt_uuid;

  RETURN v_at;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_set_expense_pv_waived(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_set_expense_pv_waived(uuid, boolean)
  TO authenticated, service_role;

-- Same as the live fn_issue_expense_pv (incl. salary / online-fee exclusions from
-- 20261201140103) plus a guard: waived receipts never receive a PV number.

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

  -- Idempotent: never reassign or mint a second number (incl. soft-cancelled).
  IF v_receipt.pv_number IS NOT NULL THEN
    RETURN v_receipt.pv_number;
  END IF;

  IF v_receipt.doc_type = 'CREDIT_NOTE' THEN
    RAISE EXCEPTION 'credit notes cannot receive a PV';
  END IF;

  IF v_receipt.pv_waived_at IS NOT NULL THEN
    RAISE EXCEPTION 'PV waived for this receipt; switch back to pending first';
  END IF;

  SELECT btrim(COALESCE(pm.payment_description, ''))
    INTO v_payment_description
  FROM public.payment_method pm
  WHERE pm.payment_uuid = v_receipt.payment_uuid;

  IF v_payment_description = 'หักจากรายได้ - ค่าธรรมเนียมออนไลน์' THEN
    RAISE EXCEPTION 'online fee deductions cannot receive a PV';
  END IF;

  IF v_payment_description LIKE '%เงินเดือน%' THEN
    RAISE EXCEPTION 'salary payments cannot receive a PV';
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

NOTIFY pgrst, 'reload schema';
