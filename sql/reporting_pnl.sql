-- ============================================================================
-- EXPIM Management Analytics — Financial P&L & FIFO Reporting Query (Task #2)
-- ============================================================================
-- Parameters (bind variables):
--   :date_from       DATE (nullable — NULL means unbounded start)
--   :date_to         DATE (nullable — NULL means unbounded end)
--   :product_id      BIGINT (nullable)
--   :marketplace_id  BIGINT (nullable)
--
-- Notes:
--   * FIFO allocations are precomputed chronologically across the full product
--     timeline, so period filtering slices P&L accurately without distorting
--     historical cost layers.
--   * Pre-aggregating fifo_allocations and expenses by sale_id before joining
--     to sales prevents fan-out row multiplication (Cartesian inflation).
--   * Remaining inventory is evaluated as-of :date_to (receipts <= :date_to
--     minus allocations for sales <= :date_to).
-- ============================================================================

WITH sale_cogs AS (
    SELECT
        fa.sale_id,
        SUM(fa.total_cost)::NUMERIC(14, 2) AS cogs
    FROM fifo_allocations fa
    GROUP BY fa.sale_id
),
sale_expenses AS (
    SELECT
        e.sale_id,
        SUM(e.amount)::NUMERIC(14, 2) AS expenses_total,
        SUM(CASE WHEN e.expense_type = 'commission'  THEN e.amount ELSE 0 END)::NUMERIC(14, 2) AS commission,
        SUM(CASE WHEN e.expense_type = 'logistics'   THEN e.amount ELSE 0 END)::NUMERIC(14, 2) AS logistics,
        SUM(CASE WHEN e.expense_type = 'advertising' THEN e.amount ELSE 0 END)::NUMERIC(14, 2) AS advertising
    FROM expenses e
    WHERE e.sale_id IS NOT NULL
    GROUP BY e.sale_id
),
period_sales AS (
    SELECT
        s.id AS sale_id,
        s.sale_date,
        s.product_id,
        s.marketplace_id,
        s.quantity,
        (s.quantity * s.unit_price)::NUMERIC(14, 2) AS revenue,
        COALESCE(sc.cogs, 0)::NUMERIC(14, 2) AS cogs,
        COALESCE(se.expenses_total, 0)::NUMERIC(14, 2) AS expenses_total,
        COALESCE(se.commission, 0)::NUMERIC(14, 2) AS commission,
        COALESCE(se.logistics, 0)::NUMERIC(14, 2) AS logistics,
        COALESCE(se.advertising, 0)::NUMERIC(14, 2) AS advertising
    FROM sales s
    LEFT JOIN sale_cogs sc ON sc.sale_id = s.id
    LEFT JOIN sale_expenses se ON se.sale_id = s.id
    WHERE s.status = 'completed'
      AND (CAST(:date_from AS DATE) IS NULL OR s.sale_date >= CAST(:date_from AS DATE))
      AND (CAST(:date_to AS DATE) IS NULL OR s.sale_date <= CAST(:date_to AS DATE))
      AND (CAST(:product_id AS BIGINT) IS NULL OR s.product_id = CAST(:product_id AS BIGINT))
      AND (CAST(:marketplace_id AS BIGINT) IS NULL OR s.marketplace_id = CAST(:marketplace_id AS BIGINT))
),
inventory_as_of AS (
    SELECT
        pr.product_id,
        SUM(pr.quantity - COALESCE(alloc.allocated_qty, 0)) AS remaining_qty,
        SUM((pr.quantity - COALESCE(alloc.allocated_qty, 0)) * pr.unit_cost)::NUMERIC(14, 2) AS remaining_value
    FROM purchase_receipts pr
    LEFT JOIN (
        SELECT
            fa.receipt_id,
            SUM(fa.quantity) AS allocated_qty
        FROM fifo_allocations fa
        JOIN sales s ON s.id = fa.sale_id
        WHERE s.status = 'completed'
          AND (CAST(:date_to AS DATE) IS NULL OR s.sale_date <= CAST(:date_to AS DATE))
        GROUP BY fa.receipt_id
    ) alloc ON alloc.receipt_id = pr.id
    WHERE (CAST(:date_to AS DATE) IS NULL OR pr.receipt_date <= CAST(:date_to AS DATE))
      AND (CAST(:product_id AS BIGINT) IS NULL OR pr.product_id = CAST(:product_id AS BIGINT))
    GROUP BY pr.product_id
)
SELECT
    p.id AS product_id,
    p.sku,
    p.name AS product_name,
    COALESCE(SUM(ps.quantity), 0) AS units_sold,
    COALESCE(SUM(ps.revenue), 0)::NUMERIC(14, 2) AS revenue,
    COALESCE(SUM(ps.cogs), 0)::NUMERIC(14, 2) AS cogs,
    COALESCE(SUM(ps.revenue - ps.cogs), 0)::NUMERIC(14, 2) AS gross_profit,
    COALESCE(SUM(ps.expenses_total), 0)::NUMERIC(14, 2) AS expenses_total,
    COALESCE(SUM(ps.commission), 0)::NUMERIC(14, 2) AS commission,
    COALESCE(SUM(ps.logistics), 0)::NUMERIC(14, 2) AS logistics,
    COALESCE(SUM(ps.advertising), 0)::NUMERIC(14, 2) AS advertising,
    COALESCE(SUM(ps.revenue - ps.cogs - ps.expenses_total), 0)::NUMERIC(14, 2) AS net_profit,
    CASE
        WHEN COALESCE(SUM(ps.revenue), 0) = 0 THEN 0::NUMERIC(6, 2)
        ELSE ROUND(
            (SUM(ps.revenue - ps.cogs - ps.expenses_total) / SUM(ps.revenue)) * 100,
            2
        )
    END AS margin_pct,
    COALESCE(inv.remaining_qty, 0) AS remaining_qty,
    COALESCE(inv.remaining_value, 0)::NUMERIC(14, 2) AS remaining_value
FROM products p
LEFT JOIN period_sales ps ON ps.product_id = p.id
LEFT JOIN inventory_as_of inv ON inv.product_id = p.id
WHERE (CAST(:product_id AS BIGINT) IS NULL OR p.id = CAST(:product_id AS BIGINT))
GROUP BY p.id, p.sku, p.name, inv.remaining_qty, inv.remaining_value
ORDER BY net_profit DESC, p.id ASC;
