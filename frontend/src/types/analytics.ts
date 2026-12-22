export interface MarketplaceListing {
  marketplace_code: string;
  external_id: string;
}

export interface ProductMeta {
  id: number;
  sku: string;
  name: string;
  listings: MarketplaceListing[];
}

export interface MarketplaceMeta {
  id: number;
  code: string;
  name: string;
}

export interface MetaResponse {
  products: ProductMeta[];
  marketplaces: MarketplaceMeta[];
}

export interface PeriodInfo {
  date_from: string | null;
  date_to: string | null;
  inventory_as_of: string | null;
}

export interface KpiMetrics {
  revenue: number;
  cogs: number;
  gross_profit: number;
  expenses_total: number;
  commission_total: number;
  logistics_total: number;
  advertising_total: number;
  net_profit: number;
  margin_pct: number;
  inventory_value: number;
  inventory_units: number;
  units_sold: number;
  total_purchased_value: number;
}

export interface ProductAnalyticsRow {
  product_id: number;
  sku: string;
  product_name: string;
  units_sold: number;
  revenue: number;
  cogs: number;
  gross_profit: number;
  expenses_total: number;
  commission: number;
  logistics: number;
  advertising: number;
  net_profit: number;
  margin_pct: number;
  remaining_qty: number;
  remaining_value: number;
}

export interface MarketplaceAnalyticsRow {
  marketplace_id: number;
  marketplace_code: string;
  marketplace_name: string;
  sales_count: number;
  units_sold: number;
  revenue: number;
  cogs: number;
  expenses_total: number;
  commission: number;
  logistics: number;
  advertising: number;
  net_profit: number;
  margin_pct: number;
}

export interface InventoryLot {
  receipt_id: number;
  receipt_date: string;
  product_id: number;
  product_name: string;
  initial_qty: number;
  allocated_qty: number;
  remaining_qty: number;
  unit_cost: number;
  remaining_value: number;
}

export interface ReceiptRow {
  id: number;
  receipt_date: string;
  product_id: number;
  product_name: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  allocated_qty: number;
  remaining_qty: number;
  supplier_note: string | null;
}

export interface SaleRow {
  id: number;
  sale_date: string;
  marketplace_id: number;
  marketplace_name: string;
  product_id: number;
  product_name: string;
  quantity: number;
  unit_price: number;
  revenue: number;
  cogs: number;
  commission: number;
  logistics: number;
  advertising: number;
  expenses_total: number;
  net_profit: number;
  margin_pct: number;
}

export interface OverviewResponse {
  period: PeriodInfo;
  kpi: KpiMetrics;
  by_product: ProductAnalyticsRow[];
  by_marketplace: MarketplaceAnalyticsRow[];
  inventory_lots: InventoryLot[];
  receipts: ReceiptRow[];
  sales: SaleRow[];
}

export interface FifoAllocationDetail {
  allocation_id: number;
  receipt_id: number;
  receipt_date: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
}

export interface SaleExpenseDetail {
  id: number;
  expense_type: string;
  amount: number;
}

export interface SaleFormula {
  revenue: number;
  cogs: number;
  expenses_total: number;
  net_profit: number;
  margin_pct: number;
}

export interface SaleDrilldownResponse {
  sale: SaleRow;
  allocations: FifoAllocationDetail[];
  expenses: SaleExpenseDetail[];
  formula: SaleFormula;
}

export interface InsightItem {
  severity: 'critical' | 'warning' | 'positive' | 'info' | string;
  category: string;
  title: string;
  detail: string;
  metric_value?: string | null;
}

export interface InsightsResponse {
  mode: string;
  generated_at: string;
  summary: string;
  items: InsightItem[];
}

export interface CreateReceiptPayload {
  receipt_date: string;
  product_id: number;
  quantity: number;
  unit_cost: number;
  supplier_note?: string;
}

export interface CreateSalePayload {
  sale_date: string;
  marketplace_id: number;
  product_id: number;
  quantity: number;
  unit_price: number;
  commission: number;
  logistics: number;
  advertising: number;
}

export interface AnalyticsFilters {
  date_from: string;
  date_to: string;
  product_id: number | null;
  marketplace_id: number | null;
}
