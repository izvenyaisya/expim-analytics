from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.config import round_money, to_decimal
from app.models import FifoAllocation, Product, PurchaseReceipt, Sale


class InsufficientStockError(Exception):
    """Raised when chronological FIFO allocation cannot cover a sale's quantity."""

    def __init__(
        self,
        *,
        product_id: int,
        product_name: str,
        sale_date: date,
        requested_qty: int,
        available_qty: int,
        shortage_qty: int,
    ) -> None:
        self.product_id = product_id
        self.product_name = product_name
        self.sale_date = sale_date
        self.requested_qty = requested_qty
        self.available_qty = available_qty
        self.shortage_qty = shortage_qty
        self.message = (
            f"Недостаточно остатков для товара «{product_name}» на дату {sale_date.isoformat()}: "
            f"требуется {requested_qty} шт., доступно {available_qty} шт. "
            f"(дефицит {shortage_qty} шт.)."
        )
        super().__init__(self.message)

    def to_dict(self) -> dict[str, Any]:
        return {
            "error": "insufficient_stock",
            "message": self.message,
            "product_id": self.product_id,
            "product_name": self.product_name,
            "sale_date": self.sale_date.isoformat(),
            "requested_qty": self.requested_qty,
            "available_qty": self.available_qty,
            "shortage_qty": self.shortage_qty,
        }


def acquire_product_lock(db: Session, product_id: int) -> None:
    """Serialize FIFO writes and rebuilds per product on PostgreSQL using a transactional advisory lock."""
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(:pid)"), {"pid": int(product_id)})


def recalculate_product_fifo(db: Session, product_id: int) -> list[FifoAllocation]:
    """
    Deterministically rebuild all FIFO allocations for a single product across its full timeline.

    Guarantees:
    - Receipts are consumed in strict (receipt_date ASC, id ASC) order.
    - Completed sales are processed in strict (sale_date ASC, id ASC) order.
    - A sale can ONLY consume receipts with receipt_date <= sale_date.
    - Raises InsufficientStockError before modifying fifo_allocations if any sale lacks stock.
    - Enforces exact Decimal arithmetic (ROUND_HALF_UP to 0.01).
    """
    acquire_product_lock(db, product_id)

    product = db.get(Product, product_id)
    if product is None:
        return []

    receipts = list(
        db.scalars(
            select(PurchaseReceipt)
            .where(PurchaseReceipt.product_id == product_id)
            .order_by(PurchaseReceipt.receipt_date.asc(), PurchaseReceipt.id.asc())
        ).all()
    )

    sales = list(
        db.scalars(
            select(Sale)
            .where(Sale.product_id == product_id, Sale.status == "completed")
            .order_by(Sale.sale_date.asc(), Sale.id.asc())
        ).all()
    )

    lot_slots: list[dict[str, Any]] = [
        {"receipt": r, "remaining": int(r.quantity)} for r in receipts
    ]
    new_allocations: list[FifoAllocation] = []

    for sale in sales:
        eligible_lots = [
            slot
            for slot in lot_slots
            if slot["receipt"].receipt_date <= sale.sale_date and slot["remaining"] > 0
        ]
        available_qty = sum(slot["remaining"] for slot in eligible_lots)

        if available_qty < sale.quantity:
            raise InsufficientStockError(
                product_id=product_id,
                product_name=product.name,
                sale_date=sale.sale_date,
                requested_qty=int(sale.quantity),
                available_qty=int(available_qty),
                shortage_qty=int(sale.quantity) - int(available_qty),
            )

        remaining_to_allocate = int(sale.quantity)
        for slot in eligible_lots:
            if remaining_to_allocate == 0:
                break
            take = min(slot["remaining"], remaining_to_allocate)
            if take <= 0:
                continue

            slot["remaining"] -= take
            remaining_to_allocate -= take

            unit_cost = round_money(to_decimal(slot["receipt"].unit_cost))
            total_cost = round_money(Decimal(take) * unit_cost)

            new_allocations.append(
                FifoAllocation(
                    sale_id=sale.id,
                    receipt_id=slot["receipt"].id,
                    product_id=product_id,
                    quantity=take,
                    unit_cost=unit_cost,
                    total_cost=total_cost,
                )
            )

    db.execute(delete(FifoAllocation).where(FifoAllocation.product_id == product_id))
    db.flush()

    if new_allocations:
        db.add_all(new_allocations)
        db.flush()

    return new_allocations


def recalculate_all_fifo(db: Session) -> None:
    """Rebuild FIFO allocations for all products in deterministic ID order."""
    product_ids = list(
        db.scalars(select(Product.id).order_by(Product.id.asc())).all()
    )
    for pid in product_ids:
        recalculate_product_fifo(db, int(pid))
