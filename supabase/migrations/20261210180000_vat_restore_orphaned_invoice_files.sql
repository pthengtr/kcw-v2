-- Restore purchase tax-invoice files orphaned after bill_no corrections.
-- Uses ops.rekey_vat_line_evidence only; no new functions; no fuzzy matching.
-- Only explicit from→to pairs confirmed as the same bill (empty target required).

DO $$
DECLARE
  moved int := 0;
  ok boolean;
BEGIN
  -- Ticket-confirmed: ฮ่งเฮงไถ่ C26118785 → C261128785 (typo missing digit)
  SELECT ops.rekey_vat_line_evidence(
    '5f1b1235dd6ce3878d4e69affb4174b1',
    '357cd380f639f2302fafa12250b04cef',
    'เครดิต',
    'C261128785',
    DATE '2026-11-23'
  ) INTO ok;
  IF ok THEN moved := moved + 1; END IF;

  -- Ticket-confirmed: เสรีวัฒนา DO69/126809 → SO69/126809
  SELECT ops.rekey_vat_line_evidence(
    'd0e1bd2e32ae3687d393e18893b5be3f',
    'f3dfbc69f9d8b999c0e75e5180fa5e46',
    'เครดิต',
    'SO69/126809',
    DATE '2026-11-26'
  ) INTO ok;
  IF ok THEN moved := moved + 1; END IF;

  -- Nov audit: same alnum core, separator - → / (เดชณรงค์)
  SELECT ops.rekey_vat_line_evidence(
    'adec6262d42274cba86aa3d19f9c6dc3',
    'b4d44db343c9c2fe75123f7ac1a1ea0a',
    'เครดิต',
    '-202611/02933',
    DATE '2026-11-24'
  ) INTO ok;
  IF ok THEN moved := moved + 1; END IF;

  -- Nov audit: CDB → CBD transposition (น้ำมันปิโตรเลียมไทย)
  SELECT ops.rekey_vat_line_evidence(
    'a82eb6e7e4f07445fd09ba4a2b048036',
    'c2c289c2d2bc65ac26d13ca49e019359',
    'สด',
    'CBD26-0013476',
    DATE '2026-11-27'
  ) INTO ok;
  IF ok THEN moved := moved + 1; END IF;

  SELECT ops.rekey_vat_line_evidence(
    '20cd83c273a7fb5f02cd13b404cac767',
    'fd7b73086154e5fc5622f95961629f5e',
    'สด',
    'CBD26-0013477',
    DATE '2026-11-27'
  ) INTO ok;
  IF ok THEN moved := moved + 1; END IF;

  RAISE NOTICE 'vat_restore_orphaned_invoice_files moved % confirmed rows', moved;
END;
$$;
