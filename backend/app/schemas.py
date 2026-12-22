from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Optional

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer

from app.config import round_money

Money = Annotated[
    Decimal,
    PlainSerializer(lambda v: float(round_money(v)), return_type=float),
]


class HealthResponse(BaseModel):
    status: str
    db: str


class ProductListingMeta(BaseModel):
    marketplace_code: str
    external_id: str


class ProductMeta(BaseModel):
    id: int
    sku: str
    name: str
    listings: list[ProductListingMeta] = Field(default_factory=list)


class MarketplaceMeta(BaseModel):
    id: int
    code: str
    name: str


class MetaResponse(BaseModel):
    products: list[ProductMeta]
    marketplaces: list[MarketplaceMeta]


class PeriodInfo(BaseModel):
    date_from: Optional[date] = None
    date_to: Optional[date] = None
    inventory_as_of: date


class KpiSummary(BaseModel):
    revenue: Money
    cogs: Money
    gross_profit: Money
    expenses_total: Money
    commission_total: Money
    logistics_total: Money
    advertising_total: Money
    net_profit: Money
    margin_pct: Money
    inventory_value: Money
    inventory_units: int
    units_sold: int
    total_purchased_value: Money


class ProductAnalyticsItem(BaseModel):
    product_id: int
    sku: str
    product_name: str
    units_sold: int
    revenue: Money
    cogs: Money
    gross_profit: Money
    expenses_total: Money
    commission: Money
    logistics: Money
    advertising: Money
    net_profit: Money
    margin_pct: Money
    remaining_qty: int
    remaining_value: Money


class MarketplaceAnalyticsItem(BaseModel):
    marketplace_id: int
    marketplace_code: str
    marketplace_name: str
    sales_count: int
    units_sold: int
    revenue: Money
    cogs: Money
    expenses_total: Money
    commission: Money
    logistics: Money
    advertising: Money
    net_profit: Money
    margin_pct: Money


class InventoryLotItem(BaseModel):
    receipt_id: int
    receipt_date: date
    product_id: int
    product_name: str
    initial_qty: int
    allocated_qty: int
    remaining_qty: int
    unit_cost: Money
    remaining_value: Money


class ReceiptItem(BaseModel):
    id: int
    receipt_date: date
    product_id: int
    product_name: str
    quantity: int
    unit_cost: Money
    total_cost: Money
    allocated_qty: int
    remaining_qty: int
    supplier_note: Optional[str] = None


class SaleItem(BaseModel):
    id: int
    sale_date: date
    marketplace_id: int
    marketplace_name: str
    product_id: int
    product_name: str
    quantity: int
    unit_price: Money
    revenue: Money
    cogs: Money
    commission: Money
    logistics: Money
    advertising: Money
    expenses_total: Money
    net_profit: Money
    margin_pct: Money


class AnalyticsOverviewResponse(BaseModel):
    period: PeriodInfo
    kpi: KpiSummary
    by_product: list[ProductAnalyticsItem]
    by_marketplace: list[MarketplaceAnalyticsItem]
    inventory_lots: list[InventoryLotItem]
    receipts: list[ReceiptItem]
    sales: list[SaleItem]


class SaleAllocationItem(BaseModel):
    allocation_id: int
    receipt_id: int
    receipt_date: date
    quantity: int
    unit_cost: Money
    total_cost: Money


class SaleExpenseItem(BaseModel):
    id: int
    expense_type: str
    amount: Money


class SaleFormulaSummary(BaseModel):
    revenue: Money
    cogs: Money
    expenses_total: Money
    net_profit: Money
    margin_pct: Money


class SaleDrilldownResponse(BaseModel):
    sale: SaleItem
    allocations: list[SaleAllocationItem]
    expenses: list[SaleExpenseItem]
    formula: SaleFormulaSummary


class InsightItem(BaseModel):
    severity: str
    category: str
    title: str
    detail: str
    metric_value: str


class InsightsResponse(BaseModel):
    mode: str
    generated_at: datetime
    summary: str
    items: list[InsightItem]


class CreateReceiptRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    receipt_date: date
    product_id: int = Field(..., gt=0)
    quantity: int = Field(..., gt=0)
    unit_cost: Decimal = Field(..., ge=Decimal("0"))
    supplier_note: Optional[str] = Field(default=None, max_length=255)


class CreateSaleRequest(BaseModel):
    sale_date: date
    marketplace_id: int = Field(..., gt=0)
    product_id: int = Field(..., gt=0)
    quantity: int = Field(..., gt=0)
    unit_price: Decimal = Field(..., ge=Decimal("0"))
    commission: Decimal = Field(default=Decimal("0"), ge=Decimal("0"))
    logistics: Decimal = Field(default=Decimal("0"), ge=Decimal("0"))
    advertising: Decimal = Field(default=Decimal("0"), ge=Decimal("0"))


class DemoResetResponse(BaseModel):
    status: str
    message: str
    seeded_products: int
    seeded_receipts: int
    seeded_sales: int
