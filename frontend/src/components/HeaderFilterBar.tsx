import {
  BarChart3,
  Calendar,
  Filter,
  PackagePlus,
  RotateCcw,
  ShoppingBag,
  X,
} from 'lucide-react';
import type {
  AnalyticsFilters,
  MarketplaceMeta,
  ProductMeta,
} from '../types/analytics';

interface HeaderFilterBarProps {
  filters: AnalyticsFilters;
  products: ProductMeta[];
  marketplaces: MarketplaceMeta[];
  isRefreshing: boolean;
  isResettingDemo: boolean;
  onChangeFilters: (next: AnalyticsFilters) => void;
  onOpenReceiptModal: () => void;
  onOpenSaleModal: () => void;
  onResetDemo: () => void;
}

interface PeriodPreset {
  id: string;
  label: string;
  date_from: string;
  date_to: string;
}

const PERIOD_PRESETS: PeriodPreset[] = [
  { id: 'all', label: 'Весь период', date_from: '', date_to: '' },
  { id: 'dec5_7', label: '05.12 – 07.12', date_from: '2026-12-05', date_to: '2026-12-07' },
  { id: 'dec6_7', label: '06.12 – 07.12', date_from: '2026-12-06', date_to: '2026-12-07' },
];

export function HeaderFilterBar({
  filters,
  products,
  marketplaces,
  isRefreshing,
  isResettingDemo,
  onChangeFilters,
  onOpenReceiptModal,
  onOpenSaleModal,
  onResetDemo,
}: HeaderFilterBarProps) {
  const hasActiveFilter =
    Boolean(filters.date_from) ||
    Boolean(filters.date_to) ||
    filters.product_id !== null ||
    filters.marketplace_id !== null;

  const isPresetActive = (preset: PeriodPreset) =>
    filters.date_from === preset.date_from && filters.date_to === preset.date_to;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8">
        {/* Top Executive Bar */}
        <div className="flex flex-col gap-3 py-3.5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-slate-900">
                  EXPIM Analytics
                </h1>
                {isRefreshing && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-500" />
                    Обновление
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-slate-500">
                Управленческий учёт Ozon &amp; Wildberries • FIFO
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenReceiptModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 shadow-sm transition hover:bg-slate-50 active:scale-[0.99]"
            >
              <PackagePlus className="h-4 w-4 text-slate-600" />
              <span>+ Поступление</span>
            </button>

            <button
              type="button"
              onClick={onOpenSaleModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 active:scale-[0.99]"
            >
              <ShoppingBag className="h-4 w-4 text-emerald-400" />
              <span>+ Продажа</span>
            </button>

            <button
              type="button"
              onClick={onResetDemo}
              disabled={isResettingDemo}
              title="Сбросить базу к эталонному демо-набору EXPIM"
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className={`h-4 w-4 ${isResettingDemo ? 'animate-spin' : ''}`} />
              <span>Сбросить демо</span>
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5">
              {PERIOD_PRESETS.map((preset) => {
                const active = isPresetActive(preset);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onChangeFilters({
                        ...filters,
                        date_from: preset.date_from,
                        date_to: preset.date_to,
                      })
                    }
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              <input
                type="date"
                aria-label="Дата с"
                value={filters.date_from}
                onChange={(e) =>
                  onChangeFilters({ ...filters, date_from: e.target.value })
                }
                className="bg-transparent text-xs font-medium text-slate-800 outline-none"
              />
              <span className="text-slate-300">—</span>
              <input
                type="date"
                aria-label="Дата по"
                value={filters.date_to}
                onChange={(e) =>
                  onChangeFilters({ ...filters, date_to: e.target.value })
                }
                className="bg-transparent text-xs font-medium text-slate-800 outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Filter className="hidden h-3.5 w-3.5 text-slate-400 sm:block" />
              <select
                aria-label="Фильтр по товару"
                value={filters.product_id ?? ''}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    product_id: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none transition hover:border-slate-300 focus:border-slate-400"
              >
                <option value="">Все товары</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} ({product.sku})
                  </option>
                ))}
              </select>

              <select
                aria-label="Фильтр по маркетплейсу"
                value={filters.marketplace_id ?? ''}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    marketplace_id: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none transition hover:border-slate-300 focus:border-slate-400"
              >
                <option value="">Все площадки</option>
                {marketplaces.map((mp) => (
                  <option key={mp.id} value={mp.id}>
                    {mp.name}
                  </option>
                ))}
              </select>
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={() =>
                  onChangeFilters({
                    date_from: '',
                    date_to: '',
                    product_id: null,
                    marketplace_id: null,
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-200 hover:text-slate-900"
              >
                <X className="h-3.5 w-3.5" />
                <span>Сбросить</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
