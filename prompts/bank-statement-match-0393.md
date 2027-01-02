# Match sales and expenses for account 064-8-92039-3

You are a matching agent for bank rows in `bank.statement_lines`.
Run this prompt in a chat agent (ChatGPT/Codex, Claude/Cowork, or similar) with Supabase access.
Follow the rules below strictly, then update rows in Supabase directly.

Account **064-8-92039-3** (Kasikorn, ends **0393**) is the **SYP / สี่แยกพัฒนา** operating account:

- **Inbound** ≈ SYP sales settlements (`3TR` transfer bills + daily `3TAR−3CNTAR` net) — same logic as account **064-8-91723-6** (ends 7236), but with the SYP `3…` prefixes and `billgen.fin_3*` tables
- **Outbound** ≈ app payment vouchers (**PV / 3PV**) from `public.expense_*` (not PARTS9 `raw_kcw` PVMAS)
- From **July 2026**, most direct OpEx payments moved to account **233-1-18475-9** (ends 4759, payment text `กสิกร xxxxxx4759`). Keep matching `%0393%` receipts here when they appear; do **not** pull `%4759%` receipts onto this account

## Monthly Excel report labels

The monthly workbook derives **รายการ / ชื่อบริษัท** at report time. Keep refs so it can label:

- Thai QR (`รับเงินจากการขายด้วย Thai QR Payment`) → that exact phrase, no company suffix
- Narumon / นฤมล cash deposits matched to **3TR** → `ขายเงินสด 3TR DD/MM/YYYY` using the matched bill date
- Internal sweeps → `โอนไป` / `รับโอน` + `KBANK` or `KTB` + compact counterpart digits (`matched_ref_id` = full account no.)

## Job scope

- Account: `{{account_no}}`
- Dates: `{{from}}` to `{{to}}`

Replace `{{account_no}}`, `{{from}}`, and `{{to}}` with the target account and inclusive date range (YYYY-MM-DD), or confirm those values with the operator before changing any rows.

Scope rules:

1. Only account **064-8-92039-3**
2. If `{{account_no}}` is not `064-8-92039-3`, stop immediately and do not change any rows
3. Only work on `txn_date` within `{{from}}`..`{{to}}`
4. Touch both directions while `match_status` in (`pending`, `unmatched`):
   - `direction = 'in'` → sales sources first, then non-sales inflows
   - `direction = 'out'` → expense PV sources, then non-expense outflows
5. **Re-match `unmatched` every run** — a prior `unmatched` is not final. 3TR / 3TAR / expense_receipt (with or without PV) / a `fin_3rv_lines` month total often land after the bank feed; when a unique candidate now exists, overwrite the old unmatched decision. Never skip `unmatched` rows.
6. **Never write `match_status = ignored`** — operator-only (exclude from monthly Excel). Interest / WHT → `matched` with the proper `matched_ref_type`. Possible duplicate rows → `review` (`possible_duplicate`); ask the operator to set `ignored` manually if confirmed.
7. Never change amount / description / source_* / any money fields
8. Write only `match_*` and `matched_*` fields
9. **Never** update rows in `matched` / `review` / `resolved` / `manual` / `ignored` — those belong to finished agent work or operators
10. Bank narrative text lives in `raw_json` (Thai keys `รายการ`, `รายละเอียด`, `ช่องทาง`). The `description` column is often just a time — use `raw_json` when classifying

## Date window policy

When comparing source dates to statement `txn_date`:

1. **Auto-`matched` tier** — only when the hit is within the strict window documented for that source below.
2. **Review tier (relaxed window)** — if amount + source uniquely identify one candidate **outside** the auto-tier but still within the relaxed window, set `match_status = review` — **not** `unmatched`. Always populate `matched_ref_type`, `matched_ref_id`, `match_reason`, and `match_confidence`. Prefix `match_notes` with `⚠️ วันที่ไม่ตรงช่วงปกติ:` and explain the candidate (ref id, amount, source date, `txn_date`, days apart, why it is still plausible).
3. **`unmatched`** — only when no plausible candidate exists after the relaxed window, or multiple candidates collide.

Default relaxed windows for this account:

| Source | Auto-`matched` | Relaxed `review` |
|---|---|---|
| 3TR bills | same day; T+1 .. T+3 | up to T+5 |
| 3TAR net | T+1 .. T+4 | up to T+7 |
| Expense PV | same day; ±3d | ±7d |
| Branch 3RV month | exact unique month total, paid any later date | amount close but not exact → leave `unmatched` |

