import { Archive, Building2, Package } from 'lucide-react';
import type {
  InventoryLot,
  MarketplaceAnalyticsRow,
  ProductAnalyticsRow,
  ProductMeta,
} from '../types/analytics';
import {
  formatDateRu,
  formatNumber,
  formatPct,
  formatRub,
  getMarginBadgeClasses,
  getMarketplaceBadgeClasses,
} from '../utils/format';

interface BreakdownTablesProps {
  byProduct: ProductAnalyticsRow[];
  byMarketplace: MarketplaceAnalyticsRow[];
  inventoryLots: InventoryLot[];
  productsMeta: ProductMeta[];
  inventoryAsOf: string | null;
  marketplaceFiltered?: boolean;
}

export function BreakdownTables({
  byProduct,
  byMarketplace,
  inventoryLots,
  productsMeta,
  inventoryAsOf,
  marketplaceFiltered = false,
}: BreakdownTablesProps) {
  const metaByProductId = new Map<number, ProductMeta>(
    productsMeta.map((p) => [p.id, p])
  );

  const productTotals = byProduct.reduce(
    (acc, row) => ({
      units_sold: acc.units_sold + row.units_sold,
      revenue: acc.revenue + row.revenue,
      cogs: acc.cogs + row.cogs,
      expenses_total: acc.expenses_total + row.expenses_total,
      net_profit: acc.net_profit + row.net_profit,
      remaining_qty: acc.remaining_qty + row.remaining_qty,
      remaining_value: acc.remaining_value + row.remaining_value,
    }),
    {
      units_sold: 0,
      revenue: 0,
      cogs: 0,
      expenses_total: 0,
      net_profit: 0,
      remaining_qty: 0,
      remaining_value: 0,
    }
  );
  const productTotalMargin =
    productTotals.revenue > 0
      ? (productTotals.net_profit / productTotals.revenue) * 100
      : 0;

  const inventoryTotals = inventoryLots.reduce(
    (acc, lot) => ({
      initial_qty: acc.initial_qty + lot.initial_qty,
      allocated_qty: acc.allocated_qty + lot.allocated_qty,
      remaining_qty: acc.remaining_qty + lot.remaining_qty,
      remaining_value: acc.remaining_value + lot.remaining_value,
    }),
    { initial_qty: 0, allocated_qty: 0, remaining_qty: 0, remaining_value: 0 }
  );

  return (
    <section
      aria-label="Детализация прибыльности и остатков"
      className="space-y-4"
    >
      {/* 1. Product Profitability Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Package className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Эффективность по товарам
              </h2>
              <p className="text-xs text-slate-500">
                Юнит-экономика SKU с учётом FIFO-себестоимости, расходов площадок и остатков
              </p>
            </div>
          </div>
          <span className="tabular-nums text-xs font-medium text-slate-400">
            {byProduct.length} SKU
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Товар / SKU / IDs МП</th>
                <th className="px-3 py-3 text-right">Продано</th>
                <th className="px-3 py-3 text-right">Выручка</th>
                <th className="px-3 py-3 text-right">COGS FIFO</th>
                <th className="px-3 py-3 text-right">Расходы МП</th>
                <th className="px-3 py-3 text-right">Чистая прибыль</th>
                <th className="px-3 py-3 text-right">Маржа</th>
                <th className="px-5 py-3 text-right">Остаток (деньги)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {byProduct.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-8 text-center text-sm text-slate-400"
                  >
                    Нет данных по товарам за выбранный период
                  </td>
                </tr>
              ) : (
                byProduct.map((row) => {
                  const meta = metaByProductId.get(row.product_id);
                  const listingsTitle = meta?.listings
                    .map((l) => `${l.marketplace_code.toUpperCase()}: ${l.external_id}`)
                    .join(' | ');
                  return (
                    <tr
                      key={row.product_id}
                      className="transition hover:bg-slate-50/80"
                    >
                      <td className="px-5 py-3.5" title={listingsTitle}>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {row.product_name}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                            {row.sku}
                          </span>
                        </div>
                        {meta && meta.listings.length > 0 && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {meta.listings.map((listing) => (
                              <span
                                key={`${listing.marketplace_code}-${listing.external_id}`}
                                className="inline-flex items-center rounded bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 ring-1 ring-inset ring-slate-200/80"
                              >
                                {listing.marketplace_code.toUpperCase()}:{' '}
                                {listing.external_id}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="tabular-nums px-3 py-3.5 text-right font-medium text-slate-700">
                        {formatNumber(row.units_sold)} шт
                      </td>
                      <td className="tabular-nums px-3 py-3.5 text-right font-semibold text-slate-900">
                        {formatRub(row.revenue)}
                      </td>
                      <td className="tabular-nums px-3 py-3.5 text-right text-slate-600">
                        {formatRub(row.cogs)}
                      </td>
                      <td
                        className="tabular-nums px-3 py-3.5 text-right text-slate-600"
                        title={`Комиссия: ${formatRub(row.commission)} | Логистика: ${formatRub(
                          row.logistics
                        )} | Реклама: ${formatRub(row.advertising)}`}
                      >
                        <div>{formatRub(row.expenses_total)}</div>
                        <div className="text-[10px] text-slate-400">
                          {formatRub(row.commission)} / {formatRub(row.logistics)} /{' '}
                          {formatRub(row.advertising)}
                        </div>
                      </td>
                      <td
                        className={`tabular-nums px-3 py-3.5 text-right font-bold ${
                          row.net_profit < 0 ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {formatRub(row.net_profit)}
                      </td>
                      <td className="px-3 py-3.5 text-right">
                        <span
                          className={`tabular-nums inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${getMarginBadgeClasses(
                            row.margin_pct
                          )}`}
                        >
                          {formatPct(row.margin_pct)}
                        </span>
                      </td>
                      <td className="tabular-nums px-5 py-3.5 text-right">
                        <div className="font-semibold text-slate-900">
                          {formatRub(row.remaining_value)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatNumber(row.remaining_qty)} шт на складе
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {byProduct.length > 0 && (
              <tfoot className="bg-slate-50/90 font-semibold text-slate-900">
                <tr>
                  <td className="px-5 py-3 text-xs uppercase tracking-wide text-slate-600">
                    Итого по товарам
                  </td>
                  <td className="tabular-nums px-3 py-3 text-right">
                    {formatNumber(productTotals.units_sold)} шт
                  </td>
                  <td className="tabular-nums px-3 py-3 text-right">
                    {formatRub(productTotals.revenue)}
                  </td>
                  <td className="tabular-nums px-3 py-3 text-right">
                    {formatRub(productTotals.cogs)}
                  </td>
                  <td className="tabular-nums px-3 py-3 text-right">
                    {formatRub(productTotals.expenses_total)}
                  </td>
                  <td
                    className={`tabular-nums px-3 py-3 text-right ${
                      productTotals.net_profit < 0 ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  >
                    {formatRub(productTotals.net_profit)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <span
                      className={`tabular-nums inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${getMarginBadgeClasses(
                        productTotalMargin
                      )}`}
                    >
                      {formatPct(productTotalMargin)}
                    </span>
                  </td>
                  <td className="tabular-nums px-5 py-3 text-right">
                    {formatRub(productTotals.remaining_value)}{' '}
                    <span className="font-normal text-slate-500">
                      ({formatNumber(productTotals.remaining_qty)} шт)
                    </span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* 2. Marketplace Comparison & 3. Inventory Lots FIFO */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Marketplace Comparison */}
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-sm xl:col-span-6">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <Building2 className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Сравнение маркетплейсов
                </h2>
                <p className="text-xs text-slate-500">
                  Эффективность продаж и структура удержаний Ozon и WB
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Площадка</th>
                  <th className="px-2.5 py-2.5 text-right">Прод. / Шт</th>
                  <th className="px-2.5 py-2.5 text-right">Выручка</th>
                  <th className="px-2.5 py-2.5 text-right">COGS</th>
                  <th className="px-2.5 py-2.5 text-right">Расходы (К/Л/Р)</th>
                  <th className="px-2.5 py-2.5 text-right">Прибыль</th>
                  <th className="px-4 py-2.5 text-right">Маржа</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byMarketplace.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-sm text-slate-400"
                    >
                      Нет продаж по маркетплейсам
                    </td>
                  </tr>
                ) : (
                  byMarketplace.map((mp) => (
                    <tr
                      key={mp.marketplace_id}
                      className="transition hover:bg-slate-50/80"
                    >
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ${getMarketplaceBadgeClasses(
                            mp.marketplace_name
                          )}`}
                        >
                          {mp.marketplace_name}
                        </span>
                      </td>
                      <td className="tabular-nums px-2.5 py-3 text-right text-slate-600">
                        {mp.sales_count} / {mp.units_sold} шт
                      </td>
                      <td className="tabular-nums px-2.5 py-3 text-right font-semibold text-slate-900">
                        {formatRub(mp.revenue)}
                      </td>
                      <td className="tabular-nums px-2.5 py-3 text-right text-slate-600">
                        {formatRub(mp.cogs)}
                      </td>
                      <td className="tabular-nums px-2.5 py-3 text-right text-slate-600">
                        <div className="font-medium text-slate-800">
                          {formatRub(mp.expenses_total)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatRub(mp.commission)} / {formatRub(mp.logistics)} /{' '}
                          {formatRub(mp.advertising)}
                        </div>
                      </td>
                      <td
                        className={`tabular-nums px-2.5 py-3 text-right font-bold ${
                          mp.net_profit < 0 ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {formatRub(mp.net_profit)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span
                          className={`tabular-nums inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${getMarginBadgeClasses(
                            mp.margin_pct
                          )}`}
                        >
                          {formatPct(mp.margin_pct)}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Open Inventory Lots (FIFO) */}
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-sm xl:col-span-6">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                <Archive className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Остатки на складе (партии FIFO)
                </h2>
                <p className="text-xs text-slate-500">
                  Замороженные деньги по открытым партиям на {formatDateRu(inventoryAsOf)}
                  {marketplaceFiltered ? ' • общий склад (все площадки)' : ''}
                </p>
              </div>
            </div>
            <span className="tabular-nums rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
              {formatRub(inventoryTotals.remaining_value)}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Дата партии</th>
                  <th className="px-2.5 py-2.5">Товар</th>
                  <th className="px-2.5 py-2.5 text-right">Нач.</th>
                  <th className="px-2.5 py-2.5 text-right">Списано</th>
                  <th className="px-2.5 py-2.5 text-right">Остаток</th>
                  <th className="px-2.5 py-2.5 text-right">Цена зак.</th>
                  <th className="px-4 py-2.5 text-right">Стоимость</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inventoryLots.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-sm text-slate-400"
                    >
                      Нет открытых остатков на выбранную дату
                    </td>
                  </tr>
                ) : (
                  inventoryLots.map((lot) => (
                    <tr
                      key={lot.receipt_id}
                      className="transition hover:bg-slate-50/80"
                    >
                      <td className="tabular-nums px-4 py-3 font-medium text-slate-700">
                        <div>{formatDateRu(lot.receipt_date)}</div>
                        <div className="font-mono text-[10px] text-slate-400">
                          Партия #{lot.receipt_id}
                        </div>
                      </td>
                      <td className="px-2.5 py-3 font-semibold text-slate-900">
                        {lot.product_name}
                      </td>
                      <td className="tabular-nums px-2.5 py-3 text-right text-slate-500">
                        {formatNumber(lot.initial_qty)}
                      </td>
                      <td className="tabular-nums px-2.5 py-3 text-right text-slate-500">
                        {formatNumber(lot.allocated_qty)}
                      </td>
                      <td className="tabular-nums px-2.5 py-3 text-right font-semibold text-indigo-700">
                        {formatNumber(lot.remaining_qty)} шт
                      </td>
                      <td className="tabular-nums px-2.5 py-3 text-right text-slate-600">
                        {formatRub(lot.unit_cost)}
                      </td>
                      <td className="tabular-nums px-4 py-3 text-right font-bold text-slate-900">
                        {formatRub(lot.remaining_value)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {inventoryLots.length > 0 && (
                <tfoot className="bg-slate-50/90 font-semibold text-slate-900">
                  <tr>
                    <td colSpan={4} className="px-4 py-2.5 text-xs text-slate-600">
                      Итого открытых остатков
                    </td>
                    <td className="tabular-nums px-2.5 py-2.5 text-right text-indigo-700">
                      {formatNumber(inventoryTotals.remaining_qty)} шт
                    </td>
                    <td className="px-2.5 py-2.5" />
                    <td className="tabular-nums px-4 py-2.5 text-right">
                      {formatRub(inventoryTotals.remaining_value)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
