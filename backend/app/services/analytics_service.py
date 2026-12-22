from datetime import date
from decimal import Decimal
from typing import Any, Optional

from sqlalchemy import BigInteger, Date, bindparam, select, text
from sqlalchemy.orm import Session

from app.config import calc_margin_pct, round_money, to_decimal
from app.models import Expense, FifoAllocation, PurchaseReceipt, Sale
from app.schemas import (
    AnalyticsOverviewResponse,
    InventoryLotItem,
    KpiSummary,
    MarketplaceAnalyticsItem,
    PeriodInfo,
    ProductAnalyticsItem,
    ReceiptItem,
    SaleAllocationItem,
    SaleDrilldownResponse,
    SaleExpenseItem,
    SaleFormulaSummary,
    SaleItem,
)


def _parse_date(val: date | str | None) -> Optional[date]:
    if val is None:
        return None
    if isinstance(val, date):
        return val
    return date.fromisoformat(str(val))


def _resolve_period_bounds(
    db: Session,
    date_from: Optional[date],
    date_to: Optional[date],
) -> tuple[Optional[date], Optional[date], date]:
    """Resolve display period boundaries and the inventory_as_of valuation date."""
    bounds_row = db.execute(
        text(
            """
            SELECT
                MIN(dt) AS min_dt,
                MAX(dt) AS max_dt
            FROM (
                SELECT receipt_date AS dt FROM purchase_receipts
                UNION ALL
                SELECT sale_date AS dt FROM sales WHERE status = 'completed'
            ) timeline
            """
        )
    ).mappings().first()

    db_min = _parse_date(bounds_row["min_dt"]) if bounds_row else None
    db_max = _parse_date(bounds_row["max_dt"]) if bounds_row else None

    effective_from = date_from if date_from is not None else db_min
    effective_to = date_to if date_to is not None else db_max
    inventory_as_of = date_to if date_to is not None else (db_max or date.today())

    return effective_from, effective_to, inventory_as_of


def _build_typed_bindparams(
    *,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    inventory_as_of: Optional[date] = None,
    product_id: Optional[int] = None,
    marketplace_id: Optional[int] = None,
    sale_id: Optional[int] = None,
) -> list[Any]:
    params: list[Any] = []
    if date_from is not None:
        params.append(bindparam("date_from", value=date_from, type_=Date))
    if date_to is not None:
        params.append(bindparam("date_to", value=date_to, type_=Date))
    if inventory_as_of is not None:
        params.append(bindparam("inventory_as_of", value=inventory_as_of, type_=Date))
    if product_id is not None:
        params.append(bindparam("product_id", value=product_id, type_=BigInteger))
    if marketplace_id is not None:
        params.append(bindparam("marketplace_id", value=marketplace_id, type_=BigInteger))
    if sale_id is not None:
        params.append(bindparam("sale_id", value=sale_id, type_=BigInteger))
    return params


