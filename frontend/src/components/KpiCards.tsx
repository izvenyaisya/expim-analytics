import {
  CheckCircle2,
  Coins,
  Layers,
  Receipt,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { AnalyticsFilters, KpiMetrics, PeriodInfo } from '../types/analytics';
import {
  formatDateRu,
  formatNumber,
  formatPct,
  formatRub,
  getMarginBadgeClasses,
} from '../utils/format';

interface KpiCardsProps {
  kpi: KpiMetrics;
  period: PeriodInfo;
  filters: AnalyticsFilters;
}

export function KpiCards({ kpi, period, filters }: KpiCardsProps) {
  const isUnfiltered =
    !filters.date_from &&
    !filters.date_to &&
    filters.product_id === null &&
    filters.marketplace_id === null;

  const expenseSharePct = kpi.revenue > 0 ? (kpi.expenses_total / kpi.revenue) * 100 : 0;
  const conservationDelta = Math.abs(
    kpi.total_purchased_value - (kpi.cogs + kpi.inventory_value)
  );
  const isConserved = conservationDelta < 0.02;

  return (
    <section aria-label="Ключевые финансовые показатели" className="space-y-3">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        {/* 1. Net Profit */}
        <div className="relative overflow-hidden rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Чистая прибыль
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <p
              className={`tabular-nums text-2xl font-bold tracking-tight ${
                kpi.net_profit < 0 ? 'text-rose-600' : 'text-slate-900'
              }`}
            >
              {formatRub(kpi.net_profit)}
            </p>
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <span
              className={`tabular-nums inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${getMarginBadgeClasses(
                kpi.margin_pct
              )}`}
            >
              Маржа {formatPct(kpi.margin_pct)}
            </span>
          </div>
        </div>

        {/* 2. Revenue */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Выручка
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Coins className="h-4 w-4" />
            </div>
          </div>
          <p className="tabular-nums mt-2.5 text-2xl font-bold tracking-tight text-slate-900">
            {formatRub(kpi.revenue)}
          </p>
          <p className="tabular-nums mt-2.5 text-xs font-medium text-slate-500">
            <span className="font-semibold text-slate-700">
              {formatNumber(kpi.units_sold)} шт
            </span>{' '}
            продано за период
          </p>
        </div>

        {/* 3. FIFO COGS */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Себестоимость FIFO
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <Layers className="h-4 w-4" />
            </div>
          </div>
          <p className="tabular-nums mt-2.5 text-2xl font-bold tracking-tight text-slate-900">
            {formatRub(kpi.cogs)}
          </p>
          <p className="tabular-nums mt-2.5 text-xs font-medium text-slate-500">
            Валовая прибыль{' '}
            <span className="font-semibold text-slate-700">
              {formatRub(kpi.gross_profit)}
            </span>
          </p>
        </div>

        {/* 4. Marketplace Expenses */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Расходы МП
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <Receipt className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <p className="tabular-nums text-2xl font-bold tracking-tight text-slate-900">
              {formatRub(kpi.expenses_total)}
            </p>
            <span className="tabular-nums text-xs font-medium text-slate-400">
              {formatPct(expenseSharePct)}
            </span>
          </div>
          <div className="tabular-nums mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-slate-500">
            <span title="Комиссия маркетплейсов">
              Ком. <strong className="text-slate-700">{formatRub(kpi.commission_total)}</strong>
            </span>
            <span className="text-slate-300">•</span>
            <span title="Логистика">
              Лог. <strong className="text-slate-700">{formatRub(kpi.logistics_total)}</strong>
            </span>
            <span className="text-slate-300">•</span>
            <span title="Реклама и продвижение">
              Рекл. <strong className="text-slate-700">{formatRub(kpi.advertising_total)}</strong>
            </span>
          </div>
        </div>

        {/* 5. Cash in Inventory */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Деньги в остатках
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <p className="tabular-nums mt-2.5 text-2xl font-bold tracking-tight text-slate-900">
            {formatRub(kpi.inventory_value)}
          </p>
          <p className="tabular-nums mt-2.5 text-xs font-medium text-slate-500">
            <span className="font-semibold text-slate-700">
              {formatNumber(kpi.inventory_units)} шт
            </span>{' '}
            на {formatDateRu(period.inventory_as_of)}
            {filters.marketplace_id !== null && (
              <span className="block text-[11px] font-normal text-indigo-600">
                Общий склад (все площадки)
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Subtle FIFO Conservation Check Strip */}
      {isUnfiltered && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white/80 px-3.5 py-2 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-2">
            <CheckCircle2
              className={`h-4 w-4 shrink-0 ${
                isConserved ? 'text-emerald-600' : 'text-amber-500'
              }`}
            />
            <span className="font-semibold text-slate-700">
              Контроль сходимости FIFO:
            </span>
            <span className="tabular-nums">
              Закупки{' '}
              <strong className="text-slate-900">
                {formatRub(kpi.total_purchased_value)}
              </strong>{' '}
              = COGS{' '}
              <strong className="text-slate-900">{formatRub(kpi.cogs)}</strong> +
              Остатки{' '}
              <strong className="text-slate-900">
                {formatRub(kpi.inventory_value)}
              </strong>
            </span>
          </div>
          <span className="tabular-nums text-[11px] font-medium text-slate-400">
            Период: {formatDateRu(period.date_from)} — {formatDateRu(period.date_to)}
          </span>
        </div>
      )}
    </section>
  );
}