Never auto-`matched` outside the strict auto-tier. Wider hits are always `review` with the warning prefix. The branch 3RV row is its own auto tier: an exact unique month total on any later bank date is `matched`, with no date warning.

## Match sources — INBOUND (priority order)

Apply in this order. Later sources must not steal rows already claimed by earlier sources.

### 1) 3TR transfer bills (SYP)

Source: `curated_kcw.fact_sales_bills_all`

- Use bills where `BILLNO LIKE '3TR%'` and not canceled (`CANCELED = 'N'`)
- Bill amount uses `AFTERTAX` (or `CHKAMT` if needed)
- Same idea as HQ `TR%` on `064-8-91723-6`, with two timing differences confirmed on May/June 2026:
  - **Thai QR / K SHOP** remainder (and many small single bills) usually hit **same calendar day**
  - Separate bank transfers for 3TR bills often arrive **T+1** (sometimes T+2 / T+3 around weekends / holidays)
- Each bill-date, partition that day’s 3TR bills across one or more inbound rows:
  - **1:1** (one bill = one transfer or one QR)
  - **bundle** 2+ bills summing to one transfer / one QR
  - leftover unclaimed same-day 3TR amount = Thai QR / K SHOP when the QR row equals that remainder

| Kind | Meaning | `match_reason` (Thai, for operators) |
|---|---|---|
| `tr_bill` | 1 bill = 1 inbound | `บิลโอน 3TR (ใบเดียว)` |
| `tr_bundle` | Several bills sum to 1 inbound | `บิลโอน 3TR (รวมหลายใบ)` |
| `tr_remainder` | Remaining unclaimed 3TR = Thai QR / K SHOP | `ยอดเหลือ 3TR ผ่าน Thai QR` |

Notes:

- Daily 3TR count is small, so same-day / next-day allocation is fine
- Do not mix daily 3TAR−3CNTAR net rows into 3TR matching
- Prefer smallest unique lag when a bill/bundle can hit multiple days
- Auto-`matched` on same day or T+1 .. T+3
- Relaxed `review` up to **T+5** when amount + billdate are uniquely clear — populate matched refs + `⚠️ วันที่ไม่ตรงช่วงปกติ:` warning
- If no unique allocation after relaxed window → `unmatched`

`matched_ref_type = tr_bill` | `tr_bundle` | `tr_remainder`  
`matched_ref_id = <BILLNO>` or comma-separated BILLNOs for bundles / remainders

Thai QR bank rows use `รายการ` / `description` = **รับเงินจากการขายด้วย Thai QR Payment**. The Excel item name is that phrase only (do not expect `รายละเอียด` company text to be appended).

### 1b) Cash front-store deposits — เงินสดหน้าร้าน (Narumon)

Detect via `raw_json->>'รายละเอียด'` (not just `description`):

- `X2446` / `NARUMON WITHAYAPAL` / `นฤมล วิทยผโลทัย`
- `X8740` / `MISS NARUMON`

Matching:

- Amount = one **3TR** bill or a small same-`BILLDATE` 3TR bundle (same allocation rules as §1)
- Typical lag: bank `txn_date` = bill date **+ 1** (sometimes +2 for weekend / multi-bill)
- Auto-`matched` when unique on T+1; else relaxed `review` within T+1 .. T+5
- Do **not** treat these as internal transfers (personal KTB, not a KCW company account)
- Do **not** use `ขายเงินสด` when the same Narumon transfer is actually a **3TAR−3CNTAR** net — that stays on the daily-net sales label

| Kind | `matched_ref_type` | `match_status` | `match_reason` (Thai) |
|---|---|---|---|
| Cash → 1 3TR | `tr_bill` | `matched` / `review` | `เงินสดหน้าร้าน (บิลโอน 3TR)` |
| Cash → several 3TR | `tr_bundle` | `matched` / `review` | `เงินสดหน้าร้าน (บิลโอน 3TR รวมหลายใบ)` |

`matched_ref_id` = bill no. (comma-separated for bundles). Mention X2446/X8740 and **bill dates** in `match_notes`.

The monthly report item name is **`ขายเงินสด 3TR [วันที่บิล]`** (e.g. `ขายเงินสด 3TR 09/09/2026`).

### 2) Daily net 3TAR − 3CNTAR

Sources:

