-- Widen paid/NOTENO lookup so cross-month purchase rows still resolve PVMAS.
DO $migrate_json$
DECLARE
  fn text;
  old_notes text := $old$
    FROM raw_kcw.raw_hq_pimas_purchase_bills p
    WHERE p."BILLDATE" >= p_from::text
      AND p."BILLDATE" < (p_to + 1)::text
      AND nullif(btrim(p."BILLNO"), '') IS NOT NULL
$old$;
  new_notes text := $new$
    FROM raw_kcw.raw_hq_pimas_purchase_bills p
    WHERE p."BILLDATE" >= (p_from - 45)::text
      AND p."BILLDATE" < (p_to + 1 + 45)::text
      AND nullif(btrim(p."BILLNO"), '') IS NOT NULL
$new$;
BEGIN
  fn := pg_get_functiondef('public.fn_vat_register_json(date,date,text,text,text)'::regprocedure);
  IF position('(p_from - 45)::text' IN fn) > 0 THEN
    RETURN;
  END IF;
  IF position(old_notes IN fn) = 0 THEN
    RAISE NOTICE 'purchase_notes date window not recognized in fn_vat_register_json; skip';
    RETURN;
  END IF;
  fn := replace(fn, old_notes, new_notes);
  IF left(fn, 15) = 'CREATE FUNCTION' THEN
    fn := 'CREATE OR REPLACE FUNCTION' || substr(fn, length('CREATE FUNCTION') + 1);
  END IF;
  EXECUTE fn;
END
$migrate_json$;
