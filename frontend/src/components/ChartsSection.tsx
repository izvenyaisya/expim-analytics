import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  KpiMetrics,
  MarketplaceAnalyticsRow,
  ProductAnalyticsRow,
} from '../types/analytics';
import {
  formatPct,
  formatRub,
  formatRubCompact,
  getMarginBadgeClasses,
  getMarketplaceBadgeClasses,
} from '../utils/format';

interface ChartsSectionProps {
  byProduct: ProductAnalyticsRow[];
  byMarketplace: MarketplaceAnalyticsRow[];
  kpi: KpiMetrics;
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  payload?: ProductAnalyticsRow;
}

function ProductTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg">
      <div className="mb-2 flex items-center justify-between gap-4 border-b border-slate-100 pb-1.5">
        <span className="font-semibold text-slate-900">{label}</span>
        {row && (
          <span
            className={`tabular-nums rounded-full px-2 py-0.5 text-[11px] font-semibold ${getMarginBadgeClasses(
              row.margin_pct
            )}`}
          >
            Маржа {formatPct(row.margin_pct)}
          </span>
        )}
      </div>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.name} className="flex items-center justify-between gap-6">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="tabular-nums font-semibold text-slate-900">
              {formatRub(Number(entry.value ?? 0))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

const EXPENSE_COLORS = {
  commission: '#2563eb',
  logistics: '#f59e0b',
  advertising: '#8b5cf6',
};

export function ChartsSection({
  byProduct,
  byMarketplace,
  kpi,
}: ChartsSectionProps) {
  const expenseSegments = [
    {
      key: 'commission',
      name: 'Комиссия',
      value: kpi.commission_total,
      color: EXPENSE_COLORS.commission,
    },
    {
      key: 'logistics',
      name: 'Логистика',
      value: kpi.logistics_total,
      color: EXPENSE_COLORS.logistics,
    },
    {
      key: 'advertising',
      name: 'Реклама',
      value: kpi.advertising_total,
      color: EXPENSE_COLORS.advertising,
    },
  ];

  const maxMarketplaceRevenue = Math.max(
    ...byMarketplace.map((m) => m.revenue),
    1
  );

  return (
    <section
      aria-label="Визуальная аналитика"
      className="grid grid-cols-1 gap-4 lg:grid-cols-12"
    >
      {/* Left Card (7 cols): Product Financial Comparison */}
      <div className="flex flex-col rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm lg:col-span-7">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Финансовый профиль по товарам
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Выручка, себестоимость FIFO, расходы площадок и чистая прибыль (₽)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-800" />
              Выручка
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-400" />
              COGS FIFO
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
              Расходы МП
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
              Чистая прибыль
            </span>
          </div>
        </div>

        {byProduct.length === 0 ? (
          <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-200 text-sm text-slate-400">
            Нет данных по продажам за выбранный период
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={byProduct}
                margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                barGap={4}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#e2e8f0"
                />
                <XAxis
                  dataKey="product_name"
                  tick={{ fill: '#334155', fontSize: 12, fontWeight: 500 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => formatRubCompact(v)}
                  width={68}
                />
                <Tooltip
                  content={<ProductTooltip />}
                  cursor={{ fill: '#f1f5f9', opacity: 0.6 }}
                />
                <Bar
                  dataKey="revenue"
                  name="Выручка"
                  fill="#1e293b"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={36}
                />
                <Bar
                  dataKey="cogs"
                  name="Себестоимость FIFO"
                  fill="#94a3b8"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={36}
                />
                <Bar
                  dataKey="expenses_total"
                  name="Расходы МП"
                  fill="#f59e0b"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={36}
                />
                <Bar
                  dataKey="net_profit"
                  name="Чистая прибыль"
                  fill="#10b981"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={36}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Right Card (5 cols): Marketplace Comparison & Expense Structure */}
      <div className="flex flex-col justify-between gap-5 rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm lg:col-span-5">
        {/* Top Half: Marketplaces */}
        <div>
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Маркетплейсы: Ozon vs WB
              </h2>
              <p className="text-xs text-slate-500">
                Выручка, чистая прибыль и маржинальность
              </p>
            </div>
          </div>

          {byMarketplace.length === 0 ? (
            <p className="py-4 text-xs text-slate-400">
              Нет продаж по площадкам за выбранный период
            </p>
          ) : (
            <div className="space-y-3">
              {byMarketplace.map((mp) => {
                const isOzon = mp.marketplace_code.toLowerCase().includes('ozon');
                const barWidth = Math.max(
                  6,
                  Math.round((mp.revenue / maxMarketplaceRevenue) * 100)
                );
                const profitWidth =
                  mp.revenue > 0
                    ? Math.max(
                        0,
                        Math.min(100, Math.round((mp.net_profit / mp.revenue) * 100))
                      )
                    : 0;
                return (
                  <div
                    key={mp.marketplace_id}
                    className="rounded-lg border border-slate-100 bg-slate-50/70 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${getMarketplaceBadgeClasses(
                            mp.marketplace_name
                          )}`}
                        >
                          {mp.marketplace_name}
                        </span>
                        <span className="tabular-nums text-xs text-slate-500">
                          {mp.units_sold} шт • {mp.sales_count} прод.
                        </span>
                      </div>
                      <span
                        className={`tabular-nums rounded-full px-2 py-0.5 text-[11px] font-semibold ${getMarginBadgeClasses(
                          mp.margin_pct
                        )}`}
                      >
                        {formatPct(mp.margin_pct)}
                      </span>
                    </div>

                    <div className="tabular-nums mt-2 flex items-baseline justify-between text-xs">
                      <span className="text-slate-500">
                        Выручка:{' '}
                        <strong className="text-slate-800">
                          {formatRub(mp.revenue)}
                        </strong>
                      </span>
                      <span className="text-slate-500">
                        Прибыль:{' '}
                        <strong
                          className={
                            mp.net_profit < 0 ? 'text-rose-600' : 'text-emerald-700'
                          }
                        >
                          {formatRub(mp.net_profit)}
                        </strong>
                      </span>
                    </div>

                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className={`relative h-full rounded-full ${
                          isOzon ? 'bg-blue-500/35' : 'bg-violet-500/35'
                        }`}
                        style={{ width: `${barWidth}%` }}
                      >
                        <div
                          className={`h-full rounded-full ${
                            isOzon ? 'bg-blue-600' : 'bg-violet-600'
                          }`}
                          style={{ width: `${profitWidth}%` }}
                          title={`Доля чистой прибыли в выручке: ${formatPct(mp.margin_pct)}`}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Half: Expense Structure */}
        <div className="border-t border-slate-100 pt-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Структура расходов площадок
            </h3>
            <span className="tabular-nums text-xs font-semibold text-slate-800">
              {formatRub(kpi.expenses_total)}
            </span>
          </div>

          {kpi.expenses_total <= 0 ? (
            <p className="py-2 text-xs text-slate-400">Расходы отсутствуют</p>
          ) : (
            <div className="flex items-center gap-4">
              <div className="h-24 w-24 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expenseSegments}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={28}
                      outerRadius={42}
                      paddingAngle={3}
                      stroke="none"
                    >
                      {expenseSegments.map((seg) => (
                        <Cell key={seg.key} fill={seg.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: number) => formatRub(val)}
                      contentStyle={{
                        borderRadius: '0.5rem',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="flex-1 space-y-2">
                {expenseSegments.map((seg) => {
                  const share =
                    kpi.expenses_total > 0
                      ? (seg.value / kpi.expenses_total) * 100
                      : 0;
                  return (
                    <div key={seg.key} className="space-y-0.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 font-medium text-slate-700">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: seg.color }}
                          />
                          {seg.name}
                        </span>
                        <span className="tabular-nums text-slate-600">
                          <strong className="text-slate-900">
                            {formatRub(seg.value)}
                          </strong>{' '}
                          <span className="text-slate-400">
                            ({share.toFixed(0)}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${share}%`,
                            backgroundColor: seg.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
