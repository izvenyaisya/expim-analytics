from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import FifoAllocation, Marketplace, Product, PurchaseReceipt, Sale
from app.services.analytics_service import get_overview
from app.services.fifo_engine import InsufficientStockError, recalculate_product_fifo


def test_assignment_dataset_exact_numbers(db_session: Session) -> None:
    overview = get_overview(db_session)
    kpi = overview.kpi

    # Exact EXPIM assignment full-period totals
    assert kpi.revenue == Decimal("6900.00")
    assert kpi.cogs == Decimal("4000.00")
    assert kpi.gross_profit == Decimal("2900.00")
    assert kpi.expenses_total == Decimal("1290.00")
    assert kpi.commission_total == Decimal("690.00")
    assert kpi.logistics_total == Decimal("270.00")
    assert kpi.advertising_total == Decimal("330.00")
    assert kpi.net_profit == Decimal("1610.00")
    assert kpi.margin_pct == Decimal("23.33")
    assert kpi.inventory_value == Decimal("2800.00")
    assert kpi.inventory_units == 4
    assert kpi.units_sold == 5
    assert kpi.total_purchased_value == Decimal("6800.00")

    # Conservation invariant: Purchased == COGS + Inventory
    assert kpi.total_purchased_value == kpi.cogs + kpi.inventory_value

    # Per-sale exact COGS and Net Profit
    assert len(overview.sales) == 3
    sale_1, sale_2, sale_3 = overview.sales
    assert sale_1.cogs == Decimal("1800.00")
    assert sale_1.net_profit == Decimal("650.00")
    assert sale_1.margin_pct == Decimal("21.67")

    assert sale_2.cogs == Decimal("1000.00")
    assert sale_2.net_profit == Decimal("200.00")
    assert sale_2.margin_pct == Decimal("13.33")

    assert sale_3.cogs == Decimal("1200.00")
    assert sale_3.net_profit == Decimal("760.00")
    assert sale_3.margin_pct == Decimal("31.67")

    # Remaining inventory by product
    by_sku = {p.sku: p for p in overview.by_product}
    assert by_sku["SKU-A"].remaining_qty == 1
    assert by_sku["SKU-A"].remaining_value == Decimal("1000.00")
    assert by_sku["SKU-B"].remaining_qty == 3
    assert by_sku["SKU-B"].remaining_value == Decimal("1800.00")


def test_retroactive_receipt_recalculates_fifo(db_session: Session) -> None:
    prod_a = db_session.scalar(select(Product).where(Product.sku == "SKU-A"))
    assert prod_a is not None

    # Add a retroactive receipt dated 2026-12-02 (between 01.12 @ 800 and 03.12 @ 1000)
    retro_receipt = PurchaseReceipt(
        product_id=prod_a.id,
        receipt_date=date(2026, 12, 2),
        quantity=1,
        unit_cost=Decimal("700.00"),
        supplier_note="Ретроактивная партия 02.12",
    )
    db_session.add(retro_receipt)
    db_session.flush()

    recalculate_product_fifo(db_session, int(prod_a.id))
    db_session.commit()

    overview = get_overview(db_session)
    sale_1 = overview.sales[0]
    sale_2 = overview.sales[1]

    # Sale #1 (2026-12-05, qty=2) now consumes 1@800 + 1@700 = 1500 instead of 1800
    assert sale_1.cogs == Decimal("1500.00")
    assert sale_1.net_profit == Decimal("950.00")

    # Sale #2 (2026-12-06, qty=1) still consumes 1@1000 = 1000
    assert sale_2.cogs == Decimal("1000.00")
    assert sale_2.net_profit == Decimal("200.00")

    # Conservation invariant holds: 6800 + 700 = 7500 == 3700 (COGS) + 3800 (Inventory)
    assert overview.kpi.total_purchased_value == Decimal("7500.00")
    assert overview.kpi.cogs == Decimal("3700.00")
    assert overview.kpi.inventory_value == Decimal("3800.00")
    assert overview.kpi.total_purchased_value == overview.kpi.cogs + overview.kpi.inventory_value