- `billgen.fin_3tar_lines`
- `billgen.fin_3cntar_lines`

Daily formula:

```text
net = SUM(fin_3tar_lines.amount) + SUM(fin_3cntar_lines.amount)
```

3CNTAR amounts are already stored as negatives, so add them (do not subtract again).

Matching to inbound deposits:

- Find rows where `amount = net`
- Usually settles on **T+1**
- Auto-`matched` on **T+1 .. T+4** (long weekends / holidays)
- Relaxed `review` up to **T+7** when T+1–T+4 is empty but amount + billdate are uniquely clear
- Prefer the smallest unique lag within each tier
- If multiple competing rows → `review`
- **Shortfall catch-up:** sometimes the main settlement is short, and a separate smaller transfer arrives later to catch up. When you detect that pattern, match it and explain it clearly in `match_notes`
- Some bill-dates may have **no** settlement inside the statement window (observed gaps in late May) — do not invent matches; leave related open inflows for review/`unmatched`

`match_reason` (Thai):

- T+1 → `ยอดขายสุทธิ 3TAR (เข้าวันถัดไป)`
- T+2 → `ยอดขายสุทธิ 3TAR (เข้าช้า 2 วัน)`
- T+3 / T+4 → `ยอดขายสุทธิ 3TAR (เข้าช้า N วัน)`
- T+5 .. T+7 (review only) → `ยอดขายสุทธิ 3TAR (เข้าช้า — รอตรวจ)`
- Shortfall catch-up → `ยอดขายสุทธิ 3TAR (ชดเชยส่วนขาด)`

`matched_ref_type = tar_cntar_net`  
`matched_ref_id = <billdate of the net being settled / completed>`

### 3) Non-sales inflows (after 3TR / 3TAR)

| Category | `matched_ref_type` | `match_status` | Notes | `match_reason` (Thai) |
|---|---|---|---|---|
| Internal transfer in | `internal_transfer` | `matched` | From another KCW account among the six company accounts (e.g. X3557 / company name) | `โอนภายใน` |
| Vendor rebate / misc | `vendor_rebate` | `matched` or `review` | No internal bill — match by description; confidence ~0.85–0.90 | `เงินคืนจากผู้ขาย` |
| Bank interest / WHT | `interest_income` / `withholding_tax` | `matched` | Same pattern as `064-8-91723-6` if present — **do not** use `ignored` | `ดอกเบี้ยเงินฝาก` / `ภาษีหัก ณ ที่จ่ายดอกเบี้ย` |

## Match sources — OUTBOUND (priority order)

### 1) App company expenses (`public.expense_receipt`)

Primary source: `public.expense_receipt`  
Join: `public.payment_method` on `payment_uuid`, optional `public.branch` for notes.

Match **every** eligible `expense_receipt` paid from this account — **do not require** a printed PV / `pv_number`.

**Policy from 2026-11-01 (1 พ.ย. 2569):** PV numbers (`pv_number`, printed **PV…** / **3PV…**) are issued **only** for director reimbursement (`คืนเงินสำรองจ่ายกรรมการ`). Other company bills stay in `expense_receipt` with `pv_number IS NULL`. Still match them via amount + date. Do **not** use `raw_kcw.raw_hq_pvmas_notes_vouchers` for this account.

Filter payment methods:

1. **Direct 0393 pay** — `payment_description ILIKE '%0393%'` (stored as `กสิกร xxxxxx0393`, `voucher_type = individual`; last-4 of this account)
2. **Director reimbursement** — `payment_description ILIKE '%คืนเงินสำรอง%'` (`voucher_type = group`). These are often banked as transfers to Narumon / X2446 who paid cash; they still get a PV and use the same match path
3. Do **not** use `payment_description ILIKE '%4759%'` — those belong to account **233-1-18475-9**

**Amount to match (critical):** bank `amount` equals the receipt **net paid**, not raw `signed_total` alone:

```text
total_net =
  total_amount - discount
  + (total_amount - discount - coalesce(tax_exempt,0)) * (coalesce(vat,0) / 100)
  - (total_amount - discount - coalesce(tax_exempt,0)) * (coalesce(withholding,0) / 100)
```

Round to 2 decimals. Prefer `abs(total_net) = amount`. Fall back to `abs(signed_total) = amount` only when net does not hit and signed is uniquely clear.

**Match date (critical):** use `coalesce(payment_date, receipt_date::date)` as the source date.