def get_overview(
    db: Session,
    *,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    product_id: Optional[int] = None,
    marketplace_id: Optional[int] = None,
) -> AnalyticsOverviewResponse:
    """
    Build the full executive P&L & FIFO inventory overview.

    Semantics:
    - FIFO allocations are global chronological (never distorted by period filters).
    - P&L metrics slice completed sales by [date_from, date_to], product_id, marketplace_id.
    - Inventory valuation uses inventory_as_of (= date_to or latest timeline date).
    """
    display_from, display_to, inventory_as_of = _resolve_period_bounds(db, date_from, date_to)

    sales_filters: list[str] = ["s.status = 'completed'"]
    if date_from is not None:
        sales_filters.append("s.sale_date >= :date_from")
    if date_to is not None:
        sales_filters.append("s.sale_date <= :date_to")
    if product_id is not None:
        sales_filters.append("s.product_id = :product_id")
    if marketplace_id is not None:
        sales_filters.append("s.marketplace_id = :marketplace_id")
    sales_where = " AND ".join(sales_filters)

    inv_alloc_date_clause = "AND s.sale_date <= :inventory_as_of"
    inv_receipt_filters: list[str] = ["pr.receipt_date <= :inventory_as_of"]
    if product_id is not None:
        inv_receipt_filters.append("pr.product_id = :product_id")
    inv_receipt_where = " AND ".join(inv_receipt_filters)

    product_where = "WHERE p.id = :product_id" if product_id is not None else ""
    marketplace_where = "WHERE m.id = :marketplace_id" if marketplace_id is not None else ""

    # 1. P&L + Remaining Inventory by Product (mirrors sql/reporting_pnl.sql)
    by_product_sql = text(
        f"""
        WITH sale_cogs AS (
            SELECT
                fa.sale_id,
                SUM(fa.total_cost) AS cogs
            FROM fifo_allocations fa
            GROUP BY fa.sale_id
        ),
        sale_expenses AS (
            SELECT
                e.sale_id,
                SUM(e.amount) AS expenses_total,
                SUM(CASE WHEN e.expense_type = 'commission'  THEN e.amount ELSE 0 END) AS commission,
                SUM(CASE WHEN e.expense_type = 'logistics'   THEN e.amount ELSE 0 END) AS logistics,
                SUM(CASE WHEN e.expense_type = 'advertising' THEN e.amount ELSE 0 END) AS advertising
            FROM expenses e
            WHERE e.sale_id IS NOT NULL
            GROUP BY e.sale_id
        ),
        period_sales AS (
            SELECT
                s.id AS sale_id,
                s.product_id,
                s.quantity,
                (s.quantity * s.unit_price) AS revenue,
                COALESCE(sc.cogs, 0) AS cogs,
                COALESCE(se.expenses_total, 0) AS expenses_total,
                COALESCE(se.commission, 0) AS commission,
                COALESCE(se.logistics, 0) AS logistics,
                COALESCE(se.advertising, 0) AS advertising
            FROM sales s
            LEFT JOIN sale_cogs sc ON sc.sale_id = s.id
            LEFT JOIN sale_expenses se ON se.sale_id = s.id
            WHERE {sales_where}
        ),
        inventory_as_of AS (
            SELECT
                pr.product_id,
                SUM(pr.quantity - COALESCE(alloc.allocated_qty, 0)) AS remaining_qty,
                SUM((pr.quantity - COALESCE(alloc.allocated_qty, 0)) * pr.unit_cost) AS remaining_value
            FROM purchase_receipts pr
            LEFT JOIN (
                SELECT
                    fa.receipt_id,
                    SUM(fa.quantity) AS allocated_qty
                FROM fifo_allocations fa
                JOIN sales s ON s.id = fa.sale_id
                WHERE s.status = 'completed'
                  {inv_alloc_date_clause}
                GROUP BY fa.receipt_id
            ) alloc ON alloc.receipt_id = pr.id
            WHERE {inv_receipt_where}
            GROUP BY pr.product_id
        )
        SELECT
            p.id AS product_id,
            p.sku,
            p.name AS product_name,
            COALESCE(SUM(ps.quantity), 0) AS units_sold,
            COALESCE(SUM(ps.revenue), 0) AS revenue,
            COALESCE(SUM(ps.cogs), 0) AS cogs,
            COALESCE(SUM(ps.expenses_total), 0) AS expenses_total,
            COALESCE(SUM(ps.commission), 0) AS commission,
            COALESCE(SUM(ps.logistics), 0) AS logistics,
            COALESCE(SUM(ps.advertising), 0) AS advertising,
            COALESCE(inv.remaining_qty, 0) AS remaining_qty,
            COALESCE(inv.remaining_value, 0) AS remaining_value
        FROM products p
        LEFT JOIN period_sales ps ON ps.product_id = p.id
        LEFT JOIN inventory_as_of inv ON inv.product_id = p.id
        {product_where}
        GROUP BY p.id, p.sku, p.name, inv.remaining_qty, inv.remaining_value
        """
    ).bindparams(
        *_build_typed_bindparams(
            date_from=date_from,
            date_to=date_to,
            inventory_as_of=inventory_as_of,
            product_id=product_id,
            marketplace_id=marketplace_id,
        )
    )

    product_rows = db.execute(by_product_sql).mappings().all()
    by_product: list[ProductAnalyticsItem] = []
    for row in product_rows:
        revenue = round_money(to_decimal(row["revenue"]))
        cogs = round_money(to_decimal(row["cogs"]))
        gross_profit = round_money(revenue - cogs)
        expenses_total = round_money(to_decimal(row["expenses_total"]))
        commission = round_money(to_decimal(row["commission"]))
        logistics = round_money(to_decimal(row["logistics"]))
        advertising = round_money(to_decimal(row["advertising"]))
        net_profit = round_money(revenue - cogs - expenses_total)
        margin_pct = calc_margin_pct(net_profit, revenue)

        by_product.append(
            ProductAnalyticsItem(
                product_id=int(row["product_id"]),
                sku=str(row["sku"]),
                product_name=str(row["product_name"]),
                units_sold=int(row["units_sold"]),
                revenue=revenue,
                cogs=cogs,
                gross_profit=gross_profit,
                expenses_total=expenses_total,
                commission=commission,
                logistics=logistics,
                advertising=advertising,
                net_profit=net_profit,
                margin_pct=margin_pct,
                remaining_qty=int(row["remaining_qty"]),
                remaining_value=round_money(to_decimal(row["remaining_value"])),
            )
        )
    by_product.sort(key=lambda item: (-item.net_profit, item.product_id))

    # 2. P&L by Marketplace
    by_marketplace_sql = text(
        f"""
        WITH sale_cogs AS (
            SELECT
                fa.sale_id,
                SUM(fa.total_cost) AS cogs
            FROM fifo_allocations fa
            GROUP BY fa.sale_id
        ),
        sale_expenses AS (
            SELECT
                e.sale_id,
                SUM(e.amount) AS expenses_total,
                SUM(CASE WHEN e.expense_type = 'commission'  THEN e.amount ELSE 0 END) AS commission,
                SUM(CASE WHEN e.expense_type = 'logistics'   THEN e.amount ELSE 0 END) AS logistics,
                SUM(CASE WHEN e.expense_type = 'advertising' THEN e.amount ELSE 0 END) AS advertising
            FROM expenses e
            WHERE e.sale_id IS NOT NULL
            GROUP BY e.sale_id
        ),
        period_sales AS (
            SELECT
                s.id AS sale_id,
                s.marketplace_id,
                s.quantity,
                (s.quantity * s.unit_price) AS revenue,
                COALESCE(sc.cogs, 0) AS cogs,
                COALESCE(se.expenses_total, 0) AS expenses_total,
                COALESCE(se.commission, 0) AS commission,
                COALESCE(se.logistics, 0) AS logistics,
                COALESCE(se.advertising, 0) AS advertising
            FROM sales s
            LEFT JOIN sale_cogs sc ON sc.sale_id = s.id
            LEFT JOIN sale_expenses se ON se.sale_id = s.id
            WHERE {sales_where}
        )
        SELECT
            m.id AS marketplace_id,
            m.code AS marketplace_code,
            m.name AS marketplace_name,
            COUNT(ps.sale_id) AS sales_count,
            COALESCE(SUM(ps.quantity), 0) AS units_sold,
            COALESCE(SUM(ps.revenue), 0) AS revenue,
            COALESCE(SUM(ps.cogs), 0) AS cogs,
            COALESCE(SUM(ps.expenses_total), 0) AS expenses_total,
            COALESCE(SUM(ps.commission), 0) AS commission,
            COALESCE(SUM(ps.logistics), 0) AS logistics,
            COALESCE(SUM(ps.advertising), 0) AS advertising
        FROM marketplaces m
        LEFT JOIN period_sales ps ON ps.marketplace_id = m.id
        {marketplace_where}
        GROUP BY m.id, m.code, m.name
        """
    ).bindparams(
        *_build_typed_bindparams(
            date_from=date_from,
            date_to=date_to,
            product_id=product_id,
            marketplace_id=marketplace_id,
        )
    )

    mp_rows = db.execute(by_marketplace_sql).mappings().all()
    by_marketplace: list[MarketplaceAnalyticsItem] = []
    for row in mp_rows:
        revenue = round_money(to_decimal(row["revenue"]))
        cogs = round_money(to_decimal(row["cogs"]))
        expenses_total = round_money(to_decimal(row["expenses_total"]))
        commission = round_money(to_decimal(row["commission"]))
        logistics = round_money(to_decimal(row["logistics"]))
        advertising = round_money(to_decimal(row["advertising"]))
        net_profit = round_money(revenue - cogs - expenses_total)
        margin_pct = calc_margin_pct(net_profit, revenue)

        by_marketplace.append(
            MarketplaceAnalyticsItem(
                marketplace_id=int(row["marketplace_id"]),
                marketplace_code=str(row["marketplace_code"]),
                marketplace_name=str(row["marketplace_name"]),
                sales_count=int(row["sales_count"]),
                units_sold=int(row["units_sold"]),
                revenue=revenue,
                cogs=cogs,
                expenses_total=expenses_total,
                commission=commission,
                logistics=logistics,
                advertising=advertising,
                net_profit=net_profit,
                margin_pct=margin_pct,
            )
        )
    by_marketplace.sort(key=lambda item: (-item.net_profit, item.marketplace_id))

    # 3. Receipts Ledger & Remaining Inventory Lots as of inventory_as_of
    receipts_sql = text(
        f"""
        WITH alloc_as_of AS (
            SELECT
                fa.receipt_id,
                SUM(fa.quantity) AS allocated_qty
            FROM fifo_allocations fa
            JOIN sales s ON s.id = fa.sale_id
            WHERE s.status = 'completed'
              {inv_alloc_date_clause}
            GROUP BY fa.receipt_id
        )
        SELECT
            pr.id,
            pr.receipt_date,
            pr.product_id,
            p.name AS product_name,
            pr.quantity,
            pr.unit_cost,
            COALESCE(a.allocated_qty, 0) AS allocated_qty,
            pr.supplier_note
        FROM purchase_receipts pr
        JOIN products p ON p.id = pr.product_id
        LEFT JOIN alloc_as_of a ON a.receipt_id = pr.id
        WHERE {inv_receipt_where}
        ORDER BY pr.receipt_date ASC, pr.id ASC
        """
    ).bindparams(
        *_build_typed_bindparams(
            inventory_as_of=inventory_as_of,
            product_id=product_id,
        )
    )

    receipt_rows = db.execute(receipts_sql).mappings().all()
    receipts: list[ReceiptItem] = []
    inventory_lots: list[InventoryLotItem] = []
    total_purchased_value = Decimal("0.00")
    inventory_value = Decimal("0.00")
    inventory_units = 0

    for row in receipt_rows:
        qty = int(row["quantity"])
        alloc_qty = int(row["allocated_qty"])
        rem_qty = qty - alloc_qty
        unit_cost = round_money(to_decimal(row["unit_cost"]))
        total_cost = round_money(Decimal(qty) * unit_cost)
        rem_value = round_money(Decimal(rem_qty) * unit_cost)
        rec_date = _parse_date(row["receipt_date"])
        assert rec_date is not None

        total_purchased_value += total_cost

        receipts.append(
            ReceiptItem(
                id=int(row["id"]),
                receipt_date=rec_date,
                product_id=int(row["product_id"]),
                product_name=str(row["product_name"]),
                quantity=qty,
                unit_cost=unit_cost,
                total_cost=total_cost,
                allocated_qty=alloc_qty,
                remaining_qty=rem_qty,
                supplier_note=row["supplier_note"],
            )
        )

        if rem_qty > 0:
            inventory_units += rem_qty
            inventory_value += rem_value
            inventory_lots.append(
                InventoryLotItem(
                    receipt_id=int(row["id"]),
                    receipt_date=rec_date,
                    product_id=int(row["product_id"]),
                    product_name=str(row["product_name"]),
                    initial_qty=qty,
                    allocated_qty=alloc_qty,
                    remaining_qty=rem_qty,
                    unit_cost=unit_cost,
                    remaining_value=rem_value,
                )
            )

    inventory_lots.sort(key=lambda lot: (lot.product_id, lot.receipt_date, lot.receipt_id))

    # 4. Individual Sales in Period
    sales_sql = text(
        f"""
        WITH sale_cogs AS (
            SELECT
                fa.sale_id,
                SUM(fa.total_cost) AS cogs
            FROM fifo_allocations fa
            GROUP BY fa.sale_id
        ),
        sale_expenses AS (
            SELECT
                e.sale_id,
                SUM(e.amount) AS expenses_total,
                SUM(CASE WHEN e.expense_type = 'commission'  THEN e.amount ELSE 0 END) AS commission,
                SUM(CASE WHEN e.expense_type = 'logistics'   THEN e.amount ELSE 0 END) AS logistics,
                SUM(CASE WHEN e.expense_type = 'advertising' THEN e.amount ELSE 0 END) AS advertising
            FROM expenses e
            WHERE e.sale_id IS NOT NULL
            GROUP BY e.sale_id
        )
        SELECT
            s.id,
            s.sale_date,
            s.marketplace_id,
            m.name AS marketplace_name,
            s.product_id,
            p.name AS product_name,
            s.quantity,
            s.unit_price,
            COALESCE(sc.cogs, 0) AS cogs,
            COALESCE(se.commission, 0) AS commission,
            COALESCE(se.logistics, 0) AS logistics,
            COALESCE(se.advertising, 0) AS advertising,
            COALESCE(se.expenses_total, 0) AS expenses_total
        FROM sales s
        JOIN marketplaces m ON m.id = s.marketplace_id
        JOIN products p ON p.id = s.product_id
        LEFT JOIN sale_cogs sc ON sc.sale_id = s.id
        LEFT JOIN sale_expenses se ON se.sale_id = s.id
        WHERE {sales_where}
        ORDER BY s.sale_date ASC, s.id ASC
        """
    ).bindparams(
        *_build_typed_bindparams(
            date_from=date_from,
            date_to=date_to,
            product_id=product_id,
            marketplace_id=marketplace_id,
        )
    )

    sale_rows = db.execute(sales_sql).mappings().all()
    sales: list[SaleItem] = []

    total_revenue = Decimal("0.00")
    total_cogs = Decimal("0.00")
    total_expenses = Decimal("0.00")
    total_commission = Decimal("0.00")
    total_logistics = Decimal("0.00")
    total_advertising = Decimal("0.00")
    total_units_sold = 0

    for row in sale_rows:
        qty = int(row["quantity"])
        unit_price = round_money(to_decimal(row["unit_price"]))
        revenue = round_money(Decimal(qty) * unit_price)
        cogs = round_money(to_decimal(row["cogs"]))
        commission = round_money(to_decimal(row["commission"]))
        logistics = round_money(to_decimal(row["logistics"]))
        advertising = round_money(to_decimal(row["advertising"]))
        expenses_total = round_money(to_decimal(row["expenses_total"]))
        net_profit = round_money(revenue - cogs - expenses_total)
        margin_pct = calc_margin_pct(net_profit, revenue)
        s_date = _parse_date(row["sale_date"])
        assert s_date is not None

        total_revenue += revenue
        total_cogs += cogs
        total_expenses += expenses_total
        total_commission += commission
        total_logistics += logistics
        total_advertising += advertising
        total_units_sold += qty

        sales.append(
            SaleItem(
                id=int(row["id"]),
                sale_date=s_date,
                marketplace_id=int(row["marketplace_id"]),
                marketplace_name=str(row["marketplace_name"]),
                product_id=int(row["product_id"]),
                product_name=str(row["product_name"]),
                quantity=qty,
                unit_price=unit_price,
                revenue=revenue,
                cogs=cogs,
                commission=commission,
                logistics=logistics,
                advertising=advertising,
                expenses_total=expenses_total,
                net_profit=net_profit,
                margin_pct=margin_pct,
            )
        )

    total_revenue = round_money(total_revenue)
    total_cogs = round_money(total_cogs)
    gross_profit = round_money(total_revenue - total_cogs)
    total_expenses = round_money(total_expenses)
    net_profit = round_money(total_revenue - total_cogs - total_expenses)
    margin_pct = calc_margin_pct(net_profit, total_revenue)

    kpi = KpiSummary(
        revenue=total_revenue,
        cogs=total_cogs,
        gross_profit=gross_profit,
        expenses_total=total_expenses,
        commission_total=round_money(total_commission),
        logistics_total=round_money(total_logistics),
        advertising_total=round_money(total_advertising),
        net_profit=net_profit,
        margin_pct=margin_pct,
        inventory_value=round_money(inventory_value),
        inventory_units=inventory_units,
        units_sold=total_units_sold,
        total_purchased_value=round_money(total_purchased_value),
    )

    return AnalyticsOverviewResponse(
        period=PeriodInfo(
            date_from=display_from,
            date_to=display_to,
            inventory_as_of=inventory_as_of,
        ),
        kpi=kpi,
        by_product=by_product,
        by_marketplace=by_marketplace,
        inventory_lots=inventory_lots,
        receipts=receipts,
        sales=sales,
    )


