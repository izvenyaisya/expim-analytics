import type {
  AnalyticsFilters,
  CreateReceiptPayload,
  CreateSalePayload,
  InsightsResponse,
  MetaResponse,
  OverviewResponse,
  ReceiptRow,
  SaleDrilldownResponse,
  SaleRow,
} from '../types/analytics';

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as {
      detail?:
        | string
        | { message?: string; error?: string }
        | Array<{ msg?: string; loc?: Array<string | number> }>;
      message?: string;
    };
    if (typeof data.detail === 'string' && data.detail.trim()) {
      return data.detail;
    }
    if (
      data.detail &&
      typeof data.detail === 'object' &&
      !Array.isArray(data.detail) &&
      typeof data.detail.message === 'string' &&
      data.detail.message.trim()
    ) {
      return data.detail.message;
    }
    if (Array.isArray(data.detail) && data.detail.length > 0) {
      return data.detail
        .map((item) => {
          const field = item.loc ? item.loc[item.loc.length - 1] : '';
          return field ? `${String(field)}: ${item.msg ?? 'некорректное значение'}` : (item.msg ?? 'Ошибка валидации');
        })
        .join('; ');
    }
    if (typeof data.message === 'string' && data.message.trim()) {
      return data.message;
    }
  } catch {
    // Fallback to status text below
  }
  return `Ошибка сервера (${response.status} ${response.statusText})`;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    const message = await parseErrorMessage(response);
    throw new ApiError(response.status, message);
  }

  return (await response.json()) as T;
}

function buildFilterQuery(filters: Partial<AnalyticsFilters>): string {
  const params = new URLSearchParams();
  if (filters.date_from) params.set('date_from', filters.date_from);
  if (filters.date_to) params.set('date_to', filters.date_to);
  if (filters.product_id !== null && filters.product_id !== undefined) {
    params.set('product_id', String(filters.product_id));
  }
  if (filters.marketplace_id !== null && filters.marketplace_id !== undefined) {
    params.set('marketplace_id', String(filters.marketplace_id));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function fetchMeta(): Promise<MetaResponse> {
  return requestJson<MetaResponse>('/api/meta');
}

export function fetchOverview(filters: AnalyticsFilters): Promise<OverviewResponse> {
  return requestJson<OverviewResponse>(`/api/analytics/overview${buildFilterQuery(filters)}`);
}

export function fetchInsights(filters: AnalyticsFilters): Promise<InsightsResponse> {
  return requestJson<InsightsResponse>(
    `/api/analytics/insights${buildFilterQuery({
      date_from: filters.date_from,
      date_to: filters.date_to,
      product_id: filters.product_id,
      marketplace_id: filters.marketplace_id,
    })}`
  );
}

export function fetchSaleDrilldown(saleId: number): Promise<SaleDrilldownResponse> {
  return requestJson<SaleDrilldownResponse>(`/api/analytics/sales/${saleId}/drilldown`);
}

export function createReceipt(payload: CreateReceiptPayload): Promise<ReceiptRow> {
  return requestJson<ReceiptRow>('/api/receipts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createSale(payload: CreateSalePayload): Promise<SaleRow> {
  return requestJson<SaleRow>('/api/sales', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function resetDemo(): Promise<{ status?: string; message?: string }> {
  return requestJson<{ status?: string; message?: string }>('/api/demo/reset', {
    method: 'POST',
  });
}
