-- Permanent expense payment-voucher (PV / 3PV) document numbers.
-- Previously computed on the voucher screen by display order; that drifted when
-- bills were added later and broke Bank Statement references.

-- 1) Live column
ALTER TABLE public.expense_receipt
  ADD COLUMN IF NOT EXISTS pv_number text NULL;

COMMENT ON COLUMN public.expense_receipt.pv_number IS
  'Permanent payment voucher document number (PVYYMM### / 3PVYYMM###). Assigned once; never recomputed from list order.';

CREATE UNIQUE INDEX IF NOT EXISTS expense_receipt_pv_number_uidx
  ON public.expense_receipt (pv_number)
  WHERE pv_number IS NOT NULL;

-- 2) Backup of pre-change mappings (display-order snapshot + bank overrides)
CREATE TABLE IF NOT EXISTS public.expense_receipt_pv_backup (
  receipt_uuid uuid NOT NULL REFERENCES public.expense_receipt (receipt_uuid),
  pv_number text NOT NULL,
  source text NOT NULL,
  voucher_yyyymm text NOT NULL,
  branch_uuid uuid NOT NULL,
  backed_up_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (receipt_uuid, source)
);

COMMENT ON TABLE public.expense_receipt_pv_backup IS
  'Backup of PV↔receipt_uuid mappings taken before permanent pv_number cutover.';

CREATE INDEX IF NOT EXISTS expense_receipt_pv_backup_pv_number_idx
  ON public.expense_receipt_pv_backup (pv_number);

ALTER TABLE public.expense_receipt_pv_backup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS expense_receipt_pv_backup_admin_select
  ON public.expense_receipt_pv_backup;
CREATE POLICY expense_receipt_pv_backup_admin_select
  ON public.expense_receipt_pv_backup
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.kcw_user_roles ur
      WHERE ur.user_id = auth.uid()
        AND ur.role_key = 'admin'
    )
  );

-- 3) Immutable once set
CREATE OR REPLACE FUNCTION public.trg_expense_receipt_pv_number_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.pv_number IS NOT NULL
     AND NEW.pv_number IS DISTINCT FROM OLD.pv_number THEN
    RAISE EXCEPTION 'expense_receipt.pv_number is immutable once assigned (% → %)',
      OLD.pv_number, NEW.pv_number;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS expense_receipt_pv_number_immutable
  ON public.expense_receipt;
CREATE TRIGGER expense_receipt_pv_number_immutable
  BEFORE UPDATE OF pv_number ON public.expense_receipt
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_expense_receipt_pv_number_immutable();