def get_sale_item(db: Session, sale_id: int) -> Optional[SaleItem]:
    """Fetch a single SaleItem with calculated FIFO COGS, expenses, net profit, and margin."""
    sql = text(
        """
        WITH sale_cogs AS (
            SELECT
                fa.sale_id,
                SUM(fa.total_cost) AS cogs
            FROM fifo_allocations fa
            WHERE fa.sale_id = :sale_id
            GROUP BY fa.sale_id
        ),
        sale_expenses AS (
            SELECT
                e.sale_id,
                SUM(e.amount) AS expenses_total,
                SUM(CASE WHEN e.expense_type = 'commission'  THEN e.amount ELSE 0 END) AS commission,
                SUM(CASE WHEN e.expense_type = 'logistics'   THEN e.amount ELSE 0 END) AS logistics,
                SUM(CASE WHEN e.expense_type = 'advertising' THEN e.amount ELSE 0 END) AS advertising
            FROM expenses e
            WHERE e.sale_id = :sale_id
            GROUP BY e.sale_id
        )
        SELECT
            s.id,
            s.sale_date,
            s.marketplace_id,
            m.name AS marketplace_name,
            s.product_id,
            p.name AS product_name,
            s.quantity,
            s.unit_price,
            COALESCE(sc.cogs, 0) AS cogs,
            COALESCE(se.commission, 0) AS commission,
            COALESCE(se.logistics, 0) AS logistics,
            COALESCE(se.advertising, 0) AS advertising,
            COALESCE(se.expenses_total, 0) AS expenses_total
        FROM sales s
        JOIN marketplaces m ON m.id = s.marketplace_id
        JOIN products p ON p.id = s.product_id
        LEFT JOIN sale_cogs sc ON sc.sale_id = s.id
        LEFT JOIN sale_expenses se ON se.sale_id = s.id
        WHERE s.id = :sale_id
        """
    ).bindparams(*_build_typed_bindparams(sale_id=sale_id))

    row = db.execute(sql).mappings().first()
    if row is None:
        return None

    qty = int(row["quantity"])
    unit_price = round_money(to_decimal(row["unit_price"]))
    revenue = round_money(Decimal(qty) * unit_price)
    cogs = round_money(to_decimal(row["cogs"]))
    commission = round_money(to_decimal(row["commission"]))
    logistics = round_money(to_decimal(row["logistics"]))
    advertising = round_money(to_decimal(row["advertising"]))
    expenses_total = round_money(to_decimal(row["expenses_total"]))
    net_profit = round_money(revenue - cogs - expenses_total)
    margin_pct = calc_margin_pct(net_profit, revenue)
    s_date = _parse_date(row["sale_date"])
    assert s_date is not None

    return SaleItem(
        id=int(row["id"]),
        sale_date=s_date,
        marketplace_id=int(row["marketplace_id"]),
        marketplace_name=str(row["marketplace_name"]),
        product_id=int(row["product_id"]),
        product_name=str(row["product_name"]),
        quantity=qty,
        unit_price=unit_price,
        revenue=revenue,
        cogs=cogs,
        commission=commission,
        logistics=logistics,
        advertising=advertising,
        expenses_total=expenses_total,
        net_profit=net_profit,
        margin_pct=margin_pct,
    )


