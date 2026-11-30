-- Support ticket: move PV6910075–PV6910078 from Oct 2569 (6910) to Nov 2569 (6911).
--
-- Context: bills were keyed into expense_receipt on 2026-11-11 03:xx (naive local /
-- UTC components) and the original PV backfill used
--   EXTRACT(DAY FROM (created_at AT TIME ZONE 'Asia/Bangkok'))
-- under a UTC session, which treated early-morning Nov 11 as day 10 → Oct series.
-- Payments themselves are in November. Cutoff rules for other bills stay unchanged.
--
-- Plan (checked refs first: bank.statement_lines notes use receipt numbers only;
-- ops VAT already on Nov; raw_kcw VOUCNO has no PV6910075–78):
--   * PV6910075 (Air Bubble / กสิกร 4759) — clear PV only (non-director; no re-issue).
--   * PV6910076–PV6910078 (คืนเงินสำรองจ่ายกรรมการ) — clear then re-issue as 6911
--     with voucher/payment date 2026-11-04 (real refund date).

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
  'reperiod_6910075_78_oct_to_nov_2569',
  r.receipt_uuid,
  r.pv_number,
  r.payment_date,
  r.pv_cancelled_at,
  r.payment_uuid,
  r.branch_uuid
FROM public.expense_receipt r
WHERE r.pv_number IN ('PV6910075', 'PV6910076', 'PV6910077', 'PV6910078');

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
  'reperiod_oct_to_nov_6910075_78',
  '6910',
  r.branch_uuid
FROM public.expense_receipt r
WHERE r.pv_number IN ('PV6910075', 'PV6910076', 'PV6910077', 'PV6910078')
ON CONFLICT (receipt_uuid, source) DO UPDATE
SET pv_number = EXCLUDED.pv_number,
    voucher_yyyymm = EXCLUDED.voucher_yyyymm,
    branch_uuid = EXCLUDED.branch_uuid,
    backed_up_at = now();

ALTER TABLE public.expense_receipt
  DISABLE TRIGGER expense_receipt_pv_number_immutable;

-- Clear all four; keep payment_date / bill / evidence intact.
UPDATE public.expense_receipt
SET pv_number = NULL,
    pv_cancelled_at = NULL
WHERE pv_number IN ('PV6910075', 'PV6910076', 'PV6910077', 'PV6910078');

-- Re-issue director refunds into Nov 2569 series with real refund date 4 Nov 2569.
-- Order preserves prior seq (076 → first free, then 077, then 078).
DO $$
DECLARE
  v_receipt record;
  v_seq int;
  v_pv text;
  v_series text := 'PV6911';
BEGIN
  SELECT COALESCE(MAX(SUBSTRING(r.pv_number FROM length(v_series) + 1)::int), 0)
    INTO v_seq
  FROM public.expense_receipt r
  WHERE r.pv_number LIKE v_series || '%'
    AND r.pv_number ~ ('^' || v_series || '[0-9]{3}$');

  FOR v_receipt IN
    SELECT r.receipt_uuid, r.pv_number AS old_hint, r.receipt_number, r.receipt_date
    FROM public.expense_receipt r
    JOIN public.payment_method pm ON pm.payment_uuid = r.payment_uuid
    WHERE r.receipt_uuid IN (
      '09d6c6ee-9b60-4150-a38e-c85b98d0002b', -- was PV6910076
      'ddffbb92-92ee-44d9-84a5-cd8c2ea0a394', -- was PV6910077
      '54f9badf-44db-4121-8822-09aed986ec1b'  -- was PV6910078
    )
      AND r.pv_number IS NULL
      AND pm.payment_description = 'คืนเงินสำรองจ่ายกรรมการ'
    ORDER BY
      CASE r.receipt_uuid
        WHEN '09d6c6ee-9b60-4150-a38e-c85b98d0002b' THEN 1
        WHEN 'ddffbb92-92ee-44d9-84a5-cd8c2ea0a394' THEN 2
        WHEN '54f9badf-44db-4121-8822-09aed986ec1b' THEN 3
      END
  LOOP
    v_seq := v_seq + 1;
    IF v_seq > 999 THEN
      RAISE EXCEPTION 'PV sequence exhausted for series %', v_series;
    END IF;
    v_pv := v_series || lpad(v_seq::text, 3, '0');

    UPDATE public.expense_receipt
    SET pv_number = v_pv,
        payment_date = DATE '2026-11-04',
        pv_cancelled_at = NULL
    WHERE receipt_uuid = v_receipt.receipt_uuid
      AND pv_number IS NULL;

    INSERT INTO public.expense_receipt_pv_backup (
      receipt_uuid, pv_number, source, voucher_yyyymm, branch_uuid
    )
    SELECT
      receipt_uuid,
      pv_number,
      'reperiod_applied_nov_6911',
      '6911',
      branch_uuid
    FROM public.expense_receipt
    WHERE receipt_uuid = v_receipt.receipt_uuid
    ON CONFLICT (receipt_uuid, source) DO UPDATE
    SET pv_number = EXCLUDED.pv_number,
        voucher_yyyymm = EXCLUDED.voucher_yyyymm,
        branch_uuid = EXCLUDED.branch_uuid,
        backed_up_at = now();
  END LOOP;
END $$;

ALTER TABLE public.expense_receipt
  ENABLE TRIGGER expense_receipt_pv_number_immutable;

-- Sanity: Air Bubble stays without PV; three directors have active 6911 numbers.
DO $$
DECLARE
  v_air text;
  v_dir int;
BEGIN
  SELECT pv_number INTO v_air
  FROM public.expense_receipt
  WHERE receipt_uuid = 'faae0741-2305-4683-bc53-570f12cc5018';

  IF v_air IS NOT NULL THEN
    RAISE EXCEPTION 'Air Bubble PV6910075 clear failed; still %', v_air;
  END IF;

  SELECT count(*) INTO v_dir
  FROM public.expense_receipt
  WHERE receipt_uuid IN (
      '09d6c6ee-9b60-4150-a38e-c85b98d0002b',
      'ddffbb92-92ee-44d9-84a5-cd8c2ea0a394',
      '54f9badf-44db-4121-8822-09aed986ec1b'
    )
    AND pv_number ~ '^PV6911[0-9]{3}$'
    AND payment_date = DATE '2026-11-04'
    AND pv_cancelled_at IS NULL;

  IF v_dir <> 3 THEN
    RAISE EXCEPTION 'Expected 3 director Nov PVs, found %', v_dir;
  END IF;
END $$;
