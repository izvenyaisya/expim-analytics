# EXPIM Management Analytics — Implementation Plan & Contracts

> **Goal:** Build a senior-grade fullstack management analytics prototype for EXPIM (Ozon + Wildberries) with deterministic PostgreSQL FIFO COGS accounting, retroactive recalculation, executive dashboard, SQL reporting query, automated tests, full architecture & operations docs, and Docker Compose deployment.

**Architecture:** FastAPI + SQLAlchemy 2 + Alembic + PostgreSQL 16 backend with an immutable operational ledger (`purchase_receipts`, `sales`, `expenses`) and a deterministically rebuilt `fifo_allocations` projection locked per product (`pg_advisory_xact_lock`). React 19 + TypeScript + Tailwind + Recharts SPA served via Nginx reverse-proxying `/api` to FastAPI.

**Spec & Decisions:** [hypotheses-and-decisions.md](../hypotheses-and-decisions.md)

---

## Global Constraints & Verified Reference Math

Seed dataset (dates in December 2026: `2026-12-01` .. `2026-12-07`):
- Products: `Товар А` (SKU `SKU-A`), `Товар Б` (SKU `SKU-B`)
- Marketplaces: `Ozon` (code `ozon`), `Wildberries` (code `wb`, display `WB`)
- Marketplace external listings (demonstrating multi-marketplace ID mapping):
  - `Товар А` -> Ozon `OZ-100451`, WB `WB-8841201`
  - `Товар Б` -> Ozon `OZ-100992`, WB `WB-8841590`
- Receipts:
  1. `2026-12-01` | Товар А | qty `1` | unit_cost `800.00`
  2. `2026-12-03` | Товар А | qty `3` | unit_cost `1000.00`
  3. `2026-12-04` | Товар Б | qty `5` | unit_cost `600.00`
- Sales + linked expenses:
  1. `2026-12-05` | Ozon | Товар А | qty `2` | unit_price `1500.00` | expenses: commission `300`, logistics `100`, advertising `150`
     - FIFO COGS: `1*800 + 1*1000 = 1800.00`, Revenue `3000.00`, Expenses `550.00`, Net Profit `650.00`, Margin `21.67%`
  2. `2026-12-06` | WB   | Товар А | qty `1` | unit_price `1500.00` | expenses: commission `150`, logistics `50`, advertising `100`
     - FIFO COGS: `1*1000 = 1000.00`, Revenue `1500.00`, Expenses `300.00`, Net Profit `200.00`, Margin `13.33%`
  3. `2026-12-07` | Ozon | Товар Б | qty `2` | unit_price `1200.00` | expenses: commission `240`, logistics `120`, advertising `80`
     - FIFO COGS: `2*600 = 1200.00`, Revenue `2400.00`, Expenses `440.00`, Net Profit `760.00`, Margin `31.67%`
- Full-period Totals:
  - Revenue: `6900.00`, COGS: `4000.00`, Gross Profit: `2900.00`, Expenses: `1290.00` (commission `690`, logistics `270`, advertising `330`)
  - Net Profit: `1610.00`, Net Margin: `23.33%`
  - Remaining Inventory: Товар А `1` шт (`1000.00`), Товар Б `3` шт (`1800.00`), Total: `2800.00`
  - Conservation invariant: `6800.00 == 4000.00 + 2800.00`

---

## Shared REST API Contract (`/api`)

All monetary values are returned as numbers (rounded to 2 decimal places) serialized from `Decimal`. Dates are ISO `YYYY-MM-DD`.

1. `GET /api/health` -> `{"status": "ok", "db": "connected"}`
2. `GET /api/meta` ->
   ```json
   {
     "products": [{"id": 1, "sku": "SKU-A", "name": "Товар А", "listings": [{"marketplace_code": "ozon", "external_id": "OZ-100451"}]}],
     "marketplaces": [{"id": 1, "code": "ozon", "name": "Ozon"}, {"id": 2, "code": "wb", "name": "WB"}]
   }
   ```
