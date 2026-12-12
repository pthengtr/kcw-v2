# Product image operator KPI (kcw-v2)

LINE chatbot uploads/replaces/deletes write `ops.product_image_event` (kcw-api). kcw-v2 reads those rows via a service_role RPC for a dashboard, plus a Storage/inventory overview of image coverage.

## Source

| Object | Notes |
|--------|-------|
| `ops.product_image_event` | `image_upload` · `image_replace` · `image_delete` |
| `ops.product_image_kpi_daily` | Per operator × Bangkok day rollup |
| `storage.objects` (`pictures` / `product/<bcode>/…`) | Real accumulated image files |
| `raw_kcw.raw_hq_icmas_products` · `raw_syp_icmas_products` + `curated_kcw.inventory_qty_latest` | Stocked SKUs (HQ ∪ SYP, distinct bcode) |
| `public.fn_product_image_kpi(p_from, p_to)` | JSON for UI (service_role) |

SQL: `docs/bi/sql/fn_product_image_kpi.sql`  
Migrations: `supabase/migrations/20260813041000_product_image_kpi.sql`, `supabase/migrations/20261212080000_product_image_kpi_overview.sql`  
(Table/view from kcw-api `20260813030000_product_image_event.sql`.)

## API / UI

- `GET /api/product-images/kpi?from=YYYY-MM-DD&to=YYYY-MM-DD` (auth required; no dedicated RBAC page key)
- Page: `/product-images/kpi` — Storage overview + progress, weekly coverage chart, staff KPI with date filters / sortable table, recent activity
- Admin slots: `/product-images` — linked via tabs
- Home menu group **KPI งาน**: “KPI รูปสินค้า” → KPI page
- Home menu group **ข้อมูลและสินค้า**: “จัดการรูปสินค้า” → admin

## Overview rules

- Count total images and distinct product codes from Storage (not from the event log alone).
- Progress % = stocked products that already have ≥1 image ÷ stocked products (HQ or SYP on-hand, distinct bcode — no per-branch KPI split).
- Weekly chart: cumulative stocked products that first gained an image by week (12 weeks).

## Notes

- Historical Storage uploads before the event table have no actor and are not backfilled into operator KPIs.
- Empty operator/activity state is expected until LINE writes events; overview still reflects Storage.
