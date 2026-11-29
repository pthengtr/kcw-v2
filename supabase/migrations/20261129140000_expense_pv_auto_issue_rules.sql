-- Expense PV auto-issue policy from 1 พ.ย. 2569 (2026-11-01):
--   - Auto-assign only for "คืนเงินสำรองจ่ายกรรมการ" when payment_date is set
--   - Other methods stay without PV unless manually forced (admin)
--   - Series month comes from payment_date (not created_at / bill-key day)
-- Existing pv_number values remain immutable; next seq continues after MAX.

DROP FUNCTION IF EXISTS public.fn_ensure_expense_pv_number(uuid);
DROP FUNCTION IF EXISTS public.fn_ensure_expense_pv_number(uuid, boolean);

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
  v_voucher_type text;
  v_payment_description text;
  v_prefix text;
  v_issue date;
  v_year int;
  v_month int;
  v_yy text;
  v_mm text;
  v_series text;
  v_seq int;
  v_pv text;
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

  -- Idempotent: never reassign or reuse an existing number.
  IF v_receipt.pv_number IS NOT NULL THEN
    RETURN v_receipt.pv_number;
  END IF;

  IF v_receipt.doc_type = 'CREDIT_NOTE' THEN
    RETURN NULL;
  END IF;

  SELECT pm.voucher_type, pm.payment_description
    INTO v_voucher_type, v_payment_description
  FROM public.payment_method pm
  WHERE pm.payment_uuid = v_receipt.payment_uuid;

  IF v_voucher_type = 'skip' AND NOT p_force THEN
    RETURN NULL;
  END IF;

  IF p_force THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.kcw_user_roles ur
      WHERE ur.user_id = auth.uid()
        AND ur.role_key = 'admin'
    ) THEN
      RAISE EXCEPTION 'not authorized to force-issue PV';
    END IF;

    IF v_receipt.payment_date IS NULL THEN
      RAISE EXCEPTION 'payment_date required to issue PV';
    END IF;
  ELSE
    -- Auto: director advance refund + real payment date only.
    IF v_payment_description IS DISTINCT FROM 'คืนเงินสำรองจ่ายกรรมการ' THEN
      RETURN NULL;
    END IF;
    IF v_receipt.payment_date IS NULL THEN
      RETURN NULL;
    END IF;
  END IF;

  v_issue := v_receipt.payment_date;
  v_year := EXTRACT(YEAR FROM v_issue)::int;
  v_month := EXTRACT(MONTH FROM v_issue)::int;
  v_yy := lpad(((v_year + 543) % 100)::text, 2, '0');
  v_mm := lpad(v_month::text, 2, '0');

  v_prefix := CASE
    WHEN v_receipt.branch_uuid = '4975a5a1-90e6-443a-9921-c6c637f4631c' THEN '3'
    ELSE ''
  END;
  v_series := v_prefix || 'PV' || v_yy || v_mm;

  -- Continue after the highest assigned number in this series (no reuse).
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
  SET pv_number = v_pv
  WHERE receipt_uuid = p_receipt_uuid
    AND pv_number IS NULL;

  -- Re-read in case a concurrent writer won the race.
  SELECT pv_number INTO v_pv
  FROM public.expense_receipt
  WHERE receipt_uuid = p_receipt_uuid;

  RETURN v_pv;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_ensure_expense_pv_number(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_ensure_expense_pv_number(uuid, boolean)
  TO authenticated, service_role;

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

REVOKE ALL ON FUNCTION public.fn_ensure_expense_pv_numbers(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_ensure_expense_pv_numbers(uuid[])
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
