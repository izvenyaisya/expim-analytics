from datetime import date
from decimal import Decimal

from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.models import (
    Expense,
    FifoAllocation,
    Marketplace,
    Product,
    ProductMarketplaceListing,
    PurchaseReceipt,
    Sale,
    SyncBatch,
)
from app.services.fifo_engine import recalculate_all_fifo


def _reset_tables(db: Session) -> None:
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        db.execute(
            text(
                "TRUNCATE TABLE "
                "fifo_allocations, expenses, sales, purchase_receipts, "
                "sync_batches, product_marketplace_listings, products, marketplaces "
                "RESTART IDENTITY CASCADE"
            )
        )
    else:
        db.execute(delete(FifoAllocation))
        db.execute(delete(Expense))
        db.execute(delete(Sale))
        db.execute(delete(PurchaseReceipt))
        db.execute(delete(SyncBatch))
        db.execute(delete(ProductMarketplaceListing))
        db.execute(delete(Product))
        db.execute(delete(Marketplace))
    db.flush()


def seed_demo_data(db: Session, *, force_reset: bool = False) -> dict[str, int]:
    """
    Idempotently seed the exact EXPIM assignment dataset (2026-12-01..2026-12-07)
    and compute deterministic FIFO allocations.
    """
    existing_products = db.scalar(select(func.count(Product.id))) or 0
    if existing_products > 0 and not force_reset:
        return {
            "seeded_products": int(existing_products),
            "seeded_receipts": int(db.scalar(select(func.count(PurchaseReceipt.id))) or 0),
            "seeded_sales": int(db.scalar(select(func.count(Sale.id))) or 0),
        }

    if force_reset:
        _reset_tables(db)

    # 1. Marketplaces
    ozon = Marketplace(code="ozon", name="Ozon")
    wb = Marketplace(code="wb", name="WB")
    db.add_all([ozon, wb])
    db.flush()

    # 2. Products
    prod_a = Product(sku="SKU-A", name="Товар А", category="Основной ассортимент")
    prod_b = Product(sku="SKU-B", name="Товар Б", category="Основной ассортимент")
    db.add_all([prod_a, prod_b])
    db.flush()

    # 3. Marketplace external SKU listings
    listings = [
        ProductMarketplaceListing(
            product_id=prod_a.id, marketplace_id=ozon.id, external_id="OZ-100451", external_sku="SKU-A-OZ"
        ),
        ProductMarketplaceListing(
            product_id=prod_a.id, marketplace_id=wb.id, external_id="WB-8841201", external_sku="SKU-A-WB"
        ),
        ProductMarketplaceListing(
            product_id=prod_b.id, marketplace_id=ozon.id, external_id="OZ-100992", external_sku="SKU-B-OZ"
        ),
        ProductMarketplaceListing(
            product_id=prod_b.id, marketplace_id=wb.id, external_id="WB-8841590", external_sku="SKU-B-WB"
        ),
    ]
    db.add_all(listings)

    # 4. Purchase receipts (FIFO lots)
    receipts = [
        PurchaseReceipt(
            product_id=prod_a.id,
            receipt_date=date(2026, 12, 1),
            quantity=1,
            unit_cost=Decimal("800.00"),
            supplier_note="Партия #1 (закупка 01.12)",
            external_ref="DEMO-REC-001",
        ),
        PurchaseReceipt(
            product_id=prod_a.id,
            receipt_date=date(2026, 12, 3),
            quantity=3,
            unit_cost=Decimal("1000.00"),
            supplier_note="Партия #2 (закупка 03.12)",
            external_ref="DEMO-REC-002",
        ),
        PurchaseReceipt(
            product_id=prod_b.id,
            receipt_date=date(2026, 12, 4),
            quantity=5,
            unit_cost=Decimal("600.00"),
            supplier_note="Партия #3 (закупка 04.12)",
            external_ref="DEMO-REC-003",
        ),
    ]
    db.add_all(receipts)
    db.flush()

    # 5. Sales + linked marketplace expenses
    sale_1 = Sale(
        marketplace_id=ozon.id,
        product_id=prod_a.id,
        sale_date=date(2026, 12, 5),
        quantity=2,
        unit_price=Decimal("1500.00"),
        status="completed",
        external_order_id="OZ-ORD-20261205-01",
    )
    sale_2 = Sale(
        marketplace_id=wb.id,
        product_id=prod_a.id,
        sale_date=date(2026, 12, 6),
        quantity=1,
        unit_price=Decimal("1500.00"),
        status="completed",
        external_order_id="WB-ORD-20261206-01",
    )
    sale_3 = Sale(
        marketplace_id=ozon.id,
        product_id=prod_b.id,
        sale_date=date(2026, 12, 7),
        quantity=2,
        unit_price=Decimal("1200.00"),
        status="completed",
        external_order_id="OZ-ORD-20261207-01",
    )
    db.add_all([sale_1, sale_2, sale_3])
    db.flush()

    expenses = [
        # Sale 1 (Ozon, Товар А, 2026-12-05): 300 + 100 + 150 = 550
        Expense(
            sale_id=sale_1.id, marketplace_id=ozon.id, product_id=prod_a.id,
            expense_date=sale_1.sale_date, expense_type="commission", amount=Decimal("300.00"),
            external_tx_id="OZ-TX-1-COMM",
        ),
        Expense(
            sale_id=sale_1.id, marketplace_id=ozon.id, product_id=prod_a.id,
            expense_date=sale_1.sale_date, expense_type="logistics", amount=Decimal("100.00"),
            external_tx_id="OZ-TX-1-LOG",
        ),
        Expense(
            sale_id=sale_1.id, marketplace_id=ozon.id, product_id=prod_a.id,
            expense_date=sale_1.sale_date, expense_type="advertising", amount=Decimal("150.00"),
            external_tx_id="OZ-TX-1-ADV",
        ),
        # Sale 2 (WB, Товар А, 2026-12-06): 150 + 50 + 100 = 300
        Expense(
            sale_id=sale_2.id, marketplace_id=wb.id, product_id=prod_a.id,
            expense_date=sale_2.sale_date, expense_type="commission", amount=Decimal("150.00"),
            external_tx_id="WB-TX-2-COMM",
        ),
        Expense(
            sale_id=sale_2.id, marketplace_id=wb.id, product_id=prod_a.id,
            expense_date=sale_2.sale_date, expense_type="logistics", amount=Decimal("50.00"),
            external_tx_id="WB-TX-2-LOG",
        ),
        Expense(
            sale_id=sale_2.id, marketplace_id=wb.id, product_id=prod_a.id,
            expense_date=sale_2.sale_date, expense_type="advertising", amount=Decimal("100.00"),
            external_tx_id="WB-TX-2-ADV",
        ),
        # Sale 3 (Ozon, Товар Б, 2026-12-07): 240 + 120 + 80 = 440
        Expense(
            sale_id=sale_3.id, marketplace_id=ozon.id, product_id=prod_b.id,
            expense_date=sale_3.sale_date, expense_type="commission", amount=Decimal("240.00"),
            external_tx_id="OZ-TX-3-COMM",
        ),
        Expense(
            sale_id=sale_3.id, marketplace_id=ozon.id, product_id=prod_b.id,
            expense_date=sale_3.sale_date, expense_type="logistics", amount=Decimal("120.00"),
            external_tx_id="OZ-TX-3-LOG",
        ),
        Expense(
            sale_id=sale_3.id, marketplace_id=ozon.id, product_id=prod_b.id,
            expense_date=sale_3.sale_date, expense_type="advertising", amount=Decimal("80.00"),
            external_tx_id="OZ-TX-3-ADV",
        ),
    ]
    db.add_all(expenses)
    db.flush()

    recalculate_all_fifo(db)
    db.commit()

    return {
        "seeded_products": 2,
        "seeded_receipts": 3,
        "seeded_sales": 3,
    }
