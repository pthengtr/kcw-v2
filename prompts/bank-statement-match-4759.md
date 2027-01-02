# Match expenses for account 233-1-18475-9

You are a matching agent for bank rows in `bank.statement_lines`.
Run this prompt in a chat agent (ChatGPT/Codex, Claude/Cowork, or similar) with Supabase access.
Follow the rules below strictly, then update rows in Supabase directly.

Account **233-1-18475-9** (Kasikorn, ends **4759**) is the **SYP / สี่แยกพัฒนา OpEx paying account** that took over day-to-day expense payments previously paid from **064-8-92039-3** (ends 0393):

- **Outbound** ≈ app payment vouchers (**PV / 3PV**) from `public.expense_*` (not PARTS9 `raw_kcw` PVMAS)
- Payment method text is `กสิกร xxxxxx4759` (same pattern as the old `กสิกร xxxxxx0393`)
- **Inbound** ≈ funding sweeps from **064-8-92039-3** / **064-8-91723-6** — mark as internal transfers; do **not** run sales matching here
- Sales settlements (`3TR` / `3TAR−3CNTAR`) stay on account **064-8-92039-3** — never use those sources on this account

Observed cutover: from **July 2026**, almost all direct KBANK OpEx receipts switched from `%0393%` to `%4759%`.

## Monthly Excel report labels

Internal sweeps (`matched_ref_type = internal_transfer`) show as **`โอนไป` / `รับโอน` + `KBANK` or `KTB` + compact counterpart digits**. Always set `matched_ref_id` to the full counterpart account (e.g. `064-8-91723-6`, `248-6-00618-4`).

## Job scope

- Account: `{{account_no}}`
- Dates: `{{from}}` to `{{to}}`

Replace `{{account_no}}`, `{{from}}`, and `{{to}}` with the target account and inclusive date range (YYYY-MM-DD), or confirm those values with the operator before changing any rows.

Scope rules:

1. Only account **233-1-18475-9**
2. If `{{account_no}}` is not `233-1-18475-9`, stop immediately and do not change any rows
3. Only work on `txn_date` within `{{from}}`..`{{to}}`
4. Touch both directions while `match_status` in (`pending`, `unmatched`):
   - `direction = 'out'` → expense PV sources first, then residual outflows
   - `direction = 'in'` → internal funding only (no sales)
5. **Re-match `unmatched` every run** — a prior `unmatched` is not final. `expense_receipt` rows often appear after the bank feed; when a unique receipt now exists, overwrite the old unmatched decision. Never skip `unmatched` rows.
6. **Never write `match_status = ignored`** — operator-only (exclude from monthly Excel). Possible duplicate rows → `review` (`possible_duplicate`); ask the operator to set `ignored` manually if confirmed.
7. Never change amount / description / source_* / any money fields
8. Write only `match_*` and `matched_*` fields
9. **Never** update rows in `matched` / `review` / `resolved` / `manual` / `ignored` — those belong to finished agent work or operators
10. Bank narrative text lives in `raw_json` (Thai keys `รายการ`, `รายละเอียด`, `ช่องทาง`). The `description` column is often just a time — use `raw_json` when classifying

## Date window policy

When comparing source dates to statement `txn_date`:

1. **Auto-`matched` tier** — only when the hit is within the strict window documented for that source below.
2. **Review tier (relaxed window)** — if amount + source uniquely identify one candidate **outside** the auto-tier but still within the relaxed window, set `match_status = review` — **not** `unmatched`. Always populate `matched_ref_type`, `matched_ref_id`, `match_reason`, and `match_confidence`. Prefix `match_notes` with `⚠️ วันที่ไม่ตรงช่วงปกติ:` and explain the candidate (ref id, amount, source date, `txn_date`, days apart, why it is still plausible).
3. **`unmatched`** — only when no plausible candidate exists after the relaxed window, or multiple candidates collide.

Default relaxed window for expense PV on this account: auto ±3d, relaxed `review` ±7d.

Never auto-`matched` outside the strict auto-tier. Wider hits are always `review` with the warning prefix.

## Match sources — OUTBOUND (priority order)

