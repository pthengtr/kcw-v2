-- Reset November 2569 expense PV numbers (PV6911 / 3PV6911) so ops can
-- manually re-issue from a clean list. Numbers are archived first; the
-- immutable trigger is disabled only for this one-shot clear.

CREATE TABLE IF NOT EXISTS public.expense_receipt_pv_clear_log (
  id bigint generated always as identity primary key,
  cleared_at timestamptz not null default now(),
  reason text not null,
  receipt_uuid uuid not null,
  pv_number text not null,
  payment_date date null,
  pv_cancelled_at timestamptz null,
  payment_uuid uuid null,
  branch_uuid uuid null
);

COMMENT ON TABLE public.expense_receipt_pv_clear_log IS
  'Audit of expense_receipt.pv_number values cleared for ops re-issue';

ALTER TABLE public.expense_receipt_pv_clear_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS expense_receipt_pv_clear_log_admin_select
  ON public.expense_receipt_pv_clear_log;
CREATE POLICY expense_receipt_pv_clear_log_admin_select
  ON public.expense_receipt_pv_clear_log
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.kcw_user_roles ur
      WHERE ur.user_id = auth.uid()
        AND ur.role_key = 'admin'
    )
  );

INSERT INTO public.expense_receipt_pv_clear_log (
  reason,
  receipt_uuid,
  pv_number,
  payment_date,
  pv_cancelled_at,
  payment_uuid,
  branch_uuid
)
SELECT
  'clear_november_6911_for_manual_reissue',
  r.receipt_uuid,
  r.pv_number,
  r.payment_date,
  r.pv_cancelled_at,
  r.payment_uuid,
  r.branch_uuid
FROM public.expense_receipt r
WHERE r.pv_number ~ '^(3)?PV6911[0-9]{3}$';

-- Also keep a copy in the existing backup table when present.
INSERT INTO public.expense_receipt_pv_backup (
  receipt_uuid,
  pv_number,
  source,
  voucher_yyyymm,
  branch_uuid
)
SELECT
  r.receipt_uuid,
  r.pv_number,
  'clear_november_6911',
  '6911',
  r.branch_uuid
FROM public.expense_receipt r
WHERE r.pv_number ~ '^(3)?PV6911[0-9]{3}$'
ON CONFLICT (receipt_uuid, source) DO UPDATE
SET pv_number = EXCLUDED.pv_number,
    voucher_yyyymm = EXCLUDED.voucher_yyyymm,
    branch_uuid = EXCLUDED.branch_uuid,
    backed_up_at = now();

ALTER TABLE public.expense_receipt
  DISABLE TRIGGER expense_receipt_pv_number_immutable;

UPDATE public.expense_receipt
SET pv_number = NULL,
    pv_cancelled_at = NULL,
    payment_date = NULL
WHERE pv_number ~ '^(3)?PV6911[0-9]{3}$';

ALTER TABLE public.expense_receipt
  ENABLE TRIGGER expense_receipt_pv_number_immutable;
