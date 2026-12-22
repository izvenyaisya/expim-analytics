import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  OctagonAlert,
  Sparkles,
} from 'lucide-react';
import type { InsightItem, InsightsResponse } from '../types/analytics';
import { pluralizeRu } from '../utils/format';

interface InsightsPanelProps {
  insights: InsightsResponse | null;
  loading: boolean;
}

function getSeverityStyle(severity: InsightItem['severity']) {
  switch (severity) {
    case 'critical':
    case 'danger':
      return {
        container: 'border-rose-200/80 bg-rose-50/60',
        icon: <OctagonAlert className="h-4 w-4 shrink-0 text-rose-600" />,
        badge: 'bg-rose-100 text-rose-700',
      };
    case 'warning':
      return {
        container: 'border-amber-200/80 bg-amber-50/60',
        icon: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />,
        badge: 'bg-amber-100 text-amber-800',
      };
    case 'positive':
    case 'success':
      return {
        container: 'border-emerald-200/80 bg-emerald-50/60',
        icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />,
        badge: 'bg-emerald-100 text-emerald-800',
      };
    default:
      return {
        container: 'border-blue-200/70 bg-blue-50/50',
        icon: <Info className="h-4 w-4 shrink-0 text-blue-600" />,
        badge: 'bg-blue-100 text-blue-700',
      };
  }
}

export function InsightsPanel({ insights, loading }: InsightsPanelProps) {
  const [expanded, setExpanded] = useState(true);

  if (loading && !insights) {
    return (
      <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm">
        <div className="h-4 w-56 animate-pulse rounded bg-slate-200" />
        <div className="mt-3 h-3 w-full animate-pulse rounded bg-slate-100" />
      </section>
    );
  }

  if (!insights) {
    return null;
  }

  const modeLabel =
    insights.mode === 'llm' || insights.mode === 'ai'
      ? 'AI-дайджест'
      : 'Детерминированный разбор';

  return (
    <section
      aria-label="Управленческий дайджест"
      className="rounded-xl border border-slate-200/80 bg-white shadow-sm"
    >
      <div className="flex items-start justify-between gap-4 px-5 py-3.5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-amber-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Сводка для собственника
              </h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {modeLabel}
              </span>
              {insights.items.length > 0 && (
                <span className="tabular-nums text-xs text-slate-400">
                  {insights.items.length}{' '}
                  {pluralizeRu(insights.items.length, ['вывод', 'вывода', 'выводов'])}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              {insights.summary}
            </p>
          </div>
        </div>

        {insights.items.length > 0 && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <span>{expanded ? 'Свернуть' : 'Развернуть'}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>

      {expanded && insights.items.length > 0 && (
        <div className="grid grid-cols-1 gap-2.5 border-t border-slate-100 px-5 py-3.5 md:grid-cols-2 xl:grid-cols-3">
          {insights.items.map((item, idx) => {
            const style = getSeverityStyle(item.severity);
            return (
              <div
                key={`${item.category}-${idx}`}
                className={`flex flex-col justify-between rounded-lg border p-3 ${style.container}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5">{style.icon}</span>
                    <h3 className="text-xs font-semibold leading-snug text-slate-900">
                      {item.title}
                    </h3>
                  </div>
                  {item.metric_value && (
                    <span
                      className={`tabular-nums shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${style.badge}`}
                    >
                      {item.metric_value}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 pl-6 text-xs leading-relaxed text-slate-600">
                  {item.detail}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