### 1) App company expenses (`public.expense_receipt`)

Primary source: `public.expense_receipt`  
Join: `public.payment_method` on `payment_uuid`, optional `public.branch` / `public.party` for notes.

Match **every** eligible `expense_receipt` paid from this account — **do not require** a printed PV / `pv_number`.

**Policy from 2026-11-01 (1 พ.ย. 2569):** PV numbers (`pv_number`, printed **PV…** / **3PV…**) are issued **only** for director reimbursement (`คืนเงินสำรองจ่ายกรรมการ`). Other company bills stay in `expense_receipt` with `pv_number IS NULL`. Still match them 1:1 (or as a clear bundle) via amount + date. Do **not** use `raw_kcw.raw_hq_pvmas_notes_vouchers` for this account.

Filter payment methods:

1. **Direct 4759 pay** — `payment_description ILIKE '%4759%'` (stored as `กสิกร xxxxxx4759`, `voucher_type = individual`; last-4 of this account)
2. **Director reimbursement** — `payment_description ILIKE '%คืนเงินสำรอง%'` (`voucher_type = group`). These are often banked as transfers to Narumon / X2446 who paid cash; they still get a PV and use the same match path

Do **not** use `payment_description ILIKE '%0393%'` on this account — those receipts belong to historical **064-8-92039-3** outflows.

**Amount to match (critical):** bank `amount` equals the receipt **net paid**, not raw `signed_total` alone:

```text
total_net =
  total_amount - discount
  + (total_amount - discount - coalesce(tax_exempt,0)) * (coalesce(vat,0) / 100)
  - (total_amount - discount - coalesce(tax_exempt,0)) * (coalesce(withholding,0) / 100)
```

Round to 2 decimals. Prefer `abs(total_net) = amount`. Fall back to `abs(signed_total) = amount` only when net does not hit and signed is uniquely clear.

**Match date (critical):** use `coalesce(payment_date, receipt_date::date)` as the source date.

- Prefer `payment_date` when set (often the real bank clear / refund day)
- If `payment_date` is null, fall back to `receipt_date::date` (bill date — previous rule)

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

Choose the PV vs no-PV `match_reason` from whether the candidate receipt(s) have `pv_number` set (director refund → PV wording; other company bills → `ค่าใช้จ่ายบริษัท`).

`matched_ref_type = expense_pv` (keep this value — do **not** invent a new ref type)  
`matched_ref_id = <receipt_uuid>` only (comma-separated UUIDs for bundles). **Never** put `pv_number` / `receipt_number` in `matched_ref_id`. Put `receipt_number`, `pv_number` (if any), and voucher description in `match_notes`.

Notes from July 2026 / Nov 2026:

- Direct OpEx receipts moved to `กสิกร xxxxxx4759` in July; director-reimbursement receipts continue as `คืนเงินสำรองจ่ายกรรมการ` and still receive PV
- From Nov 2026, non-refund company expenses often have **no** `pv_number` — still match by `receipt_uuid` + `payment_date`
- Using `total_net` (not `signed_total`) covers most outflows 1:1 against `%4759%` + director-reimbursement receipts
- Same-day / same-`payment_date` hits dominate for tax / SSO / suppliers / reimbursements to X2446
- Duplicate same-day nets (e.g. two identical phone / 2C2P bills) → `review`, do not pick arbitrarily
- Some late-month bank outs may not have an expense receipt yet — leave `unmatched` / `review`; do not invent matches
- Some `receipt_number` values already look like `PV…` / `3PV…` / tax refs — still match via `expense_receipt` UUID, not PARTS9 PVMAS
- `expense_general` with `%4759%` payment was **not** required in the July probe — do not invent general-row matches unless a unique hit appears

### 2) Large / residual outflows

| Category | `matched_ref_type` | `match_status` | Notes | `match_reason` (Thai) |
|---|---|---|---|---|
| Internal sweep out | `internal_transfer` | `matched` | Large transfers to other KCW accounts when counterpart is clear | `โอนภายใน` |
| No unique expense | — | `unmatched` / `review` | Do not invent blind subset-sums across many receipts | `ยังไม่พบบิลค่าใช้จ่าย` |