3. `GET /api/analytics/overview?date_from=YYYY-MM-DD&date_to=YYYY-MM-DD&product_id=int&marketplace_id=int` ->
   ```json
   {
     "period": {"date_from": "2026-12-01", "date_to": "2026-12-07", "inventory_as_of": "2026-12-07"},
     "kpi": {
       "revenue": 6900.0,
       "cogs": 4000.0,
       "gross_profit": 2900.0,
       "expenses_total": 1290.0,
       "commission_total": 690.0,
       "logistics_total": 270.0,
       "advertising_total": 330.0,
       "net_profit": 1610.0,
       "margin_pct": 23.33,
       "inventory_value": 2800.0,
       "inventory_units": 4,
       "units_sold": 5,
       "total_purchased_value": 6800.0
     },
     "by_product": [
       {
         "product_id": 1, "sku": "SKU-A", "product_name": "Товар А",
         "units_sold": 3, "revenue": 4500.0, "cogs": 2800.0, "gross_profit": 1700.0,
         "expenses_total": 850.0, "commission": 450.0, "logistics": 150.0, "advertising": 250.0,
         "net_profit": 850.0, "margin_pct": 18.89,
         "remaining_qty": 1, "remaining_value": 1000.0
       }
     ],
     "by_marketplace": [
       {
         "marketplace_id": 1, "marketplace_code": "ozon", "marketplace_name": "Ozon",
         "sales_count": 2, "units_sold": 4, "revenue": 5400.0, "cogs": 3000.0,
         "expenses_total": 990.0, "commission": 540.0, "logistics": 220.0, "advertising": 230.0,
         "net_profit": 1410.0, "margin_pct": 26.11
       }
     ],
     "inventory_lots": [
       {
         "receipt_id": 2, "receipt_date": "2026-12-03", "product_id": 1, "product_name": "Товар А",
         "initial_qty": 3, "allocated_qty": 2, "remaining_qty": 1,
         "unit_cost": 1000.0, "remaining_value": 1000.0
       }
     ],
     "receipts": [
       {
         "id": 1, "receipt_date": "2026-12-01", "product_id": 1, "product_name": "Товар А",
         "quantity": 1, "unit_cost": 800.0, "total_cost": 800.0,
         "allocated_qty": 1, "remaining_qty": 0, "supplier_note": "Партия #1"
       }
     ],
     "sales": [
       {
         "id": 1, "sale_date": "2026-12-05", "marketplace_id": 1, "marketplace_name": "Ozon",
         "product_id": 1, "product_name": "Товар А",
         "quantity": 2, "unit_price": 1500.0, "revenue": 3000.0, "cogs": 1800.0,
         "commission": 300.0, "logistics": 100.0, "advertising": 150.0, "expenses_total": 550.0,
         "net_profit": 650.0, "margin_pct": 21.67
       }
     ]
   }
   ```
4. `GET /api/analytics/sales/{sale_id}/drilldown` ->
   ```json
   {
     "sale": { "...same fields as sales item..." },
     "allocations": [
       {
         "allocation_id": 1, "receipt_id": 1, "receipt_date": "2026-12-01",
         "quantity": 1, "unit_cost": 800.0, "total_cost": 800.0
       }
     ],
     "expenses": [
       {"id": 1, "expense_type": "commission", "amount": 300.0}
     ],
     "formula": {
       "revenue": 3000.0, "cogs": 1800.0, "expenses_total": 550.0, "net_profit": 650.0, "margin_pct": 21.67
     }
   }
   ```
5. `GET /api/analytics/insights?date_from=...&date_to=...` ->
   ```json
   {
     "mode": "deterministic",
     "generated_at": "2026-12-23T00:20:00Z",
     "summary": "Чистая прибыль за период составила 1 610 ₽ (маржинальность 23,33%). ...",
     "items": [
       {
         "severity": "warning",
         "category": "margin",
         "title": "Низкая маржинальность Товар А на WB (13.33%)",
         "detail": "Расходы площадки (20.0% от выручки) и рост закупочной цены партии 03.12 до 1 000 ₽ сжимают прибыль.",
         "metric_value": "13.33%"
       }
     ]
   }
   ```
6. `POST /api/receipts` -> body `{ "receipt_date": "YYYY-MM-DD", "product_id": int, "quantity": int, "unit_cost": number, "supplier_note": string? }` -> returns created receipt + triggers full FIFO recalculation for `product_id`.
7. `POST /api/sales` -> body `{ "sale_date": "YYYY-MM-DD", "marketplace_id": int, "product_id": int, "quantity": int, "unit_price": number, "commission": number, "logistics": number, "advertising": number }` -> validates FIFO stock availability across full timeline (returns `422` if shortage), saves sale + expenses, rebuilds FIFO allocations for `product_id`, returns created sale with calculated COGS & profit.
8. `POST /api/demo/reset` -> truncates and re-seeds exact EXPIM assignment dataset.

---

## Orchestration Plan (Parallel Subagent Execution)

- **Coordinator:** Initialize git repo, write `docs/hypotheses-and-decisions.md`, `docs/plans/implementation-plan.md`, `sql/schema.sql`, `sql/reporting_pnl.sql`.
- **Parallel Wave 1:**
  - **Agent 1 (Backend & FIFO Engineer):** `backend/` + unit/API tests (`pytest`).
  - **Agent 2 (Frontend Executive UI Engineer):** `frontend/` + `tsc` & Vite production build.
  - **Agent 3 (Systems Architect & Ops Author):** `docs/architecture.md`, `docs/operations-and-scaling.md`, `README.md`.
- **Integration & Verification:** `docker-compose.yml`, `.env.example`, `.gitignore`, end-to-end test execution, Docker build/verify.
- **Independent Review Wave 2:** Fresh `Senior Code & Spec Reviewer` subagent audits the entire repo against the assignment & math invariants; coordinator resolves any findings and finalizes Task 3.4 AI log.
