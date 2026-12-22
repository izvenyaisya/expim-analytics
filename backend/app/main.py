from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as api_router
from app.config import settings
from app.database import Base, SessionLocal, engine
from app import models  # noqa: F401
from app.services.seed_service import seed_demo_data


def create_app(*, auto_bootstrap: bool = True) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        if auto_bootstrap:
            if settings.auto_create_tables:
                Base.metadata.create_all(bind=engine)
            if settings.auto_seed:
                with SessionLocal() as db:
                    seed_demo_data(db, force_reset=False)
        yield

    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "Управленческая аналитика продаж на маркетплейсах (Ozon, WB) "
            "с детерминированным FIFO-учётом себестоимости и ретроактивным пересчётом."
        ),
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=settings.cors_origins != ["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(api_router)
    return application


app = create_app(auto_bootstrap=True)
