from datetime import date
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select, text
from sqlalchemy.orm import Session, selectinload

from app.config import round_money
from app.database import get_db
from app.models import (
    Expense,
    Marketplace,
    Product,
    ProductMarketplaceListing,
    PurchaseReceipt,
    Sale,
)
from app.schemas import (
    AnalyticsOverviewResponse,
    CreateReceiptRequest,
    CreateSaleRequest,
    DemoResetResponse,
    HealthResponse,
    InsightsResponse,
    MarketplaceMeta,
    MetaResponse,
    ProductListingMeta,
    ProductMeta,
    ReceiptItem,
    SaleDrilldownResponse,
    SaleItem,
)
from app.services.analytics_service import (
    get_overview,
    get_receipt_item,
    get_sale_drilldown,
    get_sale_item,
)
from app.services.fifo_engine import (
    InsufficientStockError,
    acquire_product_lock,
    recalculate_product_fifo,
)
from app.services.insights_service import generate_insights
from app.services.seed_service import seed_demo_data

router = APIRouter(prefix="/api", tags=["EXPIM Analytics"])
HTTP_422_STATUS = getattr(status, "HTTP_422_UNPROCESSABLE_CONTENT", 422)


def _validate_date_range(date_from: Optional[date], date_to: Optional[date]) -> None:
    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Параметр date_from не может быть позже date_to.",
        )


@router.get("/health", response_model=HealthResponse)
def health_check(db: Session = Depends(get_db)) -> HealthResponse:
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Database unavailable: {exc}",
        ) from exc
    return HealthResponse(status="ok", db="connected")


@router.get("/meta", response_model=MetaResponse)
def get_metadata(db: Session = Depends(get_db)) -> MetaResponse:
    products = list(
        db.scalars(
            select(Product)
            .options(
                selectinload(Product.listings).selectinload(
                    ProductMarketplaceListing.marketplace
                )
            )
            .where(Product.is_active.is_(True))
            .order_by(Product.id.asc())
        ).all()
    )
    marketplaces = list(
        db.scalars(select(Marketplace).order_by(Marketplace.id.asc())).all()
    )

    product_items = [
        ProductMeta(
            id=int(p.id),
            sku=p.sku,
            name=p.name,
            listings=[
                ProductListingMeta(
                    marketplace_code=listing.marketplace.code,
                    external_id=listing.external_id,
                )
                for listing in sorted(
                    p.listings, key=lambda item: (item.marketplace_id, item.id)
                )
                if listing.is_active and listing.marketplace is not None
            ],
        )
        for p in products
    ]
    marketplace_items = [
        MarketplaceMeta(id=int(m.id), code=m.code, name=m.name) for m in marketplaces
    ]
    return MetaResponse(products=product_items, marketplaces=marketplace_items)


@router.get("/analytics/overview", response_model=AnalyticsOverviewResponse)
def analytics_overview(
    date_from: Optional[date] = Query(default=None),
    date_to: Optional[date] = Query(default=None),
    product_id: Optional[int] = Query(default=None, gt=0),
    marketplace_id: Optional[int] = Query(default=None, gt=0),
    db: Session = Depends(get_db),
) -> AnalyticsOverviewResponse:
    _validate_date_range(date_from, date_to)
    return get_overview(
        db,
        date_from=date_from,
        date_to=date_to,
        product_id=product_id,
        marketplace_id=marketplace_id,
    )


@router.get("/analytics/sales/{sale_id}/drilldown", response_model=SaleDrilldownResponse)
def analytics_sale_drilldown(
    sale_id: int,
    db: Session = Depends(get_db),
) -> SaleDrilldownResponse:
    result = get_sale_drilldown(db, sale_id)
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Продажа #{sale_id} не найдена.",
        )
    return result


@router.get("/analytics/insights", response_model=InsightsResponse)
def analytics_insights(
    date_from: Optional[date] = Query(default=None),
    date_to: Optional[date] = Query(default=None),
    product_id: Optional[int] = Query(default=None, gt=0),
    marketplace_id: Optional[int] = Query(default=None, gt=0),
    db: Session = Depends(get_db),
) -> InsightsResponse:
    _validate_date_range(date_from, date_to)
    return generate_insights(
        db,
        date_from=date_from,
        date_to=date_to,
        product_id=product_id,
        marketplace_id=marketplace_id,
    )


@router.post("/receipts", response_model=ReceiptItem, status_code=status.HTTP_201_CREATED)
def create_receipt(
    payload: CreateReceiptRequest,
    db: Session = Depends(get_db),
) -> ReceiptItem:
    product = db.get(Product, payload.product_id)
    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Товар с ID={payload.product_id} не найден.",
        )

    receipt = PurchaseReceipt(
        product_id=payload.product_id,
        receipt_date=payload.receipt_date,
        quantity=payload.quantity,
        unit_cost=round_money(payload.unit_cost),
        supplier_note=payload.supplier_note,
    )

    try:
        acquire_product_lock(db, payload.product_id)
        db.add(receipt)
        db.flush()
        recalculate_product_fifo(db, payload.product_id)
        db.commit()
    except InsufficientStockError as exc:
        db.rollback()
        raise HTTPException(
            status_code=HTTP_422_STATUS,
            detail=exc.to_dict(),
        ) from exc
    except Exception:
        db.rollback()
        raise

    item = get_receipt_item(db, int(receipt.id))
    assert item is not None
    return item


@router.post("/sales", response_model=SaleItem, status_code=status.HTTP_201_CREATED)
def create_sale(
    payload: CreateSaleRequest,
    db: Session = Depends(get_db),
) -> SaleItem:
    product = db.get(Product, payload.product_id)
    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Товар с ID={payload.product_id} не найден.",
        )
    marketplace = db.get(Marketplace, payload.marketplace_id)
    if marketplace is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Площадка с ID={payload.marketplace_id} не найдена.",
        )

    sale = Sale(
        marketplace_id=payload.marketplace_id,
        product_id=payload.product_id,
        sale_date=payload.sale_date,
        quantity=payload.quantity,
        unit_price=round_money(payload.unit_price),
        status="completed",
    )

    try:
        acquire_product_lock(db, payload.product_id)
        db.add(sale)
        db.flush()

        expense_entries = [
            ("commission", round_money(payload.commission)),
            ("logistics", round_money(payload.logistics)),
            ("advertising", round_money(payload.advertising)),
        ]
        for exp_type, amount in expense_entries:
            if amount > Decimal("0.00"):
                db.add(
                    Expense(
                        sale_id=sale.id,
                        marketplace_id=payload.marketplace_id,
                        product_id=payload.product_id,
                        expense_date=payload.sale_date,
                        expense_type=exp_type,
                        amount=amount,
                    )
                )
        db.flush()

        recalculate_product_fifo(db, payload.product_id)
        db.commit()
    except InsufficientStockError as exc:
        db.rollback()
        raise HTTPException(
            status_code=HTTP_422_STATUS,
            detail=exc.to_dict(),
        ) from exc
    except Exception:
        db.rollback()
        raise

    item = get_sale_item(db, int(sale.id))
    assert item is not None
    return item


@router.post("/demo/reset", response_model=DemoResetResponse)
def reset_demo_data(db: Session = Depends(get_db)) -> DemoResetResponse:
    counts = seed_demo_data(db, force_reset=True)
    return DemoResetResponse(
        status="reset",
        message="Демонстрационные данные задания EXPIM успешно восстановлены.",
        **counts,
    )
