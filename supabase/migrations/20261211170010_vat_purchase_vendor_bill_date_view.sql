-- Keep the unbounded view in sync (orphan heal / rekey match against it).
DO $migrate_view$
DECLARE
  vw text;
  vendor_cte text := $cte$purchase_vendor_dates AS (
         SELECT DISTINCT ON ((upper(btrim(COALESCE(NULLIF(btrim(r.pimas_billno), ''::text), NULLIF(btrim(r.vendor_billno), ''::text))))))
            upper(btrim(COALESCE(NULLIF(btrim(r.pimas_billno), ''::text), NULLIF(btrim(r.vendor_billno), ''::text)))) AS bill_no,
            r.vendor_bill_date
           FROM hq_receive.receipts r
          WHERE r.status = 'confirmed'::text
            AND r.vendor_bill_date IS NOT NULL
            AND COALESCE(NULLIF(btrim(r.pimas_billno), ''::text), NULLIF(btrim(r.vendor_billno), ''::text)) IS NOT NULL
          ORDER BY (upper(btrim(COALESCE(NULLIF(btrim(r.pimas_billno), ''::text), NULLIF(btrim(r.vendor_billno), ''::text))))), r.confirmed_at DESC NULLS LAST, r.updated_at DESC
        ), $cte$;
  old_select_tail text := $old_tail$p."CANCELED",
            p."DONE"
           FROM raw_kcw.raw_hq_pimas_purchase_bills p
          ORDER BY$old_tail$;
  new_select_tail text := $new_tail$p."CANCELED",
            p."DONE",
            v.vendor_bill_date
           FROM raw_kcw.raw_hq_pimas_purchase_bills p
             LEFT JOIN purchase_vendor_dates v ON v.bill_no = upper(btrim(p."BILLNO"))
          ORDER BY$new_tail$;
  old_bill_date text := $old_bd$CASE
                    WHEN "left"(p."BILLDATE", 10) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text THEN "left"(p."BILLDATE", 10)::date
                    ELSE NULL::date
                END AS bill_date$old_bd$;
  new_bill_date text := $new_bd$COALESCE(
                    p.vendor_bill_date,
                    CASE
                        WHEN "left"(p."BILLDATE", 10) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text THEN "left"(p."BILLDATE", 10)::date
                        ELSE NULL::date
                    END
                ) AS bill_date$new_bd$;
BEGIN
  vw := pg_get_viewdef('curated_kcw.vw_vat_register'::regclass, true);
  vw := regexp_replace(vw, ';\s*$', '');
  IF position('purchase_vendor_dates' IN vw) > 0 THEN
    RETURN;
  END IF;

  IF position('purchase_detail AS' IN vw) = 0 THEN
    RAISE EXCEPTION 'purchase_detail missing from vw_vat_register';
  END IF;
  vw := overlay(vw placing vendor_cte from position('purchase_detail AS' IN vw) for 0);

  IF position(old_select_tail IN vw) = 0 THEN
    RAISE EXCEPTION 'purchase_one SELECT/FROM tail missing from vw_vat_register';
  END IF;
  vw := replace(vw, old_select_tail, new_select_tail);

  IF position(old_bill_date IN vw) = 0 THEN
    RAISE EXCEPTION 'purchase bill_date CASE missing from vw_vat_register';
  END IF;
  vw := replace(vw, old_bill_date, new_bill_date);

  EXECUTE 'CREATE OR REPLACE VIEW curated_kcw.vw_vat_register AS ' || vw;
END
$migrate_view$;