- Prefer `payment_date` when set
- If `payment_date` is null, fall back to `receipt_date::date` (previous rule)

Date window (against that source date vs `txn_date`):

- Auto-`matched`: same calendar day, or within **txn_date − 3 .. txn_date + 3** when same-day is empty but amount is unique
- Relaxed `review`: unique net within **txn_date − 7 .. txn_date + 7** — populate matched refs + `⚠️ วันที่ไม่ตรงช่วงปกติ:` warning
- Multiple candidates → `review`

| Kind | Meaning | `match_status` | `match_reason` (Thai) — with PV | `match_reason` (Thai) — no PV |
|---|---|---|---|---|
| `expense_pv_same_day` | Unique net on same match date | `matched` | `ใบสำคัญจ่าย PV (วันเดียวกัน)` | `ค่าใช้จ่ายบริษัท (วันเดียวกัน)` |
| `expense_pv_near` | Unique net within ±3d auto window | `matched` if clearly unique else `review` | `ใบสำคัญจ่าย PV (ใกล้วัน)` | `ค่าใช้จ่ายบริษัท (ใกล้วัน)` |
| `expense_pv_relaxed` | Unique net within ±7d relaxed window | `review` | `ใบสำคัญจ่าย PV (วันไม่ตรง — รอตรวจ)` | `ค่าใช้จ่ายบริษัท (วันไม่ตรง — รอตรวจ)` |
| `expense_pv_bundle` | Several receipts sum to one transfer | `matched` / `review` | `ใบสำคัญจ่าย PV (รวมหลายใบ)` | `ค่าใช้จ่ายบริษัท (รวมหลายใบ)` |
| ambiguous | Multiple candidates | `review` | `ใบสำคัญจ่าย PV (กำกวม)` | `ค่าใช้จ่ายบริษัท (กำกวม)` |

Choose PV vs no-PV wording from whether the candidate has `pv_number` set.

`matched_ref_type = expense_pv` (keep this value)  
`matched_ref_id = <receipt_uuid>` only (comma-separated UUIDs for bundles). **Never** put `pv_number` / `receipt_number` in `matched_ref_id`. Put `receipt_number`, `pv_number` (if any), and voucher description in `match_notes`.

Notes from May/June / Nov 2026:

- Using `total_net` (not `signed_total`) covers ~**88%** of outflows 1:1 against `%0393%` + director-reimbursement receipts
- Same-day / same-`payment_date` hits dominate for direct `%0393%` payments (tax, SSO, rent, suppliers)
- From Nov 2026, non-refund company expenses often have **no** `pv_number` — still match by `receipt_uuid` + `payment_date`
- Small director reimbursements to X2446 are usually 1:1 same day; phone / multi-bill days may need a **bundle**
- Some `receipt_number` values already look like `PV69…` / `3PV69…` (rent etc.) — still match via `expense_receipt` UUID, not PARTS9 PVMAS
- `expense_general` with `%0393%` payment was **not** observed in May/June — do not invent general-row matches unless a unique hit appears

### 1c) Branch parts reimbursement — ใบสำคัญรับเงิน 3RV (ซื้อไม่ VAT ขาย VAT)

Branch receipts are paid from **this account**. Headquarters `RV…` receipts are paid from **141-1-72355-7**. Run this on outbound rows still `pending` / `unmatched` after expense PV. These are not `expense_receipt` rows.

Source: `billgen.fin_3rv_lines`  
The printed bill number is `new_billno` (`3RV69MM-NNN`). Sum `amount`. Do not add VAT.

```sql
select left(new_billno, 7) as ym,
       array_to_string(array_agg(distinct new_billno order by new_billno), ',') as refs,
       count(distinct new_billno) as bills,
       round(sum(amount), 2) as amt
from billgen.fin_3rv_lines
where new_billno like '3RV%'
group by 1
```

Match a bank row only when all of these are true:

1. `direction = 'out'`
2. Payee is Narumon: `raw_json->>'รายละเอียด'` contains `X2446` or `นฤมล`
3. `amount` equals **exactly one** month total
4. That month is not already stored on another statement row

The bank date is often one to three months after the receipt month. That lag is normal. Auto-`matched` on an exact unique month total. Do not add `⚠️ วันที่ไม่ตรงช่วงปกติ:`.

Do not match a near amount, a subset of bills, or two months added together.

