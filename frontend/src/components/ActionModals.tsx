import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Info,
  PackagePlus,
  ShoppingBag,
  X,
} from 'lucide-react';
import { ApiError, createReceipt, createSale } from '../api/client';
import type { MarketplaceMeta, ProductMeta } from '../types/analytics';
import { formatRub } from '../utils/format';

interface ReceiptModalProps {
  open: boolean;
  products: ProductMeta[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function ReceiptModal({
  open,
  products,
  onClose,
  onSuccess,
}: ReceiptModalProps) {
  const [productId, setProductId] = useState<number>(products[0]?.id ?? 1);
  const [receiptDate, setReceiptDate] = useState<string>('2026-12-08');
  const [quantity, setQuantity] = useState<string>('5');
  const [unitCost, setUnitCost] = useState<string>('900');
  const [supplierNote, setSupplierNote] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setProductId((prev) =>
        products.some((p) => p.id === prev) ? prev : (products[0]?.id ?? 1)
      );
      setError(null);
    }
  }, [open, products]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const qtyNum = Number(quantity);
  const costNum = Number(unitCost);
  const totalPreview =
    Number.isFinite(qtyNum) && Number.isFinite(costNum) && qtyNum > 0 && costNum >= 0
      ? qtyNum * costNum
      : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
      setError('Количество должно быть целым числом больше 0.');
      return;
    }
    if (!Number.isFinite(costNum) || costNum <= 0) {
      setError('Цена закупки должна быть больше 0.');
      return;
    }

    setSubmitting(true);
    try {
      await createReceipt({
        product_id: productId,
        receipt_date: receiptDate,
        quantity: qtyNum,
        unit_cost: costNum,
        supplier_note: supplierNote.trim() || undefined,
      });
      const productName =
        products.find((p) => p.id === productId)?.name ?? `Товар #${productId}`;
      setSupplierNote('');
      onSuccess(
        `Поступление «${productName}» (${qtyNum} шт × ${formatRub(
          costNum
        )}) добавлено. FIFO пересчитан.`
      );
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Не удалось сохранить поступление. Проверьте соединение с сервером.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Добавить поступление товара"
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
              <PackagePlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Добавить поступление
              </h2>
              <p className="text-xs text-slate-500">
                Новая партия товара на склад с автоматическим пересчётом FIFO
              </p>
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

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          <div className="flex items-start gap-2.5 rounded-lg border border-blue-200/80 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-800">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <span>
              Можно указать дату задним числом — FIFO-себестоимость пересчитается
              автоматически по всей хронологии товара.
            </span>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Товар
              </label>
              <select
                value={productId}
                onChange={(e) => setProductId(Number(e.target.value))}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Дата поступления
              </label>
              <input
                type="date"
                value={receiptDate}
                onChange={(e) => setReceiptDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Количество (шт)
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
                className="tabular-nums w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Цена закупки (₽ / шт)
              </label>
              <input
                type="number"
                min={0.01}
                step="0.01"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                required
                className="tabular-nums w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Примечание поставщика (необязательно)
            </label>
            <input
              type="text"
              placeholder="Например: Партия #4, поставка от ООО Логистик"
              value={supplierNote}
              onChange={(e) => setSupplierNote(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-xs">
            <span className="font-medium text-slate-600">
              Итого сумма партии:
            </span>
            <span className="tabular-nums text-base font-bold text-slate-900">
              {formatRub(totalPreview)}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? 'Сохранение...' : 'Сохранить поступление'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface SaleModalProps {
  open: boolean;
  products: ProductMeta[];
  marketplaces: MarketplaceMeta[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function SaleModal({
  open,
  products,
  marketplaces,
  onClose,
  onSuccess,
}: SaleModalProps) {
  const [productId, setProductId] = useState<number>(products[0]?.id ?? 1);
  const [marketplaceId, setMarketplaceId] = useState<number>(
    marketplaces[0]?.id ?? 1
  );
  const [saleDate, setSaleDate] = useState<string>('2026-12-08');
  const [quantity, setQuantity] = useState<string>('1');
  const [unitPrice, setUnitPrice] = useState<string>('1500');
  const [commission, setCommission] = useState<string>('150');
  const [logistics, setLogistics] = useState<string>('70');
  const [advertising, setAdvertising] = useState<string>('80');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setProductId((prev) =>
        products.some((p) => p.id === prev) ? prev : (products[0]?.id ?? 1)
      );
      setMarketplaceId((prev) =>
        marketplaces.some((m) => m.id === prev)
          ? prev
          : (marketplaces[0]?.id ?? 1)
      );
      setError(null);
    }
  }, [open, products, marketplaces]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const qtyNum = Number(quantity);
  const priceNum = Number(unitPrice);
  const commNum = Number(commission) || 0;
  const logNum = Number(logistics) || 0;
  const advNum = Number(advertising) || 0;

  const revenuePreview =
    Number.isFinite(qtyNum) && Number.isFinite(priceNum) && qtyNum > 0 && priceNum >= 0
      ? qtyNum * priceNum
      : 0;
  const totalExpensesPreview = Math.max(0, commNum) + Math.max(0, logNum) + Math.max(0, advNum);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
      setError('Количество должно быть целым числом больше 0.');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setError('Цена продажи должна быть больше 0.');
      return;
    }
    if (commNum < 0 || logNum < 0 || advNum < 0) {
      setError('Расходы маркетплейса не могут быть отрицательными.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createSale({
        product_id: productId,
        marketplace_id: marketplaceId,
        sale_date: saleDate,
        quantity: qtyNum,
        unit_price: priceNum,
        commission: commNum,
        logistics: logNum,
        advertising: advNum,
      });
      onSuccess(
        `Продажа #${created.id} (${created.product_name}, ${created.quantity} шт) проведена. Чистая прибыль: ${formatRub(
          created.net_profit
        )}.`
      );
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Не удалось провести продажу. Проверьте соединение с сервером.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Добавить продажу"
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-emerald-400">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Добавить продажу
              </h2>
              <p className="text-xs text-slate-500">
                Списание партий FIFO и учёт расходов маркетплейса
              </p>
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

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {error && (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Товар
              </label>
              <select
                value={productId}
                onChange={(e) => setProductId(Number(e.target.value))}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Маркетплейс
              </label>
              <select
                value={marketplaceId}
                onChange={(e) => setMarketplaceId(Number(e.target.value))}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              >
                {marketplaces.map((mp) => (
                  <option key={mp.id} value={mp.id}>
                    {mp.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Дата продажи
              </label>
              <input
                type="date"
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Кол-во (шт)
                </label>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                  className="tabular-nums w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Цена (₽)
                </label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  required
                  className="tabular-nums w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
            <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Расходы маркетплейса по продаже (₽)
            </p>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Комиссия
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={commission}
                  onChange={(e) => setCommission(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Логистика
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={logistics}
                  onChange={(e) => setLogistics(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Реклама
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={advertising}
                  onChange={(e) => setAdvertising(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
            </div>
          </div>

          {/* Live Preview */}
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-900 px-4 py-3 text-white">
            <div>
              <div className="text-[11px] text-slate-400">Предпросмотр выручки</div>
              <div className="tabular-nums mt-0.5 text-base font-bold text-white">
                {formatRub(revenuePreview)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-400">Расходы площадки</div>
              <div className="tabular-nums mt-0.5 text-base font-bold text-amber-400">
                {formatRub(totalExpensesPreview)}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? 'Проведение...' : 'Провести продажу'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
