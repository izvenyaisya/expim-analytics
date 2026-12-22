from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    func,
    text,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

BigIntPK = BigInteger().with_variant(Integer, "sqlite")


class Product(Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=False), primary_key=True, autoincrement=True)
    sku: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=true())
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    listings: Mapped[list["ProductMarketplaceListing"]] = relationship(
        back_populates="product", lazy="selectin"
    )
    receipts: Mapped[list["PurchaseReceipt"]] = relationship(back_populates="product")
    sales: Mapped[list["Sale"]] = relationship(back_populates="product")


class Marketplace(Base):
    __tablename__ = "marketplaces"

    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=False), primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    listings: Mapped[list["ProductMarketplaceListing"]] = relationship(back_populates="marketplace")
    sales: Mapped[list["Sale"]] = relationship(back_populates="marketplace")


class ProductMarketplaceListing(Base):
    __tablename__ = "product_marketplace_listings"
    __table_args__ = (
        UniqueConstraint("marketplace_id", "external_id", name="uq_marketplace_external_id"),
        Index("idx_pml_product_id", "product_id"),
    )

    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=False), primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        BigIntPK, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False
    )
    marketplace_id: Mapped[int] = mapped_column(
        BigIntPK, ForeignKey("marketplaces.id", ondelete="RESTRICT"), nullable=False
    )
    external_id: Mapped[str] = mapped_column(String(128), nullable=False)
    external_sku: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=true())
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    product: Mapped["Product"] = relationship(back_populates="listings")
    marketplace: Mapped["Marketplace"] = relationship(back_populates="listings", lazy="selectin")


class SyncBatch(Base):
    __tablename__ = "sync_batches"
    __table_args__ = (
        CheckConstraint("status IN ('running', 'completed', 'failed')", name="ck_sync_batches_status"),
        CheckConstraint("records_count >= 0", name="ck_sync_batches_records_count"),
        Index("idx_sync_batches_mp_period", "marketplace_id", "period_from", "period_to"),
    )

    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=False), primary_key=True, autoincrement=True)
    marketplace_id: Mapped[int] = mapped_column(
        BigIntPK, ForeignKey("marketplaces.id", ondelete="RESTRICT"), nullable=False
    )
    source_type: Mapped[str] = mapped_column(String(64), nullable=False)
    period_from: Mapped[date] = mapped_column(Date, nullable=False)
    period_to: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="completed", server_default="completed")
    records_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    payload_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class PurchaseReceipt(Base):
    __tablename__ = "purchase_receipts"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_purchase_receipts_quantity"),
        CheckConstraint("unit_cost >= 0", name="ck_purchase_receipts_unit_cost"),
        Index("idx_receipts_product_date_id", "product_id", "receipt_date", "id"),
    )

    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=False), primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        BigIntPK, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False
    )
    receipt_date: Mapped[date] = mapped_column(Date, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(14, 2, asdecimal=True), nullable=False)
    supplier_note: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    external_ref: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, unique=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    product: Mapped["Product"] = relationship(back_populates="receipts")
    allocations: Mapped[list["FifoAllocation"]] = relationship(back_populates="receipt")


