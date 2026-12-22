const rubIntFormatter = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const rubDecFormatter = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numberFormatter = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 0,
});

export function formatRub(value: number, forceDecimals = false): string {
  const safe = Number.isFinite(value) ? value : 0;
  const hasFraction = Math.abs(safe - Math.round(safe)) > 0.004;
  const formatted =
    forceDecimals || hasFraction ? rubDecFormatter.format(safe) : rubIntFormatter.format(safe);
  return `${formatted}\u00A0₽`;
}

export function formatRubCompact(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (Math.abs(safe) >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(1).replace('.', ',')} млн ₽`;
  }
  if (Math.abs(safe) >= 10_000) {
    return `${(safe / 1_000).toFixed(1).replace('.', ',')} тыс ₽`;
  }
  return formatRub(safe);
}

export function formatNumber(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return numberFormatter.format(safe);
}

export function formatPct(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(2).replace('.', ',')}%`;
}

export function formatDateRu(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function formatShortDateRu(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}`;
}

export function getMarginBadgeClasses(marginPct: number): string {
  if (marginPct >= 20) {
    return 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200';
  }
  if (marginPct >= 10) {
    return 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200';
  }
  return 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200';
}

export function getMarketplaceBadgeClasses(nameOrCode: string): string {
  const normalized = nameOrCode.toLowerCase();
  if (normalized.includes('ozon')) {
    return 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200';
  }
  if (normalized.includes('wb') || normalized.includes('wildberries')) {
    return 'bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200';
  }
  return 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200';
}

export function pluralizeRu(
  count: number,
  forms: [string, string, string]
): string {
  const abs = Math.abs(Math.trunc(count));
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 19) return forms[2];
  if (mod10 === 1) return forms[0];
  if (mod10 >= 2 && mod10 <= 4) return forms[1];
  return forms[2];
}

export function getExpenseTypeLabel(expenseType: string): string {
  switch (expenseType.toLowerCase()) {
    case 'commission':
      return 'Комиссия площадки';
    case 'logistics':
      return 'Логистика';
    case 'advertising':
      return 'Реклама и продвижение';
    case 'storage':
      return 'Хранение на складе МП';
    case 'penalty':
      return 'Штрафы и удержания';
    case 'other':
      return 'Прочие расходы';
    default:
      return expenseType;
  }
}