def get_receipt_item(db: Session, receipt_id: int) -> Optional[ReceiptItem]:
    """Fetch a single ReceiptItem with current allocated and remaining quantities."""
    sql = text(
        """
        SELECT
            pr.id,
            pr.receipt_date,
            pr.product_id,
            p.name AS product_name,
            pr.quantity,
            pr.unit_cost,
            COALESCE(SUM(fa.quantity), 0) AS allocated_qty,
            pr.supplier_note
        FROM purchase_receipts pr
        JOIN products p ON p.id = pr.product_id
        LEFT JOIN fifo_allocations fa ON fa.receipt_id = pr.id
        WHERE pr.id = :receipt_id
        GROUP BY pr.id, pr.receipt_date, pr.product_id, p.name, pr.quantity, pr.unit_cost, pr.supplier_note
        """
    ).bindparams(bindparam("receipt_id", value=receipt_id, type_=BigInteger))

    row = db.execute(sql).mappings().first()
    if row is None:
        return None

    qty = int(row["quantity"])
    alloc_qty = int(row["allocated_qty"])
    unit_cost = round_money(to_decimal(row["unit_cost"]))
    total_cost = round_money(Decimal(qty) * unit_cost)
    rec_date = _parse_date(row["receipt_date"])
    assert rec_date is not None

    return ReceiptItem(
        id=int(row["id"]),
        receipt_date=rec_date,
        product_id=int(row["product_id"]),
        product_name=str(row["product_name"]),
        quantity=qty,
        unit_cost=unit_cost,
        total_cost=total_cost,
        allocated_qty=alloc_qty,
        remaining_qty=qty - alloc_qty,
        supplier_note=row["supplier_note"],
    )


