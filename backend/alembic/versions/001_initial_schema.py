"""Initial EXPIM management analytics schema.

Revision ID: 001_initial_schema
Revises:
Create Date: 2026-12-22
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _pk_type() -> sa.types.TypeEngine:
    return sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    pk = _pk_type()

    op.create_table(
        "products",
        sa.Column("id", pk, sa.Identity(always=False), primary_key=True, autoincrement=True),
        sa.Column("sku", sa.String(64), nullable=False, unique=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("category", sa.String(128), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "marketplaces",
        sa.Column("id", pk, sa.Identity(always=False), primary_key=True, autoincrement=True),
        sa.Column("code", sa.String(32), nullable=False, unique=True),
        sa.Column("name", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "product_marketplace_listings",
        sa.Column("id", pk, sa.Identity(always=False), primary_key=True, autoincrement=True),
        sa.Column("product_id", pk, sa.ForeignKey("products.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("marketplace_id", pk, sa.ForeignKey("marketplaces.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("external_id", sa.String(128), nullable=False),
        sa.Column("external_sku", sa.String(128), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("marketplace_id", "external_id", name="uq_marketplace_external_id"),
    )
    op.create_index("idx_pml_product_id", "product_marketplace_listings", ["product_id"])

    op.create_table(
        "sync_batches",
        sa.Column("id", pk, sa.Identity(always=False), primary_key=True, autoincrement=True),
        sa.Column("marketplace_id", pk, sa.ForeignKey("marketplaces.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("source_type", sa.String(64), nullable=False),
        sa.Column("period_from", sa.Date(), nullable=False),
        sa.Column("period_to", sa.Date(), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="completed"),
        sa.Column("records_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("payload_hash", sa.String(64), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('running', 'completed', 'failed')", name="ck_sync_batches_status"),
        sa.CheckConstraint("records_count >= 0", name="ck_sync_batches_records_count"),
    )
    op.create_index(
        "idx_sync_batches_mp_period",
        "sync_batches",
        ["marketplace_id", "period_from", "period_to"],
    )

    op.create_table(
        "purchase_receipts",
        sa.Column("id", pk, sa.Identity(always=False), primary_key=True, autoincrement=True),
        sa.Column("product_id", pk, sa.ForeignKey("products.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("receipt_date", sa.Date(), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_cost", sa.Numeric(14, 2), nullable=False),
        sa.Column("supplier_note", sa.String(255), nullable=True),
        sa.Column("external_ref", sa.String(128), nullable=True, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("quantity > 0", name="ck_purchase_receipts_quantity"),
        sa.CheckConstraint("unit_cost >= 0", name="ck_purchase_receipts_unit_cost"),
    )
    op.create_index(
        "idx_receipts_product_date_id",
        "purchase_receipts",
        ["product_id", "receipt_date", "id"],
    )

    op.create_table(
        "sales",
        sa.Column("id", pk, sa.Identity(always=False), primary_key=True, autoincrement=True),
        sa.Column("marketplace_id", pk, sa.ForeignKey("marketplaces.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("product_id", pk, sa.ForeignKey("products.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("sale_date", sa.Date(), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_price", sa.Numeric(14, 2), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="completed"),
        sa.Column("external_order_id", sa.String(128), nullable=True),
        sa.Column("sync_batch_id", pk, sa.ForeignKey("sync_batches.id", ondelete="SET NULL"), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("quantity > 0", name="ck_sales_quantity"),
        sa.CheckConstraint("unit_price >= 0", name="ck_sales_unit_price"),
        sa.CheckConstraint("status IN ('completed', 'returned', 'cancelled')", name="ck_sales_status"),
        sa.CheckConstraint("version > 0", name="ck_sales_version"),
        sa.UniqueConstraint("marketplace_id", "external_order_id", name="uq_sales_mp_external_order"),
    )
    op.create_index(
        "idx_sales_product_date_id",
        "sales",
        ["product_id", "sale_date", "id"],
        postgresql_where=sa.text("status = 'completed'"),
        sqlite_where=sa.text("status = 'completed'"),
    )
    op.create_index(
        "idx_sales_date_mp_product",
        "sales",
        ["sale_date", "marketplace_id", "product_id"],
    )

    op.create_table(
        "expenses",
        sa.Column("id", pk, sa.Identity(always=False), primary_key=True, autoincrement=True),
        sa.Column("sale_id", pk, sa.ForeignKey("sales.id", ondelete="CASCADE"), nullable=True),
        sa.Column("marketplace_id", pk, sa.ForeignKey("marketplaces.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("product_id", pk, sa.ForeignKey("products.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("expense_date", sa.Date(), nullable=False),
        sa.Column("expense_type", sa.String(32), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("external_tx_id", sa.String(128), nullable=True),
        sa.Column("sync_batch_id", pk, sa.ForeignKey("sync_batches.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint(
            "expense_type IN ('commission', 'logistics', 'advertising', 'storage', 'penalty', 'other')",
            name="ck_expenses_type",
        ),
        sa.CheckConstraint("amount >= 0", name="ck_expenses_amount"),
        sa.UniqueConstraint("marketplace_id", "external_tx_id", name="uq_expenses_mp_external_tx"),
    )
    op.create_index("idx_expenses_sale_id", "expenses", ["sale_id"])
    op.create_index(
        "idx_expenses_date_mp_product",
        "expenses",
        ["expense_date", "marketplace_id", "product_id"],
    )

    op.create_table(
        "fifo_allocations",
        sa.Column("id", pk, sa.Identity(always=False), primary_key=True, autoincrement=True),
        sa.Column("sale_id", pk, sa.ForeignKey("sales.id", ondelete="CASCADE"), nullable=False),
        sa.Column("receipt_id", pk, sa.ForeignKey("purchase_receipts.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("product_id", pk, sa.ForeignKey("products.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_cost", sa.Numeric(14, 2), nullable=False),
        sa.Column("total_cost", sa.Numeric(14, 2), nullable=False),
        sa.Column("allocated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("quantity > 0", name="ck_fifo_quantity"),
        sa.CheckConstraint("unit_cost >= 0", name="ck_fifo_unit_cost"),
        sa.CheckConstraint("total_cost >= 0", name="ck_fifo_total_cost"),
        sa.UniqueConstraint("sale_id", "receipt_id", name="uq_fifo_sale_receipt"),
    )
    op.create_index("idx_fifo_sale_id", "fifo_allocations", ["sale_id"])
    op.create_index("idx_fifo_receipt_id", "fifo_allocations", ["receipt_id"])
    op.create_index("idx_fifo_product_id", "fifo_allocations", ["product_id"])


def downgrade() -> None:
    op.drop_table("fifo_allocations")
    op.drop_table("expenses")
    op.drop_table("sales")
    op.drop_table("purchase_receipts")
    op.drop_table("sync_batches")
    op.drop_table("product_marketplace_listings")
    op.drop_table("marketplaces")
    op.drop_table("products")