class Sale(Base):
    __tablename__ = "sales"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_sales_quantity"),
        CheckConstraint("unit_price >= 0", name="ck_sales_unit_price"),
        CheckConstraint("status IN ('completed', 'returned', 'cancelled')", name="ck_sales_status"),
        CheckConstraint("version > 0", name="ck_sales_version"),
        UniqueConstraint("marketplace_id", "external_order_id", name="uq_sales_mp_external_order"),
        Index(
            "idx_sales_product_date_id",
            "product_id",
            "sale_date",
            "id",
            postgresql_where=text("status = 'completed'"),
            sqlite_where=text("status = 'completed'"),
        ),
        Index("idx_sales_date_mp_product", "sale_date", "marketplace_id", "product_id"),
    )

    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=False), primary_key=True, autoincrement=True)
    marketplace_id: Mapped[int] = mapped_column(
        BigIntPK, ForeignKey("marketplaces.id", ondelete="RESTRICT"), nullable=False
    )
    product_id: Mapped[int] = mapped_column(
        BigIntPK, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False
    )
    sale_date: Mapped[date] = mapped_column(Date, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(14, 2, asdecimal=True), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="completed", server_default="completed")
    external_order_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    sync_batch_id: Mapped[Optional[int]] = mapped_column(
        BigIntPK, ForeignKey("sync_batches.id", ondelete="SET NULL"), nullable=True
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    marketplace: Mapped["Marketplace"] = relationship(back_populates="sales")
    product: Mapped["Product"] = relationship(back_populates="sales")
    expenses: Mapped[list["Expense"]] = relationship(
        back_populates="sale", cascade="all, delete-orphan"
    )
    allocations: Mapped[list["FifoAllocation"]] = relationship(
        back_populates="sale", cascade="all, delete-orphan"
    )


class Expense(Base):
    __tablename__ = "expenses"
    __table_args__ = (
        CheckConstraint(
            "expense_type IN ('commission', 'logistics', 'advertising', 'storage', 'penalty', 'other')",
            name="ck_expenses_type",
        ),
        CheckConstraint("amount >= 0", name="ck_expenses_amount"),
        UniqueConstraint("marketplace_id", "external_tx_id", name="uq_expenses_mp_external_tx"),
        Index("idx_expenses_sale_id", "sale_id"),
        Index("idx_expenses_date_mp_product", "expense_date", "marketplace_id", "product_id"),
    )

    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=False), primary_key=True, autoincrement=True)
    sale_id: Mapped[Optional[int]] = mapped_column(
        BigIntPK, ForeignKey("sales.id", ondelete="CASCADE"), nullable=True
    )
    marketplace_id: Mapped[int] = mapped_column(
        BigIntPK, ForeignKey("marketplaces.id", ondelete="RESTRICT"), nullable=False
    )
    product_id: Mapped[Optional[int]] = mapped_column(
        BigIntPK, ForeignKey("products.id", ondelete="RESTRICT"), nullable=True
    )
    expense_date: Mapped[date] = mapped_column(Date, nullable=False)
    expense_type: Mapped[str] = mapped_column(String(32), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2, asdecimal=True), nullable=False)
    external_tx_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    sync_batch_id: Mapped[Optional[int]] = mapped_column(
        BigIntPK, ForeignKey("sync_batches.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    sale: Mapped[Optional["Sale"]] = relationship(back_populates="expenses")


class FifoAllocation(Base):
    __tablename__ = "fifo_allocations"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_fifo_quantity"),
        CheckConstraint("unit_cost >= 0", name="ck_fifo_unit_cost"),
        CheckConstraint("total_cost >= 0", name="ck_fifo_total_cost"),
        UniqueConstraint("sale_id", "receipt_id", name="uq_fifo_sale_receipt"),
        Index("idx_fifo_sale_id", "sale_id"),
        Index("idx_fifo_receipt_id", "receipt_id"),
        Index("idx_fifo_product_id", "product_id"),
    )

    id: Mapped[int] = mapped_column(BigIntPK, Identity(always=False), primary_key=True, autoincrement=True)
    sale_id: Mapped[int] = mapped_column(
        BigIntPK, ForeignKey("sales.id", ondelete="CASCADE"), nullable=False
    )
    receipt_id: Mapped[int] = mapped_column(
        BigIntPK, ForeignKey("purchase_receipts.id", ondelete="RESTRICT"), nullable=False
    )
    product_id: Mapped[int] = mapped_column(
        BigIntPK, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False
    )
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(14, 2, asdecimal=True), nullable=False)
    total_cost: Mapped[Decimal] = mapped_column(Numeric(14, 2, asdecimal=True), nullable=False)
    allocated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    sale: Mapped["Sale"] = relationship(back_populates="allocations")
    receipt: Mapped["PurchaseReceipt"] = relationship(back_populates="allocations")