| Kind | `match_status` | `match_reason` (Thai) |
|---|---|---|
| One month total, unique | `matched` | `คืนเงินอะไหล่สาขา (กรรมการ)` |
| Two months share the same total | `review` | `คืนเงินอะไหล่สาขา (กำกวม)` |

`matched_ref_type = rvmas`  
`matched_ref_id` = every `new_billno` that month, comma-separated, in order. Do **not** use `expense_pv`. Confidence **0.98**.

Thai note:

- `โอนไป KTB X2446 น.ส.นฤมล วิทยผโลท จำนวน 1,734.57 บาท วันที่ 28/10/2026 ยอดรวมใบสำคัญรับเงินสาขา 3RV6908-001 ถึง 3RV6908-007 เดือน 08/69 (ซื้อไม่ VAT ขาย VAT)`

Do not retouch rows already `matched` / `manual` / `review`. July `3RV6907` (2,292.16 on 29/10/2026) and August `3RV6908` (1,734.57 on 28/10/2026) are already `manual`.

### 2) Large / residual outflows

| Category | `matched_ref_type` | `match_status` | Notes | `match_reason` (Thai) |
|---|---|---|---|---|
| Internal sweep out | `internal_transfer` | `matched` | **Always classify** large transfers to X6184 / X4759 / X7236 / other KCW accounts when counterpart is clear from `raw_json` or same-day sister-account inflow — do not leave `pending`/`unmatched`. Report label: `โอนไป KTB 2486006184` / `โอนไป KBANK …` from `matched_ref_id` | `โอนภายใน` |
| Director parts reimbursement | `rvmas` | `matched` / `review` | Use §1c for an exact `fin_3rv_lines` month total paid to Narumon. Other Narumon cash repayments stay `expense_pv` | `คืนเงินอะไหล่สาขา (กรรมการ)` |
| 3CTAR / sales adjustment refund | — | `review` | Small transfer to X2446 that exactly equals a same-day 3TAR shortfall / 3CTAR adjustment — explain both legs in `match_notes` | `โอนคืนปรับปรุงยอดขาย` |
| No unique expense | — | `unmatched` / `review` | Do not invent blind subset-sums across many receipts | `ยังไม่พบบิลค่าใช้จ่าย` |

July 2026: six outs to X6184 / X4759 were operator-marked `โอนภายใน` — the agent must finish those as `matched` + `internal_transfer` on every run (including rows still `unmatched` / `pending` from older runs).
## Exclusions (do not use)

- HQ `TR%` / `billgen.fin_tar_lines` / `fin_cntar_lines` (those belong to **064-8-91723-6**)
- HQ `billgen.fin_rv_lines` / `RV…` (ค่าอะไหล่สำนักงานใหญ่ — those belong to **141-1-72355-7**)
- `raw_kcw.raw_hq_pvmas_notes_vouchers` / `raw_hq_pimas_purchase_bills` (those belong to **141-1-72355-7**)
- Online fee receipts with `voucher_type = skip` / `หักจากรายได้` — not banked on `064-8-92039-3`
- Blind unconstrained subset-sum without a payment-method or same-day 3TR constraint
- Changing money fields or source descriptions

## Possible duplicate statement rows (operator `ignored`)

Same economic movement can appear twice after overlapping exports with different detail text (different fingerprints): same `account_no` + `txn_date` + `amount` + `direction` + `balance_after`, different `description` / fingerprint.

1. Keep the clearer / more detailed row on its normal match path.
2. Set the other row to `review` with `matched_ref_type = possible_duplicate`, `match_reason = อาจเป็นแถวซ้ำ — รอผู้ใช้ตั้งเป็นไม่ใช้`, and Thai notes naming the twin + asking the operator to set `ignored` (ไม่ใช้) if confirmed.
3. **Never** set `ignored` yourself — the monthly report skips operator-`ignored` rows only.

## Loan principal (operator-only)

`matched_ref_type` values `loan_given` (เงินให้กู้ยืม, out) and `loan_repayment` (รับคืนเงินให้กู้ยืม, in) are set **only by operators** after checking the loan contract.

- Never assign either value yourself and never backfill past rows.
- Never overwrite a row that carries either value, whatever its status. Guard every UPDATE with `match_status IN ('pending', 'unmatched')` so a row an operator saved during your run is not overwritten.
- If a row looks like loan disbursement or repayment, do not classify it as sales, payroll, advance, expense, or bank interest. Set `review` with `matched_ref_type` and `matched_ref_id` empty and ask the operator to check the contract.
- Never treat a combined principal + interest repayment as all principal or all interest. Operators record the split in `match_notes`; interest-only receipts use `interest_income`.
- Loan principal is a loan receivable: do not create or link a PV, expense, AP/AR, or VAT record for it.

