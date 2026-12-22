import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  ApiError,
  fetchInsights,
  fetchMeta,
  fetchOverview,
  resetDemo,
} from './api/client';
import { ReceiptModal, SaleModal } from './components/ActionModals';
import { BreakdownTables } from './components/BreakdownTables';
import { ChartsSection } from './components/ChartsSection';
import { DrilldownModal } from './components/DrilldownModal';
import { HeaderFilterBar } from './components/HeaderFilterBar';
import { InsightsPanel } from './components/InsightsPanel';
import { KpiCards } from './components/KpiCards';
import { DashboardSkeleton } from './components/LoadingSkeleton';
import { OperationsTable } from './components/OperationsTable';
import { ToastContainer, type ToastItem } from './components/Toast';
import type {
  AnalyticsFilters,
  InsightsResponse,
  MetaResponse,
  OverviewResponse,
} from './types/analytics';

const INITIAL_FILTERS: AnalyticsFilters = {
  date_from: '',
  date_to: '',
  product_id: null,
  marketplace_id: null,
};

export default function App() {
  const [filters, setFilters] = useState<AnalyticsFilters>(INITIAL_FILTERS);
  const [meta, setMeta] = useState<MetaResponse>({
    products: [],
    marketplaces: [],
  });
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [insights, setInsights] = useState<InsightsResponse | null>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isResettingDemo, setIsResettingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(null);
  const [activeModal, setActiveModal] = useState<'receipt' | 'sale' | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);
  const requestIdRef = useRef(0);

  const pushToast = useCallback((type: 'success' | 'error', message: string) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev, { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const loadMeta = useCallback(async () => {
    try {
      const data = await fetchMeta();
      setMeta(data);
    } catch {
      // Meta failure will also surface through main data fetch error if backend is down
    }
  }, []);

  const loadAnalytics = useCallback(
    async (activeFilters: AnalyticsFilters, isFirstLoad = false) => {
      const requestId = ++requestIdRef.current;
      if (isFirstLoad) {
        setInitialLoading(true);
      } else {
        setIsRefreshing(true);
      }
      setError(null);

      try {
        const [overviewData, insightsData] = await Promise.all([
          fetchOverview(activeFilters),
          fetchInsights(activeFilters).catch(() => null),
        ]);
        if (requestId !== requestIdRef.current) return;
        setOverview(overviewData);
        setInsights(insightsData);
      } catch (err: unknown) {
        if (requestId !== requestIdRef.current) return;
        const message =
          err instanceof ApiError
            ? err.message
            : 'Не удалось подключиться к серверу аналитики (/api). Проверьте, что backend запущен.';
        setError(message);
      } finally {
        if (requestId === requestIdRef.current) {
          setInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadAnalytics(filters, overview === null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  const handleOperationSuccess = useCallback(
    (message: string) => {
      setActiveModal(null);
      pushToast('success', message);
      void loadAnalytics(filters, false);
    },
    [filters, loadAnalytics, pushToast]
  );

  const handleResetDemo = useCallback(async () => {
    setIsResettingDemo(true);
    try {
      await resetDemo();
      await loadMeta();
      const filtersChanged =
        filters.date_from !== INITIAL_FILTERS.date_from ||
        filters.date_to !== INITIAL_FILTERS.date_to ||
        filters.product_id !== INITIAL_FILTERS.product_id ||
        filters.marketplace_id !== INITIAL_FILTERS.marketplace_id;
      if (filtersChanged) {
        setFilters(INITIAL_FILTERS);
      } else {
        await loadAnalytics(INITIAL_FILTERS, false);
      }
      pushToast(
        'success',
        'Демо-данные EXPIM восстановлены: 3 поступления, 3 продажи, FIFO пересчитан.'
      );
    } catch (err: unknown) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Не удалось сбросить демо-данные.';
      pushToast('error', message);
    } finally {
      setIsResettingDemo(false);
    }
  }, [filters, loadAnalytics, loadMeta, pushToast]);

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <HeaderFilterBar
        filters={filters}
        products={meta.products}
        marketplaces={meta.marketplaces}
        isRefreshing={isRefreshing}
        isResettingDemo={isResettingDemo}
        onChangeFilters={setFilters}
        onOpenReceiptModal={() => setActiveModal('receipt')}
        onOpenSaleModal={() => setActiveModal('sale')}
        onResetDemo={() => void handleResetDemo()}
      />

      <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        {error && !overview ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-200 bg-white px-6 py-12 text-center shadow-sm">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-bold text-slate-900">
              Ошибка загрузки управленческой отчётности
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-slate-600">{error}</p>
            <button
              type="button"
              onClick={() => {
                void loadMeta();
                void loadAnalytics(filters, true);
              }}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Повторить попытку</span>
            </button>
          </div>
        ) : initialLoading || !overview ? (
          <DashboardSkeleton />
        ) : (
          <>
            {error && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
                <span>Не удалось обновить данные: {error}</span>
                <button
                  type="button"
                  onClick={() => void loadAnalytics(filters, false)}
                  className="font-semibold underline hover:text-amber-950"
                >
                  Повторить
                </button>
              </div>
            )}

            <KpiCards
              kpi={overview.kpi}
              period={overview.period}
              filters={filters}
            />

            <InsightsPanel insights={insights} loading={isRefreshing} />

            <ChartsSection
              byProduct={overview.by_product}
              byMarketplace={overview.by_marketplace}
              kpi={overview.kpi}
            />

            <BreakdownTables
              byProduct={overview.by_product}
              byMarketplace={overview.by_marketplace}
              inventoryLots={overview.inventory_lots}
              productsMeta={meta.products}
              inventoryAsOf={overview.period.inventory_as_of}
              marketplaceFiltered={filters.marketplace_id !== null}
            />

            <OperationsTable
              sales={overview.sales}
              receipts={overview.receipts}
              inventoryAsOf={overview.period.inventory_as_of}
              onSelectSale={(saleId) => setSelectedSaleId(saleId)}
            />
          </>
        )}
      </main>

      <footer className="mx-auto max-w-[1440px] px-4 py-6 text-center text-xs text-slate-400 sm:px-6 lg:px-8">
        EXPIM Management Analytics • Управленческий P&amp;L и партионный учёт FIFO (Ozon &amp; Wildberries)
      </footer>

      {/* Modals */}
      <DrilldownModal
        saleId={selectedSaleId}
        onClose={() => setSelectedSaleId(null)}
      />

      <ReceiptModal
        open={activeModal === 'receipt'}
        products={meta.products}
        onClose={() => setActiveModal(null)}
        onSuccess={handleOperationSuccess}
      />

      <SaleModal
        open={activeModal === 'sale'}
        products={meta.products}
        marketplaces={meta.marketplaces}
        onClose={() => setActiveModal(null)}
        onSuccess={handleOperationSuccess}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
