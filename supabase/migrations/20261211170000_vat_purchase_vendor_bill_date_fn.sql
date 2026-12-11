-- Purchase VAT book date: prefer hq_receive.receipts.vendor_bill_date (tax
-- invoice date) over PIMAS.BILLDATE (goods receive / PARTS9 posting date).
-- Do not mutate PARTS9. Widen the PIMAS/PIDET read window for cross-month
-- receive vs invoice dates, then filter on the final bill_date. Rekey evidence
-- so invoice/receipt images and paid/doc flags follow the new line_key.

ALTER FUNCTION public.fn_vat_register(date, date, text)
  SET search_path = public, curated_kcw, raw_kcw, billgen, hq_receive;

DO $migrate$
DECLARE
  fn text;
  old_purchase text := $old_purchase$purchase_detail AS (
  SELECT DISTINCT ON (upper(btrim(d."BILLNO")))
    upper(btrim(d."BILLNO")) AS bill_no,
    nullif(btrim(d."DETAIL"), '') AS detail
  FROM raw_kcw.raw_hq_pidet_purchase_lines d
  WHERE upper(btrim(coalesce(d."ISVAT", ''))) = 'Y'
    AND nullif(btrim(d."BILLNO"), '') IS NOT NULL
    AND d."BILLDATE" >= p_from::text
    AND d."BILLDATE" < (p_to + 1)::text
  ORDER BY
    upper(btrim(d."BILLNO")),
    abs(curated_kcw.fn_vat_num(d."AMOUNT")) DESC,
    d."LINE"
),
purchase_one AS (
  SELECT DISTINCT ON (upper(btrim(p."BILLNO")))
    p.*
  FROM raw_kcw.raw_hq_pimas_purchase_bills p
  WHERE p."BILLDATE" >= p_from::text
    AND p."BILLDATE" < (p_to + 1)::text
  ORDER BY
    upper(btrim(p."BILLNO")),
    (curated_kcw.fn_vat_num(p."TAX") = 0),
    p._ingested_at DESC NULLS LAST
),
purchase_bills AS (
  SELECT
    'HQ'::text AS branch,
    upper(btrim(p."BILLNO")) AS bill_no,
    CASE
      WHEN left(p."BILLDATE", 10) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        THEN left(p."BILLDATE", 10)::date
      ELSE NULL
    END AS bill_date,
    CASE
      -- Notebook 31 loads BOOK_1_0, BOOK_2_0, BOOK_5_0, BOOK_6_0, and BOOK_UNKNOWN.
      -- A blank book number is Unknown. Other book numbers are not in the tax book.
      WHEN nullif(btrim(p."BOOKNO"), '') IS NULL THEN 'Unknown'
      WHEN regexp_replace(btrim(p."BOOKNO"), '\.0$', '') IN ('1', '1_0') THEN 'เครดิต'
      WHEN regexp_replace(btrim(p."BOOKNO"), '\.0$', '') IN ('2', '2_0') THEN 'สด'
      WHEN regexp_replace(btrim(p."BOOKNO"), '\.0$', '') IN ('5', '5_0') THEN 'ลดหนี้ซื้อ'
      WHEN regexp_replace(btrim(p."BOOKNO"), '\.0$', '') IN ('6', '6_0') THEN 'เพิ่มหนี้ซื้อ'
      ELSE NULL
    END AS sheet,
    nullif(btrim(p."ACCTNAME"), '') AS party_name,
    curated_kcw.fn_vat_tax_id(p."REMARKS") AS tax_id,
    curated_kcw.fn_vat_num(p."BEFORETAX") AS before_vat,
    curated_kcw.fn_vat_num(p."TAX") AS vat,
    curated_kcw.fn_vat_num(p."AFTERTAX") AS after_vat,
    det.detail,
    nullif(btrim(p."PO"), '') AS remark
  FROM purchase_one p
  JOIN purchase_detail det
    ON det.bill_no = upper(btrim(p."BILLNO"))
),$old_purchase$;
  new_purchase text := $new_purchase$purchase_vendor_dates AS (
  -- HQ-receive stores the supplier tax-invoice date; PIMAS.BILLDATE is the
  -- receive/posting date and must not drive the purchase VAT book.
  SELECT DISTINCT ON (
    upper(btrim(coalesce(
      nullif(btrim(r.pimas_billno), ''),
      nullif(btrim(r.vendor_billno), '')
    )))
  )
    upper(btrim(coalesce(
      nullif(btrim(r.pimas_billno), ''),
      nullif(btrim(r.vendor_billno), '')
    ))) AS bill_no,
    r.vendor_bill_date
  FROM hq_receive.receipts r
  WHERE r.status = 'confirmed'
    AND r.vendor_bill_date IS NOT NULL
    AND coalesce(
      nullif(btrim(r.pimas_billno), ''),
      nullif(btrim(r.vendor_billno), '')
    ) IS NOT NULL
  ORDER BY
    upper(btrim(coalesce(
      nullif(btrim(r.pimas_billno), ''),
      nullif(btrim(r.vendor_billno), '')
    ))),
    r.confirmed_at DESC NULLS LAST,
    r.updated_at DESC
),
purchase_detail AS (
  SELECT DISTINCT ON (upper(btrim(d."BILLNO")))
    upper(btrim(d."BILLNO")) AS bill_no,
    nullif(btrim(d."DETAIL"), '') AS detail
  FROM raw_kcw.raw_hq_pidet_purchase_lines d
  WHERE upper(btrim(coalesce(d."ISVAT", ''))) = 'Y'
    AND nullif(btrim(d."BILLNO"), '') IS NOT NULL
    -- Widen so cross-month vendor_bill_date rows still resolve DETAIL.
    AND d."BILLDATE" >= (p_from - 45)::text
    AND d."BILLDATE" < (p_to + 1 + 45)::text
  ORDER BY
    upper(btrim(d."BILLNO")),
    abs(curated_kcw.fn_vat_num(d."AMOUNT")) DESC,
    d."LINE"
),
purchase_one AS (
  SELECT DISTINCT ON (upper(btrim(p."BILLNO")))
    p.*,
    v.vendor_bill_date
  FROM raw_kcw.raw_hq_pimas_purchase_bills p
  LEFT JOIN purchase_vendor_dates v
    ON v.bill_no = upper(btrim(p."BILLNO"))
  WHERE (
      (
        p."BILLDATE" >= (p_from - 45)::text
        AND p."BILLDATE" < (p_to + 1 + 45)::text
      )
      OR (
        v.vendor_bill_date IS NOT NULL
        AND v.vendor_bill_date >= p_from
        AND v.vendor_bill_date <= p_to
      )
    )
  ORDER BY
    upper(btrim(p."BILLNO")),
    (curated_kcw.fn_vat_num(p."TAX") = 0),
    p._ingested_at DESC NULLS LAST
),
purchase_bills AS (
  SELECT
    'HQ'::text AS branch,
    upper(btrim(p."BILLNO")) AS bill_no,
    coalesce(
      p.vendor_bill_date,
      CASE
        WHEN left(p."BILLDATE", 10) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          THEN left(p."BILLDATE", 10)::date
        ELSE NULL
      END
    ) AS bill_date,
    CASE
      -- Notebook 31 loads BOOK_1_0, BOOK_2_0, BOOK_5_0, BOOK_6_0, and BOOK_UNKNOWN.
      -- A blank book number is Unknown. Other book numbers are not in the tax book.
      WHEN nullif(btrim(p."BOOKNO"), '') IS NULL THEN 'Unknown'
      WHEN regexp_replace(btrim(p."BOOKNO"), '\.0$', '') IN ('1', '1_0') THEN 'เครดิต'
      WHEN regexp_replace(btrim(p."BOOKNO"), '\.0$', '') IN ('2', '2_0') THEN 'สด'
      WHEN regexp_replace(btrim(p."BOOKNO"), '\.0$', '') IN ('5', '5_0') THEN 'ลดหนี้ซื้อ'
      WHEN regexp_replace(btrim(p."BOOKNO"), '\.0$', '') IN ('6', '6_0') THEN 'เพิ่มหนี้ซื้อ'
      ELSE NULL
    END AS sheet,
    nullif(btrim(p."ACCTNAME"), '') AS party_name,
    curated_kcw.fn_vat_tax_id(p."REMARKS") AS tax_id,
    curated_kcw.fn_vat_num(p."BEFORETAX") AS before_vat,
    curated_kcw.fn_vat_num(p."TAX") AS vat,
    curated_kcw.fn_vat_num(p."AFTERTAX") AS after_vat,
    det.detail,
    nullif(btrim(p."PO"), '') AS remark
  FROM purchase_one p
  JOIN purchase_detail det
    ON det.bill_no = upper(btrim(p."BILLNO"))
),$new_purchase$;
  old_books text := $old_books$  FROM purchase_bills p
  WHERE p.bill_date IS NOT NULL
    AND p.bill_no <> ''
    AND p.sheet IS NOT NULL$old_books$;
  new_books text := $new_books$  FROM purchase_bills p
  WHERE p.bill_date IS NOT NULL
    AND p.bill_date >= p_from
    AND p.bill_date <= p_to
    AND p.bill_no <> ''
    AND p.sheet IS NOT NULL$new_books$;
BEGIN
  fn := pg_get_functiondef('public.fn_vat_register(date,date,text)'::regprocedure);

  IF position('purchase_vendor_dates AS' IN fn) = 0 THEN
    IF position(old_purchase IN fn) = 0 THEN
      RAISE EXCEPTION 'purchase CTE block missing from fn_vat_register';
    END IF;
    fn := replace(fn, old_purchase, new_purchase);
  END IF;

  IF position('p.bill_date >= p_from' IN fn) = 0 THEN
    IF position(old_books IN fn) = 0 THEN
      RAISE EXCEPTION 'purchase books filter missing from fn_vat_register';
    END IF;
    fn := replace(fn, old_books, new_books);
  END IF;

  IF left(fn, 15) = 'CREATE FUNCTION' THEN
    fn := 'CREATE OR REPLACE FUNCTION' || substr(fn, length('CREATE FUNCTION') + 1);
  END IF;
  EXECUTE fn;
END
$migrate$;

COMMENT ON FUNCTION public.fn_vat_register(date, date, text) IS
  'VAT book lines for a date window. Purchase bill_date prefers hq_receive.vendor_bill_date over PIMAS.BILLDATE; p_expense=created uses the day-10 filing window.';
