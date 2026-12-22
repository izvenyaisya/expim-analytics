import { useState } from 'react';
import { Eye, FileSpreadsheet, PackageCheck } from 'lucide-react';
import type { ReceiptRow, SaleRow } from '../types/analytics';
import {
  formatDateRu,
  formatNumber,
  formatPct,
  formatRub,
  getMarginBadgeClasses,
  getMarketplaceBadgeClasses,
} from '../utils/format';

interface OperationsTableProps {
  sales: SaleRow[];
  receipts: ReceiptRow[];
  inventoryAsOf?: string | null;
  onSelectSale: (saleId: number) => void;
}

export function OperationsTable({
  sales,
  receipts,
  inventoryAsOf,
  onSelectSale,
}: OperationsTableProps) {
  const [activeTab, setActiveTab] = useState<'sales' | 'receipts'>('sales');

  return (
    <section
      aria-label="Журнал операций"
      className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-sm"
    >
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white">
            <FileSpreadsheet className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Журнал операций и расчёт FIFO
            </h2>
            <p className="text-xs text-slate-500">
              {activeTab === 'sales'
                ? 'Нажмите на любую продажу, чтобы открыть точную детализацию списанных партий FIFO'
                : `Показаны все закупочные партии до ${formatDateRu(inventoryAsOf)} включительно (участвуют в расчёте FIFO)`}
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setActiveTab('sales')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === 'sales'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Продажи{' '}
            <span className="tabular-nums ml-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
              {sales.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('receipts')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === 'receipts'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Поступления{' '}
            <span className="tabular-nums ml-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
              {receipts.length}
            </span>
          </button>
        </div>
      </div>

      {/* Sales Table */}
      {activeTab === 'sales' ? (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Дата</th>
                <th className="px-3 py-3">Площадка</th>
                <th className="px-3 py-3">Товар</th>
                <th className="px-3 py-3 text-right">Кол-во</th>
                <th className="px-3 py-3 text-right">Цена</th>
                <th className="px-3 py-3 text-right">Выручка</th>
                <th className="px-3 py-3 text-right">COGS FIFO</th>
                <th className="px-3 py-3 text-right">Расходы МП</th>
                <th className="px-3 py-3 text-right">Чистая прибыль</th>
                <th className="px-3 py-3 text-right">Маржа</th>
                <th className="px-4 py-3 text-right">FIFO</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {sales.length === 0 ? (
                <tr>
                  <td
                    colSpan={11}
                    className="px-5 py-10 text-center text-sm text-slate-400"
                  >
                    Нет продаж за выбранный период
                  </td>
                </tr>
              ) : (
                sales.map((sale) => (
                  <tr
                    key={sale.id}
                    onClick={() => onSelectSale(sale.id)}
                    className="group cursor-pointer transition hover:bg-blue-50/40"
                  >
                    <td className="tabular-nums px-4 py-3 font-medium text-slate-700">
                      <div>{formatDateRu(sale.sale_date)}</div>
                      <div className="font-mono text-[10px] text-slate-400">
                        #{sale.id}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${getMarketplaceBadgeClasses(
                          sale.marketplace_name
                        )}`}
                      >
                        {sale.marketplace_name}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-semibold text-slate-900">
                      {sale.product_name}
                    </td>
                    <td className="tabular-nums px-3 py-3 text-right text-slate-700">
                      {formatNumber(sale.quantity)} шт
                    </td>
                    <td className="tabular-nums px-3 py-3 text-right text-slate-600">
                      {formatRub(sale.unit_price)}
                    </td>
                    <td className="tabular-nums px-3 py-3 text-right font-semibold text-slate-900">
                      {formatRub(sale.revenue)}
                    </td>
                    <td className="tabular-nums px-3 py-3 text-right font-medium text-slate-700">
                      {formatRub(sale.cogs)}
                    </td>
                    <td
                      className="tabular-nums px-3 py-3 text-right text-slate-600"
                      title={`Ком: ${formatRub(sale.commission)} | Лог: ${formatRub(
                        sale.logistics
                      )} | Рекл: ${formatRub(sale.advertising)}`}
                    >
                      {formatRub(sale.expenses_total)}
                    </td>
                    <td
                      className={`tabular-nums px-3 py-3 text-right font-bold ${
                        sale.net_profit < 0 ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {formatRub(sale.net_profit)}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <span
                        className={`tabular-nums inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${getMarginBadgeClasses(
                          sale.margin_pct
                        )}`}
                      >
                        {formatPct(sale.margin_pct)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectSale(sale.id);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm transition group-hover:border-blue-300 group-hover:bg-blue-50 group-hover:text-blue-700"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Детализация</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        /* Receipts Table */
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Партия</th>
                <th className="px-3 py-3">Дата</th>
                <th className="px-3 py-3">Товар</th>
                <th className="px-3 py-3 text-right">Кол-во</th>
                <th className="px-3 py-3 text-right">Цена зак.</th>
                <th className="px-3 py-3 text-right">Сумма закупки</th>
                <th className="px-3 py-3 text-right">Списано FIFO</th>
                <th className="px-3 py-3 text-right">Остаток</th>
                <th className="px-4 py-3">Примечание</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {receipts.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-5 py-10 text-center text-sm text-slate-400"
                  >
                    Нет поступлений до {formatDateRu(inventoryAsOf)}
                  </td>
                </tr>
              ) : (
                receipts.map((rec) => {
                  const isDepleted = rec.remaining_qty <= 0;
                  return (
                    <tr
                      key={rec.id}
                      className="transition hover:bg-slate-50/80"
                    >
                      <td className="px-4 py-3 font-mono font-semibold text-slate-700">
                        #{rec.id}
                      </td>
                      <td className="tabular-nums px-3 py-3 font-medium text-slate-700">
                        {formatDateRu(rec.receipt_date)}
                      </td>
                      <td className="px-3 py-3 font-semibold text-slate-900">
                        {rec.product_name}
                      </td>
                      <td className="tabular-nums px-3 py-3 text-right font-medium text-slate-800">
                        {formatNumber(rec.quantity)} шт
                      </td>
                      <td className="tabular-nums px-3 py-3 text-right text-slate-600">
                        {formatRub(rec.unit_cost)}
                      </td>
                      <td className="tabular-nums px-3 py-3 text-right font-semibold text-slate-900">
                        {formatRub(rec.total_cost)}
                      </td>
                      <td className="tabular-nums px-3 py-3 text-right text-slate-600">
                        {formatNumber(rec.allocated_qty)} шт
                      </td>
                      <td className="tabular-nums px-3 py-3 text-right">
                        {isDepleted ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                            <PackageCheck className="h-3 w-3" />
                            Списана (0)
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                            {formatNumber(rec.remaining_qty)} шт
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        {rec.supplier_note || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
