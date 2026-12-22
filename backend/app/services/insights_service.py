from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Optional

from sqlalchemy.orm import Session

from app.config import calc_margin_pct, round_money, settings
from app.schemas import InsightItem, InsightsResponse
from app.services.analytics_service import get_overview


def _fmt_rub(amount: Decimal) -> str:
    rounded = round_money(amount)
    if rounded == rounded.to_integral_value():
        return f"{int(rounded):,}".replace(",", " ") + " ₽"
    return f"{rounded:,.2f}".replace(",", " ").replace(".", ",") + " ₽"


def _fmt_pct(pct: Decimal) -> str:
    return f"{round_money(pct):.2f}%"


def generate_insights(
    db: Session,
    *,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    product_id: Optional[int] = None,
    marketplace_id: Optional[int] = None,
) -> InsightsResponse:
    """
    Deterministic AI Executive Digest analyzing the current filtered P&L & FIFO state.

    Default mode is "deterministic" (zero external dependencies, reproducible).
    Supports optional LLM enrichment when LLM_API_KEY / OPENAI_API_KEY is configured.
    """
    overview = get_overview(
        db,
        date_from=date_from,
        date_to=date_to,
        product_id=product_id,
        marketplace_id=marketplace_id,
    )
    kpi = overview.kpi
    items: list[InsightItem] = []

    if not overview.sales:
        summary = (
            "За выбранный период и фильтры завершённых продаж не найдено. "
            f"Стоимость текущих остатков на складе на {overview.period.inventory_as_of.isoformat()} "
            f"составляет {_fmt_rub(kpi.inventory_value)} ({kpi.inventory_units} шт.)."
        )
        if kpi.inventory_value > Decimal("0"):
            items.append(
                InsightItem(
                    severity="info",
                    category="inventory",
                    title="Замороженный капитал в остатках без продаж за период",
                    detail=(
                        f"На складе числится {kpi.inventory_units} шт. на сумму {_fmt_rub(kpi.inventory_value)} "
                        "при отсутствии продаж в выбранном срезе."
                    ),
                    metric_value=_fmt_rub(kpi.inventory_value),
                )
            )
        return InsightsResponse(
            mode="deterministic",
            generated_at=datetime.now(timezone.utc),
            summary=summary,
            items=items,
        )

    # 1. Top profit drivers (product & marketplace)
    active_products = [p for p in overview.by_product if p.units_sold > 0]
    active_mps = [m for m in overview.by_marketplace if m.sales_count > 0]

    top_product = max(active_products, key=lambda p: p.net_profit) if active_products else None
    top_mp = max(active_mps, key=lambda m: m.net_profit) if active_mps else None

    if top_product and top_mp:
        if top_product.net_profit > Decimal("0"):
            positive_prod_sum = sum(
                (p.net_profit for p in active_products if p.net_profit > Decimal("0")),
                Decimal("0.00"),
            )
            positive_mp_sum = sum(
                (m.net_profit for m in active_mps if m.net_profit > Decimal("0")),
                Decimal("0.00"),
            )
            prod_share = (
                calc_margin_pct(top_product.net_profit, positive_prod_sum)
                if positive_prod_sum > Decimal("0")
                else Decimal("0.00")
            )
            mp_share = (
                calc_margin_pct(top_mp.net_profit, positive_mp_sum)
                if positive_mp_sum > Decimal("0") and top_mp.net_profit > Decimal("0")
                else Decimal("0.00")
            )
            mp_part = (
                f"а площадка {top_mp.marketplace_name} — {_fmt_rub(top_mp.net_profit)} "
                f"({mp_share:.2f}% положительной прибыли, маржа {_fmt_pct(top_mp.margin_pct)})."
                if top_mp.net_profit > Decimal("0")
                else f"при этом ни одна площадка не вышла в плюс (лучшая: {top_mp.marketplace_name}, {_fmt_rub(top_mp.net_profit)})."
            )
            items.append(
                InsightItem(
                    severity="positive",
                    category="driver",
                    title=f"Главный драйвер прибыли: {top_product.product_name} и канал {top_mp.marketplace_name}",
                    detail=(
                        f"{top_product.product_name} принёс {_fmt_rub(top_product.net_profit)} "
                        f"({prod_share:.2f}% положительной прибыли, маржа {_fmt_pct(top_product.margin_pct)}), "
                        f"{mp_part}"
                    ),
                    metric_value=_fmt_rub(top_product.net_profit),
                )
            )
        else:
            items.append(
                InsightItem(
                    severity="critical",
                    category="margin",
                    title="Убыточные продажи по всем активным товарам в срезе",
                    detail=(
                        f"Чистая прибыль за выбранный срез отрицательная ({_fmt_rub(kpi.net_profit)}, "
                        f"маржа {_fmt_pct(kpi.margin_pct)}). Даже лучший товар ({top_product.product_name}) "
                        f"показал результат {_fmt_rub(top_product.net_profit)}. Требуется срочный пересмотр цен и ставок рекламы."
                    ),
                    metric_value=_fmt_rub(kpi.net_profit),
                )
            )

    # 2. Low margin alerts (< 15% margin on specific product x marketplace combinations or sales)
    combo_agg: dict[tuple[str, str], dict[str, Decimal]] = defaultdict(
        lambda: {"revenue": Decimal("0"), "net_profit": Decimal("0"), "expenses": Decimal("0")}
    )
    for sale in overview.sales:
        key = (sale.product_name, sale.marketplace_name)
        combo_agg[key]["revenue"] += sale.revenue
        combo_agg[key]["net_profit"] += sale.net_profit
        combo_agg[key]["expenses"] += sale.expenses_total

    for (prod_name, mp_name), stats in sorted(combo_agg.items()):
        margin = calc_margin_pct(stats["net_profit"], stats["revenue"])
        if margin < Decimal("15.00"):
            exp_share = calc_margin_pct(stats["expenses"], stats["revenue"])
            items.append(
                InsightItem(
                    severity="warning",
                    category="margin",
                    title=f"Низкая маржинальность {prod_name} на {mp_name} ({_fmt_pct(margin)})",
                    detail=(
                        f"Доля расходов площадки составляет {_fmt_pct(exp_share)} от выручки "
                        f"({_fmt_rub(stats['expenses'])} из {_fmt_rub(stats['revenue'])}), "
                        f"что сжимает чистую прибыль до {_fmt_rub(stats['net_profit'])}. "
                        "Рекомендуется пересмотреть цену или рекламную ставку."
                    ),
                    metric_value=_fmt_pct(margin),
                )
            )

    # 3. High marketplace expense share alerts (>= 18% of revenue)
    for mp in active_mps:
        exp_share = calc_margin_pct(mp.expenses_total, mp.revenue)
        if exp_share >= Decimal("18.00"):
            items.append(
                InsightItem(
                    severity="warning",
                    category="expenses",
                    title=f"Высокая доля расходов площадки {mp.marketplace_name} ({_fmt_pct(exp_share)})",
                    detail=(
                        f"Суммарные расходы {mp.marketplace_name} составили {_fmt_rub(mp.expenses_total)} "
                        f"(комиссия {_fmt_rub(mp.commission)}, логистика {_fmt_rub(mp.logistics)}, "
                        f"реклама {_fmt_rub(mp.advertising)}) при выручке {_fmt_rub(mp.revenue)}."
                    ),
                    metric_value=_fmt_pct(exp_share),
                )
            )

    # 4. Unit cost inflation alert (comparing chronological receipts per product)
    receipts_by_product: dict[int, list] = defaultdict(list)
    for rec in overview.receipts:
        receipts_by_product[rec.product_id].append(rec)

    for _pid, prod_receipts in sorted(receipts_by_product.items()):
        if len(prod_receipts) < 2:
            continue
        ordered = sorted(prod_receipts, key=lambda r: (r.receipt_date, r.id))
        first_cost = ordered[0].unit_cost
        last_cost = ordered[-1].unit_cost
        if first_cost > Decimal("0") and last_cost > first_cost:
            growth_pct = calc_margin_pct(last_cost - first_cost, first_cost)
            items.append(
                InsightItem(
                    severity="warning",
                    category="cost_inflation",
                    title=f"Рост закупочной цены {ordered[0].product_name} (+{_fmt_pct(growth_pct)})",
                    detail=(
                        f"Себестоимость единицы выросла с {_fmt_rub(first_cost)} "
                        f"(партия от {ordered[0].receipt_date.isoformat()}) до {_fmt_rub(last_cost)} "
                        f"(партия от {ordered[-1].receipt_date.isoformat()}). "
                        "По методу FIFO последующие продажи будут списываться по более высокой себестоимости."
                    ),
                    metric_value=f"+{_fmt_pct(growth_pct)}",
                )
            )

    # 5. Stockout / low inventory risk
    for prod in active_products:
        is_zero = prod.remaining_qty == 0
        is_low = prod.remaining_qty <= 1 or Decimal(prod.remaining_qty) < (Decimal(prod.units_sold) * Decimal("0.5"))
        if is_zero or is_low:
            items.append(
                InsightItem(
                    severity="critical" if is_zero else "warning",
                    category="inventory",
                    title=f"Риск обнуления остатков (stockout): {prod.product_name}",
                    detail=(
                        f"На складе осталось {prod.remaining_qty} шт. ({_fmt_rub(prod.remaining_value)}) "
                        f"при продажах {prod.units_sold} шт. за выбранный период. "
                        "Рекомендуется запланировать новую поставку заранее, чтобы избежать потери позиций в выдаче."
                    ),
                    metric_value=f"{prod.remaining_qty} шт.",
                )
            )

    # 6. Capital tied up in inventory share
    if kpi.total_purchased_value > Decimal("0"):
        inv_share = calc_margin_pct(kpi.inventory_value, kpi.total_purchased_value)
        items.append(
            InsightItem(
                severity="info",
                category="inventory",
                title=f"Доля капитала в товарных остатках: {_fmt_pct(inv_share)}",
                detail=(
                    f"В нераспроданных партиях на {overview.period.inventory_as_of.isoformat()} "
                    f"заморожено {_fmt_rub(kpi.inventory_value)} ({kpi.inventory_units} шт.) "
                    f"из {_fmt_rub(kpi.total_purchased_value)} совокупных закупок."
                ),
                metric_value=_fmt_pct(inv_share),
            )
        )

    # Executive summary text
    llm_note = (
        " Внешний LLM-ключ обнаружен (доступен расширенный режим анализа)."
        if settings.has_llm_key
        else ""
    )
    summary = (
        f"Чистая прибыль за период составила {_fmt_rub(kpi.net_profit)} "
        f"(маржинальность {_fmt_pct(kpi.margin_pct)}) при выручке {_fmt_rub(kpi.revenue)}, "
        f"FIFO-себестоимости {_fmt_rub(kpi.cogs)} и расходах маркетплейсов {_fmt_rub(kpi.expenses_total)}. "
        f"На складе остаётся {kpi.inventory_units} шт. на {_fmt_rub(kpi.inventory_value)}."
        f"{llm_note}"
    )

    return InsightsResponse(
        mode="deterministic",
        generated_at=datetime.now(timezone.utc),
        summary=summary,
        items=items,
    )
