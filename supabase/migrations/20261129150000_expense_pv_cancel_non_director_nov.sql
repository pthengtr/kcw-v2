-- Phase 3 follow-up (reopen):
-- 1) Ensure fn_ensure_expense_pv_number Phase 3 rules are live (140000 may be
--    in git but not yet applied on hosted DB).
-- 2) Soft-cancel Nov 2569 (PV6911 / 3PV6911) PVs that are NOT
--    "คืนเงินสำรองจ่ายกรรมการ" — keep pv_number for history / no-reuse / bank refs.
-- 3) Cancelled rows stay off the normal voucher list via pv_cancelled_at.

-- ---------------------------------------------------------------------------
-- A) Soft-cancel column (active PV = pv_number IS NOT NULL AND pv_cancelled_at IS NULL)
-- ---------------------------------------------------------------------------
ALTER TABLE public.expense_receipt
  ADD COLUMN IF NOT EXISTS pv_cancelled_at timestamptz NULL;

COMMENT ON COLUMN public.expense_receipt.pv_cancelled_at IS
  'When set, pv_number is retained for audit/no-reuse but hidden from the normal voucher list.';

CREATE INDEX IF NOT EXISTS expense_receipt_pv_active_idx
  ON public.expense_receipt (pv_number)
  WHERE pv_number IS NOT NULL AND pv_cancelled_at IS NULL;

-- ---------------------------------------------------------------------------
-- B) Phase 3 auto-issue rules (idempotent; same as 20261129140000)
-- ---------------------------------------------------------------------------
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

  -- Idempotent: never reassign or reuse an existing number (incl. cancelled).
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

  -- Continue after highest assigned number in series (active + cancelled; no reuse).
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
      pv_cancelled_at = NULL
  WHERE receipt_uuid = p_receipt_uuid
    AND pv_number IS NULL;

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

-- ---------------------------------------------------------------------------
-- C) Cancel unnecessary Nov 2569 PVs (company-paid / non-director refund)
--    Keep director-advance-refund PVs. Keep numbers; do not delete receipts.
-- ---------------------------------------------------------------------------
WITH to_cancel AS (
  SELECT
    r.receipt_uuid,
    r.pv_number,
    r.branch_uuid,
    CASE
      WHEN length(r.pv_number) = 9 THEN
        ((2500 + substring(r.pv_number from 3 for 2)::int - 543)::text
         || substring(r.pv_number from 5 for 2))
      ELSE
        ((2500 + substring(r.pv_number from 4 for 2)::int - 543)::text
         || substring(r.pv_number from 6 for 2))
    END AS voucher_yyyymm
  FROM public.expense_receipt r
  JOIN public.payment_method pm ON pm.payment_uuid = r.payment_uuid
  WHERE r.pv_number ~ '^(3)?PV6911[0-9]{3}$'
    AND r.pv_cancelled_at IS NULL
    AND pm.payment_description IS DISTINCT FROM 'คืนเงินสำรองจ่ายกรรมการ'
)
UPDATE public.expense_receipt r
SET pv_cancelled_at = now()
FROM to_cancel c
WHERE r.receipt_uuid = c.receipt_uuid
  AND r.pv_cancelled_at IS NULL;

INSERT INTO public.expense_receipt_pv_backup (
  receipt_uuid, pv_number, source, voucher_yyyymm, branch_uuid
)
SELECT
  r.receipt_uuid,
  r.pv_number,
  'cancelled_nov2569_policy',
  CASE
    WHEN length(r.pv_number) = 9 THEN
      ((2500 + substring(r.pv_number from 3 for 2)::int - 543)::text
       || substring(r.pv_number from 5 for 2))
    ELSE
      ((2500 + substring(r.pv_number from 4 for 2)::int - 543)::text
       || substring(r.pv_number from 6 for 2))
  END,
  r.branch_uuid
FROM public.expense_receipt r
JOIN public.payment_method pm ON pm.payment_uuid = r.payment_uuid
WHERE r.pv_number ~ '^(3)?PV6911[0-9]{3}$'
  AND r.pv_cancelled_at IS NOT NULL
  AND pm.payment_description IS DISTINCT FROM 'คืนเงินสำรองจ่ายกรรมการ'
ON CONFLICT (receipt_uuid, source) DO NOTHING;

NOTIFY pgrst, 'reload schema';