-- 4) Allocate next permanent PV for one receipt (idempotent)
CREATE OR REPLACE FUNCTION public.fn_ensure_expense_pv_number(p_receipt_uuid uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt public.expense_receipt%ROWTYPE;
  v_voucher_type text;
  v_prefix text;
  v_local timestamp;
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

  IF v_receipt.pv_number IS NOT NULL THEN
    RETURN v_receipt.pv_number;
  END IF;

  IF v_receipt.doc_type = 'CREDIT_NOTE' THEN
    RETURN NULL;
  END IF;

  SELECT pm.voucher_type INTO v_voucher_type
  FROM public.payment_method pm
  WHERE pm.payment_uuid = v_receipt.payment_uuid;

  IF v_voucher_type = 'skip' THEN
    RETURN NULL;
  END IF;

  v_prefix := CASE
    WHEN v_receipt.branch_uuid = '4975a5a1-90e6-443a-9921-c6c637f4631c' THEN '3'
    ELSE ''
  END;

  v_local := v_receipt.created_at AT TIME ZONE 'Asia/Bangkok';
  IF EXTRACT(DAY FROM v_local) < 11 THEN
    v_local := v_local - INTERVAL '1 month';
  END IF;
  v_year := EXTRACT(YEAR FROM v_local)::int;
  v_month := EXTRACT(MONTH FROM v_local)::int;
  v_yy := lpad(((v_year + 543) % 100)::text, 2, '0');
  v_mm := lpad(v_month::text, 2, '0');
  v_series := v_prefix || 'PV' || v_yy || v_mm;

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
  WHERE receipt_uuid = p_receipt_uuid;

  RETURN v_pv;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_ensure_expense_pv_number(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_ensure_expense_pv_number(uuid) TO authenticated, service_role;

-- 5) Batch ensure (voucher page)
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
      SELECT id, public.fn_ensure_expense_pv_number(id);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_ensure_expense_pv_numbers(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_ensure_expense_pv_numbers(uuid[]) TO authenticated, service_role;

-- 6) Backfill: snapshot display-order, overlay clean bank refs, write pv_number
DO $$
DECLARE
  syp uuid := '4975a5a1-90e6-443a-9921-c6c637f4631c';
BEGIN
  -- 6a) Display-order baseline → backup
  WITH eligible AS (
    SELECT
      r.receipt_uuid,
      r.branch_uuid,
      r.receipt_date,
      r.receipt_number,
      r.created_at,
      CASE
        WHEN EXTRACT(DAY FROM (r.created_at AT TIME ZONE 'Asia/Bangkok')) < 11
          THEN (date_trunc('month', (r.created_at AT TIME ZONE 'Asia/Bangkok') - INTERVAL '1 month'))
        ELSE date_trunc('month', r.created_at AT TIME ZONE 'Asia/Bangkok')
      END AS voucher_month
    FROM public.expense_receipt r
    JOIN public.payment_method pm ON pm.payment_uuid = r.payment_uuid
    WHERE r.doc_type IS DISTINCT FROM 'CREDIT_NOTE'
      AND pm.voucher_type IS DISTINCT FROM 'skip'
      AND r.pv_number IS NULL
  ),
  numbered AS (
    SELECT
      e.*,
      to_char(e.voucher_month, 'YYYYMM') AS voucher_yyyymm,
      CASE WHEN e.branch_uuid = syp THEN '3' ELSE '' END AS branch_prefix,
      lpad((((EXTRACT(YEAR FROM e.voucher_month)::int + 543) % 100))::text, 2, '0') AS yy,
      lpad(EXTRACT(MONTH FROM e.voucher_month)::int::text, 2, '0') AS mm,
      row_number() OVER (
        PARTITION BY e.branch_uuid, e.voucher_month
        ORDER BY e.receipt_date ASC, e.receipt_number ASC, e.receipt_uuid ASC
      ) AS seq
    FROM eligible e
  ),
  assigned AS (
    SELECT
      n.receipt_uuid,
      n.branch_uuid,
      n.voucher_yyyymm,
      (n.branch_prefix || 'PV' || n.yy || n.mm || lpad(n.seq::text, 3, '0')) AS pv_number
    FROM numbered n
  )
  INSERT INTO public.expense_receipt_pv_backup (
    receipt_uuid, pv_number, source, voucher_yyyymm, branch_uuid
  )
  SELECT
    a.receipt_uuid,
    a.pv_number,
    'display_order',
    a.voucher_yyyymm,
    a.branch_uuid
  FROM assigned a
  ON CONFLICT (receipt_uuid, source) DO NOTHING;

  -- 6b) Bank-statement overlays (single UUID ref + single PV in notes, unambiguous)
  WITH bank_hits AS (
    SELECT
      sl.matched_ref_id::uuid AS receipt_uuid,
      (regexp_match(sl.match_notes, '(3?PV[0-9]{7})'))[1] AS pv_number
    FROM bank.statement_lines sl
    WHERE sl.matched_ref_type = 'expense_pv'
      AND sl.matched_ref_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND sl.match_notes ~ '3?PV[0-9]{7}'
  ),
  clean AS (
    SELECT bh.receipt_uuid, bh.pv_number
    FROM bank_hits bh
    WHERE bh.pv_number IS NOT NULL
    GROUP BY bh.receipt_uuid, bh.pv_number
  ),
  uuid_ok AS (
    SELECT receipt_uuid
    FROM clean
    GROUP BY receipt_uuid
    HAVING count(*) = 1
  ),
  pv_ok AS (
    SELECT pv_number
    FROM clean
    GROUP BY pv_number
    HAVING count(*) = 1
  ),
  preferred AS (
    SELECT c.receipt_uuid, c.pv_number
    FROM clean c
    JOIN uuid_ok u ON u.receipt_uuid = c.receipt_uuid
    JOIN pv_ok p ON p.pv_number = c.pv_number
    JOIN public.expense_receipt r ON r.receipt_uuid = c.receipt_uuid
  )
  INSERT INTO public.expense_receipt_pv_backup (
    receipt_uuid, pv_number, source, voucher_yyyymm, branch_uuid
  )
  SELECT
    p.receipt_uuid,
    p.pv_number,
    'bank_statement',
    CASE
      WHEN length(p.pv_number) = 9 THEN
        ((2500 + substring(p.pv_number from 3 for 2)::int - 543)::text
         || substring(p.pv_number from 5 for 2))
      ELSE
        ((2500 + substring(p.pv_number from 4 for 2)::int - 543)::text
         || substring(p.pv_number from 6 for 2))
    END,
    r.branch_uuid
  FROM preferred p
  JOIN public.expense_receipt r ON r.receipt_uuid = p.receipt_uuid
  ON CONFLICT (receipt_uuid, source) DO NOTHING;

  -- 6c) PV-as-ref bank rows for November in-use (matched_ref_id is the PV number)
  -- Map PV6911034 → health-check receipt "พรอนันต์" (notes + amount).
  INSERT INTO public.expense_receipt_pv_backup (
    receipt_uuid, pv_number, source, voucher_yyyymm, branch_uuid
  )
  SELECT
    r.receipt_uuid,
    'PV6911034',
    'bank_statement',
    '202611',
    r.branch_uuid
  FROM public.expense_receipt r
  WHERE r.receipt_uuid = '950795b3-da73-4c3b-8cc2-a99424e2a456'
  ON CONFLICT (receipt_uuid, source) DO NOTHING;

  -- 6d) Apply: bank preferred wins, else display_order; resolve PV uniqueness
  WITH display AS (
    SELECT receipt_uuid, pv_number, branch_uuid, voucher_yyyymm
    FROM public.expense_receipt_pv_backup
    WHERE source = 'display_order'
  ),
  bank AS (
    SELECT DISTINCT ON (receipt_uuid)
      receipt_uuid, pv_number, branch_uuid, voucher_yyyymm
    FROM public.expense_receipt_pv_backup
    WHERE source = 'bank_statement'
    ORDER BY receipt_uuid, backed_up_at DESC
  ),
  -- Start from display; overlay bank where the PV is free or already that receipt
  base AS (
    SELECT d.receipt_uuid, d.pv_number, d.branch_uuid, d.voucher_yyyymm
    FROM display d
  ),
  bank_applied AS (
    SELECT
      COALESCE(b.receipt_uuid, x.receipt_uuid) AS receipt_uuid,
      COALESCE(b.pv_number, x.pv_number) AS pv_number,
      COALESCE(b.branch_uuid, x.branch_uuid) AS branch_uuid,
      COALESCE(b.voucher_yyyymm, x.voucher_yyyymm) AS voucher_yyyymm
    FROM base x
    FULL OUTER JOIN bank b ON b.receipt_uuid = x.receipt_uuid
  ),
  -- If bank PV collides with another receipt's display PV, drop the other for now
  ranked AS (
    SELECT
      ba.*,
      row_number() OVER (
        PARTITION BY ba.pv_number
        ORDER BY
          CASE WHEN EXISTS (
            SELECT 1 FROM bank b WHERE b.receipt_uuid = ba.receipt_uuid AND b.pv_number = ba.pv_number
          ) THEN 0 ELSE 1 END,
          ba.receipt_uuid
      ) AS pv_rank
    FROM bank_applied ba
    WHERE ba.receipt_uuid IS NOT NULL AND ba.pv_number IS NOT NULL
  ),
  winners AS (
    SELECT receipt_uuid, pv_number, branch_uuid, voucher_yyyymm
    FROM ranked
    WHERE pv_rank = 1
  ),
  missing AS (
    SELECT d.receipt_uuid, d.branch_uuid, d.voucher_yyyymm, d.pv_number AS baseline_pv
    FROM display d
    WHERE NOT EXISTS (SELECT 1 FROM winners w WHERE w.receipt_uuid = d.receipt_uuid)
  ),
  series_max AS (
    SELECT
      regexp_replace(w.pv_number, '[0-9]{3}$', '') AS series,
      MAX(RIGHT(w.pv_number, 3)::int) AS max_seq
    FROM winners w
    GROUP BY 1
  ),
  reassigned AS (
    SELECT
      m.receipt_uuid,
      m.branch_uuid,
      m.voucher_yyyymm,
      (
        regexp_replace(m.baseline_pv, '[0-9]{3}$', '')
        || lpad(
          (
            COALESCE(sm.max_seq, 0)
            + row_number() OVER (
              PARTITION BY regexp_replace(m.baseline_pv, '[0-9]{3}$', '')
              ORDER BY m.baseline_pv, m.receipt_uuid
            )
          )::text,
          3,
          '0'
        )
      ) AS pv_number
    FROM missing m
    LEFT JOIN series_max sm
      ON sm.series = regexp_replace(m.baseline_pv, '[0-9]{3}$', '')
  ),
  final_map AS (
    SELECT receipt_uuid, pv_number FROM winners
    UNION ALL
    SELECT receipt_uuid, pv_number FROM reassigned
  )
  UPDATE public.expense_receipt r
  SET pv_number = f.pv_number
  FROM final_map f
  WHERE r.receipt_uuid = f.receipt_uuid
    AND r.pv_number IS NULL;

  -- 6e) Final applied snapshot
  INSERT INTO public.expense_receipt_pv_backup (
    receipt_uuid, pv_number, source, voucher_yyyymm, branch_uuid
  )
  SELECT
    r.receipt_uuid,
    r.pv_number,
    'applied',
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
  WHERE r.pv_number IS NOT NULL
  ON CONFLICT (receipt_uuid, source) DO NOTHING;
END $$;

NOTIFY pgrst, 'reload schema';
