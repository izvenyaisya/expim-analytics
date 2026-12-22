import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Calculator,
  Layers,
  Receipt,
  X,
} from 'lucide-react';
import { ApiError, fetchSaleDrilldown } from '../api/client';
import type { SaleDrilldownResponse } from '../types/analytics';
import {
  formatDateRu,
  formatNumber,
  formatPct,
  formatRub,
  getExpenseTypeLabel,
  getMarginBadgeClasses,
  getMarketplaceBadgeClasses,
  pluralizeRu,
} from '../utils/format';

interface DrilldownModalProps {
  saleId: number | null;
  onClose: () => void;
}

export function DrilldownModal({ saleId, onClose }: DrilldownModalProps) {
  const [data, setData] = useState<SaleDrilldownResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (saleId === null) {
      setData(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchSaleDrilldown(saleId)
      .then((res) => {
        if (!cancelled) {
          setData(res);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const message =
            err instanceof ApiError
              ? err.message
              : 'Не удалось загрузить детализацию продажи';
          setError(message);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [saleId]);

  useEffect(() => {
    if (saleId === null) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [saleId, onClose]);

  if (saleId === null) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Детализация расчёта FIFO по продаже"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Calculator className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Детализация продажи #{saleId}
                </h2>
                {data && (
                  <span
                    className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ${getMarketplaceBadgeClasses(
                      data.sale.marketplace_name
                    )}`}
                  >
                    {data.sale.marketplace_name}
                  </span>
                )}
              </div>
              {data ? (
                <p className="mt-0.5 text-xs text-slate-500">
                  {formatDateRu(data.sale.sale_date)} •{' '}
                  <strong className="text-slate-700">
                    {data.sale.product_name}
                  </strong>{' '}
                  • {formatNumber(data.sale.quantity)} шт ×{' '}
                  {formatRub(data.sale.unit_price)}
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-slate-500">
                  Аудит списания партий FIFO и структуры расходов площадки
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Закрыть"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {loading ? (
            <div className="space-y-4">
              <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-36 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-28 animate-pulse rounded-xl bg-slate-100" />
            </div>
          ) : error ? (
            <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold">Ошибка загрузки детализации</p>
                <p className="mt-1 text-xs">{error}</p>
              </div>
            </div>
          ) : data ? (
            <>
              {/* Visual Formula Banner */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-4">
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Формула расчёта чистой прибыли
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-7 sm:items-center">
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 sm:col-span-2">
                    <div className="text-[11px] text-slate-500">Выручка</div>
                    <div className="tabular-nums mt-0.5 text-base font-bold text-slate-900">
                      {formatRub(data.formula.revenue)}
                    </div>
                  </div>

                  <div className="hidden text-center text-lg font-bold text-slate-400 sm:block">
                    −
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 sm:col-span-1">
                    <div className="text-[11px] text-slate-500">FIFO COGS</div>
                    <div className="tabular-nums mt-0.5 text-sm font-bold text-slate-800">
                      {formatRub(data.formula.cogs)}
                    </div>
                  </div>

                  <div className="hidden text-center text-lg font-bold text-slate-400 sm:block">
                    −
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 sm:col-span-2">
                    <div className="text-[11px] text-slate-500">Расходы МП</div>
                    <div className="tabular-nums mt-0.5 text-base font-bold text-amber-700">
                      {formatRub(data.formula.expenses_total)}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900 px-4 py-3 text-white">
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <span className="font-semibold text-white">= Чистая прибыль</span>
                    <span className="hidden sm:inline">
                      ({formatRub(data.formula.revenue)} −{' '}
                      {formatRub(data.formula.cogs)} −{' '}
                      {formatRub(data.formula.expenses_total)})
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`tabular-nums text-lg font-bold ${
                        data.formula.net_profit < 0
                          ? 'text-rose-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {formatRub(data.formula.net_profit)}
                    </span>
                    <span
                      className={`tabular-nums rounded-full px-2.5 py-0.5 text-xs font-semibold ${getMarginBadgeClasses(
                        data.formula.margin_pct
                      )}`}
                    >
                      Маржа {formatPct(data.formula.margin_pct)}
                    </span>
                  </div>
                </div>
              </div>

              {/* FIFO Allocations Table */}
              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-slate-500" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Списанные партии FIFO
                    </h3>
                  </div>
                  <span className="tabular-nums text-xs text-slate-500">
                    {data.allocations.length}{' '}
                    {pluralizeRu(data.allocations.length, ['партия', 'партии', 'партий'])}
                  </span>
                </div>

                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Партия #ID</th>
                        <th className="px-4 py-2.5">Дата поступления</th>
                        <th className="px-4 py-2.5 text-right">Кол-во</th>
                        <th className="px-4 py-2.5 text-right">Цена закупки</th>
                        <th className="px-4 py-2.5 text-right">Сумма COGS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {data.allocations.map((alloc) => (
                        <tr key={alloc.allocation_id}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">
                            Партия #{alloc.receipt_id}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-slate-600">
                            {formatDateRu(alloc.receipt_date)}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right font-medium text-slate-800">
                            {formatNumber(alloc.quantity)} шт
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right text-slate-600">
                            {formatRub(alloc.unit_cost)}
                          </td>
                          <td className="tabular-nums px-4 py-2.5 text-right font-bold text-slate-900">
                            {formatRub(alloc.total_cost)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 font-semibold text-slate-900">
                      <tr>
                        <td colSpan={2} className="px-4 py-2.5 text-slate-600">
                          Итого списано по FIFO
                        </td>
                        <td className="tabular-nums px-4 py-2.5 text-right">
                          {formatNumber(data.sale.quantity)} шт
                        </td>
                        <td className="px-4 py-2.5" />
                        <td className="tabular-nums px-4 py-2.5 text-right">
                          {formatRub(data.formula.cogs)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Marketplace Expenses Breakdown */}
              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Receipt className="h-4 w-4 text-amber-600" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Расходы площадки ({data.sale.marketplace_name})
                    </h3>
                  </div>
                  <span className="tabular-nums text-xs text-slate-500">
                    {data.formula.revenue > 0
                      ? `${formatPct(
                          (data.formula.expenses_total / data.formula.revenue) * 100
                        )} от выручки`
                      : ''}
                  </span>
                </div>

                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Статья расхода</th>
                        <th className="px-4 py-2.5 text-right">Доля от выручки</th>
                        <th className="px-4 py-2.5 text-right">Сумма</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {data.expenses.length === 0 ? (
                        <tr>
                          <td
                            colSpan={3}
                            className="px-4 py-4 text-center text-xs text-slate-400"
                          >
                            Прямые расходы площадки по этой продаже не указаны
                          </td>
                        </tr>
                      ) : (
                        data.expenses.map((exp) => {
                          const pctOfRev =
                            data.formula.revenue > 0
                              ? (exp.amount / data.formula.revenue) * 100
                              : 0;
                          return (
                            <tr key={exp.id}>
                              <td className="px-4 py-2.5 font-medium text-slate-800">
                                {getExpenseTypeLabel(exp.expense_type)}
                              </td>
                              <td className="tabular-nums px-4 py-2.5 text-right text-slate-500">
                                {formatPct(pctOfRev)}
                              </td>
                              <td className="tabular-nums px-4 py-2.5 text-right font-semibold text-slate-900">
                                {formatRub(exp.amount)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    <tfoot className="bg-slate-50 font-semibold text-slate-900">
                      <tr>
                        <td className="px-4 py-2.5 text-slate-600">
                          Всего расходов МП
                        </td>
                        <td className="tabular-nums px-4 py-2.5 text-right text-slate-600">
                          {data.formula.revenue > 0
                            ? formatPct(
                                (data.formula.expenses_total / data.formula.revenue) *
                                  100
                              )
                            : '0,00%'}
                        </td>
                        <td className="tabular-nums px-4 py-2.5 text-right text-amber-700">
                          {formatRub(data.formula.expenses_total)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-100 bg-slate-50/70 px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}