def test_insufficient_stock_raises_and_rolls_back(db_session: Session) -> None:
    prod_a = db_session.scalar(select(Product).where(Product.sku == "SKU-A"))
    ozon = db_session.scalar(select(Marketplace).where(Marketplace.code == "ozon"))
    assert prod_a is not None and ozon is not None

    initial_alloc_count = len(db_session.scalars(select(FifoAllocation)).all())

    # Case 1: Total shortage (Товар А has only 1 unit remaining, attempt to sell 5 on 2026-12-07)
    bad_sale_qty = Sale(
        marketplace_id=ozon.id,
        product_id=prod_a.id,
        sale_date=date(2026, 12, 7),
        quantity=5,
        unit_price=Decimal("1500.00"),
        status="completed",
    )
    db_session.add(bad_sale_qty)
    db_session.flush()

    with pytest.raises(InsufficientStockError) as exc_info:
        recalculate_product_fifo(db_session, int(prod_a.id))
    db_session.rollback()

    err = exc_info.value
    assert err.product_id == prod_a.id
    assert err.requested_qty == 5
    assert err.available_qty == 1
    assert err.shortage_qty == 4
    assert len(db_session.scalars(select(FifoAllocation)).all()) == initial_alloc_count

    # Case 2: Sale dated BEFORE any receipt (2026-11-30, before 2026-12-01 receipt)
    bad_sale_early = Sale(
        marketplace_id=ozon.id,
        product_id=prod_a.id,
        sale_date=date(2026, 11, 30),
        quantity=1,
        unit_price=Decimal("1500.00"),
        status="completed",
    )
    db_session.add(bad_sale_early)
    db_session.flush()

    with pytest.raises(InsufficientStockError) as early_exc:
        recalculate_product_fifo(db_session, int(prod_a.id))
    db_session.rollback()

    assert early_exc.value.available_qty == 0
    assert early_exc.value.shortage_qty == 1
    assert early_exc.value.sale_date == date(2026, 11, 30)
    assert len(db_session.scalars(select(Sale)).all()) == 3


def test_fifo_conservation_invariant_after_multiple_operations(db_session: Session) -> None:
    prod_a = db_session.scalar(select(Product).where(Product.sku == "SKU-A"))
    prod_b = db_session.scalar(select(Product).where(Product.sku == "SKU-B"))
    ozon = db_session.scalar(select(Marketplace).where(Marketplace.code == "ozon"))
    wb = db_session.scalar(select(Marketplace).where(Marketplace.code == "wb"))
    assert prod_a and prod_b and ozon and wb

    # Multiple mixed receipts (including retroactive) and sales across both SKUs
    db_session.add_all(
        [
            PurchaseReceipt(
                product_id=prod_a.id,
                receipt_date=date(2026, 12, 2),
                quantity=2,
                unit_cost=Decimal("750.55"),
            ),
            PurchaseReceipt(
                product_id=prod_a.id,
                receipt_date=date(2026, 12, 8),
                quantity=4,
                unit_cost=Decimal("1120.33"),
            ),
            PurchaseReceipt(
                product_id=prod_b.id,
                receipt_date=date(2026, 12, 6),
                quantity=3,
                unit_cost=Decimal("640.25"),
            ),
            Sale(
                marketplace_id=wb.id,
                product_id=prod_a.id,
                sale_date=date(2026, 12, 9),
                quantity=4,
                unit_price=Decimal("1699.90"),
                status="completed",
            ),
            Sale(
                marketplace_id=ozon.id,
                product_id=prod_b.id,
                sale_date=date(2026, 12, 9),
                quantity=4,
                unit_price=Decimal("1250.00"),
                status="completed",
            ),
        ]
    )
    db_session.flush()

    recalculate_product_fifo(db_session, int(prod_a.id))
    recalculate_product_fifo(db_session, int(prod_b.id))
    db_session.commit()

    overview = get_overview(db_session)
    assert overview.kpi.total_purchased_value == (
        overview.kpi.cogs + overview.kpi.inventory_value
    )

    # Also verify per-product conservation invariant
    for prod_summary in overview.by_product:
        prod_purchased = sum(
            (r.total_cost for r in overview.receipts if r.product_id == prod_summary.product_id),
            Decimal("0.00"),
        )
        assert prod_purchased == prod_summary.cogs + prod_summary.remaining_value