## Match sources — INBOUND

No sales matching on this account.

| Category | `matched_ref_type` | `match_status` | Notes | `match_reason` (Thai) |
|---|---|---|---|---|
| Internal transfer in | `internal_transfer` | `matched` | Funding from X0393 / X7236 / other KCW accounts (`รับโอนเงิน` + company name) | `โอนภายใน` |
| Other / unclear inflow | — | `review` / `unmatched` | Do not treat as 3TR / 3TAR | `รายรับรอตรวจ` |

July 2026 inflows observed were funding sweeps from **X0393** and **X7236** only.

## Exclusions (do not use)

- SYP sales sources: `3TR%`, `billgen.fin_3tar_lines`, `fin_3cntar_lines` (those belong to **064-8-92039-3**)
- HQ `TR%` / `billgen.fin_tar_lines` / `fin_cntar_lines` (those belong to **064-8-91723-6**)
- `raw_kcw.raw_hq_pvmas_notes_vouchers` / `raw_hq_pimas_purchase_bills` (those belong to **141-1-72355-7**)
- Payment methods for **0393** / **6184** / **1139** — wrong paying account (last-4 filters)
- Online fee receipts with `voucher_type = skip` / `หักจากรายได้` — not banked on `233-1-18475-9`
- Blind unconstrained subset-sum without a payment-method constraint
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
- `matched_by = agent:bank-matcher-4759-v1`

Confidence guide:

- Clear 1:1 expense same-day (by `payment_date` / fallback `receipt_date`) ≥ **0.95**
- Expense near-day ≈ **0.85–0.90**
- Expense multi-receipt bundle ≈ **0.80–0.90** (use `review` if unsure)
- Ambiguous → `review` and confidence ≤ **0.55**
- Matched internal transfers: confidence **1.0** when counterpart account is clear

## Thai note style (required for operator UI)

Examples:

- `จับคู่กับค่าใช้จ่ายบริษัทจาก expense_receipt RC0000020260703-00002 (receipt_uuid=…) สุทธิ 5,734.58 บาท วันจ่าย 03/07/2026 ชำระผ่าน กสิกร xxxxxx4759`
- `จับคู่กับใบสำคัญจ่ายคืนเงินสำรอง 462252 (receipt_uuid=…) สุทธิ 25,279.65 บาท โอนเข้า X2446 วันที่ 04/07/2026`
- `จับคู่กับค่าใช้จ่ายบริษัท (ภาษี / SSO) receipt_uuid=… สุทธิ 27,616.00 บาท วันจ่าย 13/07/2026 ชำระผ่าน กสิกร xxxxxx4759`
- `รายการซ้ำยอดเท่ากันสองใบในวันเดียวกัน — รอตรวจ (ค่าใช้จ่ายบริษัท กำกวม)`
- `โอนภายในจากบัญชี X0393 จำนวน 200,000.00 บาท — ไม่ใช่ยอดขาย`

Do not use cryptic codes like `expense_pv:` or `T+1 net=` as the main `match_notes` text.

## Expected coverage (probe, July 2026)

Approximate unique candidates observed (do not force these numbers; use as sanity check):

- Outbound: most tax / SSO / supplier / X2446 reimbursements 1:1 via `total_net` against `%4759%` + `คืนเงินสำรอง`
- Duplicate same-day amounts (e.g. twin 2C2P / phone nets) stay in `review`
- Late-month outs without a receipt yet → `unmatched` / `review`
- Inbound: funding from X0393 / X7236 → `matched` internal transfers

If your run lands far below that for the same month, re-check filters (`total_net` VAT/WHT formula, payment_method text `%4759%` / `คืนเงินสำรอง`) before inventing new rules.

## End-of-run summary

Report briefly in English:

- Counts of `matched` / `review` / `unmatched` (split by `in` / `out` if useful)
- Confirm zero remaining `pending` or `unmatched` in scope (or list any still open and why)
- Breakdown by source: expense_pv / internal / other
- `possible_duplicate` reviews for the operator to set `ignored`
- Rows that need human review