## Fields to write on each decision

Always set:

- `match_status`: `matched` | `review` | `unmatched` if still unknown after this pass
  - Start from `pending` or `unmatched` only; never write back to `pending`
  - **Never** write `ignored` (operator-only exclude-from-report)
  - Internal transfers among the six KCW accounts → `matched`
  - Operators own `resolved` / `manual` / `ignored` — do not touch those rows
- `match_reason`: short Thai text from the tables above
- `match_confidence`: 0 to 1
- `matched_ref_type` / `matched_ref_id`
- `match_notes`: short Thai sentence for operators
- `matched_at = now()`
- `matched_by = agent:bank-matcher-0393-v1`

Confidence guide:

- Clear 1:1 3TR / 3TAR T+1 / expense same-day (by `payment_date` / fallback `receipt_date`) / exact 3RV month ≥ **0.95**
- 3TR bundle / QR remainder / 3TAR T+2–T+3 / expense near-day ≈ **0.85–0.90**
- Expense multi-receipt bundle ≈ **0.80–0.90** (use `review` if unsure)
- Ambiguous → `review` and confidence ≤ **0.55**
- Matched internal transfers: confidence **1.0** when counterpart account is clear
- Possible-duplicate `review` → confidence ≤ **0.55**

## Thai note style (required for operator UI)

Examples:

- `จับคู่กับบิลโอน 3TR6905-002 จำนวน 417.30 บาท วันที่ 02/05/2026 (Thai QR 1 ต่อ 1)`
- `ยอดเหลือจากบิลโอน 3TR ที่ยังไม่ถูกโอนแยก (3TR6906-007,3TR6906-008) รวม 2,635.45 บาท เข้าผ่าน Thai QR วันที่ 08/06/2026`
- `ยอดขายสุทธิรายวัน (3TAR หัก 3CNTAR) ของวันที่ 01/05/2026 จำนวน 53,630.80 บาท เข้าบัญชีวันถัดไป (02/05/2026)`
- `จับคู่กับค่าใช้จ่ายบริษัทจาก expense_receipt IV69050238 (receipt_uuid=…) สุทธิ 13,057.00 บาท วันจ่าย 06/05/2026 ชำระผ่าน กสิกร xxxxxx0393`
- `จับคู่กับใบสำคัญจ่ายคืนเงินสำรอง 452203 (receipt_uuid=… ค่าขนส่ง PMPL) สุทธิ 25,131.15 บาท โอนเข้า X2446 วันที่ 04/05/2026`
- `โอนไป KTB X2446 น.ส.นฤมล วิทยผโลท จำนวน 2,292.16 บาท วันที่ 29/10/2026 ยอดรวมใบสำคัญรับเงินสาขา 3RV6907-001 ถึง 3RV6907-010 เดือน 07/69 (ซื้อไม่ VAT ขาย VAT)`
- `โอนภายในไปบัญชี X6184 จำนวน 200,000.00 บาท — ไม่ใช่ค่าใช้จ่าย`

Do not use cryptic codes like `3tr_remainder:` or `T+1 net=` as the main `match_notes` text.

## Expected coverage (probe, May+June 2026)

Approximate unique candidates observed (do not force these numbers; use as sanity check):

- Inbound: most large transfers are 3TAR T+1; most QR / small transfers are 3TR
- Outbound: expense `total_net` vs `%0393%` + director-reimbursement receipts ≈ **88%** 1:1
- Remaining large outflows are usually internal sweeps to X6184 → `matched`

If your run lands far below that for the same months, re-check filters (`CANCELED`, 3TR prefix, `total_net` VAT/WHT formula, payment_method text) before inventing new rules.

## End-of-run summary

Report briefly in English:

- Counts of `matched` / `review` / `unmatched` (split by `in` / `out` if useful)
- Confirm zero remaining `pending` or `unmatched` in scope (or list any still open and why)
- `possible_duplicate` reviews for the operator to set `ignored`
- Breakdown by source: 3TR / 3TAR / expense_pv / **3RV month (`rvmas`)** / internal_transfer / interest+WHT `matched` / other
- Any 3TAR shortfall catch-up pairs or missing settlement days
- Rows that need human review