def get_sale_drilldown(db: Session, sale_id: int) -> Optional[SaleDrilldownResponse]:
    """Return full FIFO lot breakdown, itemized expenses, and profit formula for a sale."""
    sale_item = get_sale_item(db, sale_id)
    if sale_item is None:
        return None

    alloc_rows = db.execute(
        select(
            FifoAllocation.id,
            FifoAllocation.receipt_id,
            PurchaseReceipt.receipt_date,
            FifoAllocation.quantity,
            FifoAllocation.unit_cost,
            FifoAllocation.total_cost,
        )
        .join(PurchaseReceipt, PurchaseReceipt.id == FifoAllocation.receipt_id)
        .where(FifoAllocation.sale_id == sale_id)
        .order_by(PurchaseReceipt.receipt_date.asc(), PurchaseReceipt.id.asc(), FifoAllocation.id.asc())
    ).all()

    allocations = [
        SaleAllocationItem(
            allocation_id=int(r.id),
            receipt_id=int(r.receipt_id),
            receipt_date=r.receipt_date,
            quantity=int(r.quantity),
            unit_cost=round_money(to_decimal(r.unit_cost)),
            total_cost=round_money(to_decimal(r.total_cost)),
        )
        for r in alloc_rows
    ]

    expense_rows = list(
        db.scalars(
            select(Expense)
            .where(Expense.sale_id == sale_id)
            .order_by(Expense.id.asc())
        ).all()
    )
    expenses = [
        SaleExpenseItem(
            id=int(e.id),
            expense_type=e.expense_type,
            amount=round_money(to_decimal(e.amount)),
        )
        for e in expense_rows
    ]

    formula = SaleFormulaSummary(
        revenue=sale_item.revenue,
        cogs=sale_item.cogs,
        expenses_total=sale_item.expenses_total,
        net_profit=sale_item.net_profit,
        margin_pct=sale_item.margin_pct,
    )

    return SaleDrilldownResponse(
        sale=sale_item,
        allocations=allocations,
        expenses=expenses,
        formula=formula,
    )
