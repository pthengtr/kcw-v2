-- Soft-cancel an issued expense PV from the expense UI.
-- Keeps pv_number for audit / no-reuse. Touches only PV cancel fields —
-- expense bill, credit notes, attachments, tax reports and BI amounts stay intact.

ALTER TABLE public.expense_receipt
  ADD COLUMN IF NOT EXISTS pv_cancel_reason text NULL;

COMMENT ON COLUMN public.expense_receipt.pv_cancel_reason IS
  'Staff reason when soft-cancelling a PV; set together with pv_cancelled_at. Number retained.';

CREATE OR REPLACE FUNCTION public.fn_cancel_expense_pv(
  p_receipt_uuid uuid,
  p_reason text
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, bank
AS $$
DECLARE
  v_receipt public.expense_receipt%ROWTYPE;
  v_reason text;
  v_at timestamptz;
  v_linked boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  v_reason := btrim(COALESCE(p_reason, ''));
  IF v_reason = '' THEN
    RAISE EXCEPTION 'ต้องระบุเหตุผลการยกเลิกใบสำคัญจ่าย';
  END IF;

  SELECT * INTO v_receipt
  FROM public.expense_receipt
  WHERE receipt_uuid = p_receipt_uuid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'expense_receipt not found: %', p_receipt_uuid;
  END IF;

  IF v_receipt.pv_number IS NULL OR btrim(v_receipt.pv_number) = '' THEN
    RAISE EXCEPTION 'ยังไม่มีใบสำคัญจ่ายให้ยกเลิก';
  END IF;

  IF v_receipt.pv_cancelled_at IS NOT NULL THEN
    RETURN v_receipt.pv_cancelled_at;
  END IF;

  -- Block when linked to a bank-statement / payment match (expense_pv).
  SELECT EXISTS (
    SELECT 1
    FROM bank.statement_lines sl
    WHERE sl.matched_ref_type = 'expense_pv'
      AND (
        sl.matched_ref_id = v_receipt.receipt_uuid::text
        OR sl.matched_ref_id ILIKE '%' || v_receipt.receipt_uuid::text || '%'
        OR sl.matched_ref_id = v_receipt.pv_number
        OR sl.matched_ref_id ILIKE '%' || v_receipt.pv_number || '%'
        OR COALESCE(sl.match_notes, '') ILIKE '%' || v_receipt.pv_number || '%'
      )
  )
  INTO v_linked;

  IF v_linked THEN
    RAISE EXCEPTION
      'ไม่สามารถยกเลิกได้ เพราะผูกกับรายการชำระเงินหรือ Bank Statement แล้ว';
  END IF;

  v_at := now();

  UPDATE public.expense_receipt
  SET pv_cancelled_at = v_at,
      pv_cancel_reason = v_reason
  WHERE receipt_uuid = p_receipt_uuid
    AND pv_number IS NOT NULL
    AND pv_cancelled_at IS NULL;

  RETURN v_at;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cancel_expense_pv(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_cancel_expense_pv(uuid, text)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
