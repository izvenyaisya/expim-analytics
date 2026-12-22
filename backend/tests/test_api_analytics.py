from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient


def test_health_and_meta_endpoints(client: TestClient) -> None:
    health_resp = client.get("/api/health")
    assert health_resp.status_code == 200
    assert health_resp.json() == {"status": "ok", "db": "connected"}

    meta_resp = client.get("/api/meta")
    assert meta_resp.status_code == 200
    meta = meta_resp.json()
    assert len(meta["products"]) == 2
    assert len(meta["marketplaces"]) == 2
    assert meta["products"][0]["sku"] == "SKU-A"
    assert len(meta["products"][0]["listings"]) == 2
    assert {mp["code"] for mp in meta["marketplaces"]} == {"ozon", "wb"}


def test_overview_endpoint_seeded_data(client: TestClient) -> None:
    resp = client.get("/api/analytics/overview")
    assert resp.status_code == 200
    data = resp.json()

    assert data["period"] == {
        "date_from": "2026-12-01",
        "date_to": "2026-12-07",
        "inventory_as_of": "2026-12-07",
    }

    kpi = data["kpi"]
    assert kpi["revenue"] == 6900.0
    assert kpi["cogs"] == 4000.0
    assert kpi["gross_profit"] == 2900.0
    assert kpi["expenses_total"] == 1290.0
    assert kpi["commission_total"] == 690.0
    assert kpi["logistics_total"] == 270.0
    assert kpi["advertising_total"] == 330.0
    assert kpi["net_profit"] == 1610.0
    assert kpi["margin_pct"] == 23.33
    assert kpi["inventory_value"] == 2800.0
    assert kpi["inventory_units"] == 4
    assert kpi["units_sold"] == 5
    assert kpi["total_purchased_value"] == 6800.0

    # Marketplaces check
    by_mp = {m["marketplace_code"]: m for m in data["by_marketplace"]}
    assert by_mp["ozon"]["revenue"] == 5400.0
    assert by_mp["ozon"]["cogs"] == 3000.0
    assert by_mp["ozon"]["net_profit"] == 1410.0
    assert by_mp["ozon"]["margin_pct"] == 26.11

    assert by_mp["wb"]["revenue"] == 1500.0
    assert by_mp["wb"]["cogs"] == 1000.0
    assert by_mp["wb"]["net_profit"] == 200.0
    assert by_mp["wb"]["margin_pct"] == 13.33

    # Open inventory lots check
    assert len(data["inventory_lots"]) == 2
    assert data["inventory_lots"][0]["remaining_qty"] == 1
    assert data["inventory_lots"][0]["remaining_value"] == 1000.0
    assert data["inventory_lots"][1]["remaining_qty"] == 3
    assert data["inventory_lots"][1]["remaining_value"] == 1800.0


def test_period_filter_preserves_historical_fifo_cogs(client: TestClient) -> None:
    resp = client.get(
        "/api/analytics/overview",
        params={"date_from": "2026-12-06", "date_to": "2026-12-07"},
    )
    assert resp.status_code == 200
    data = resp.json()

    assert len(data["sales"]) == 2
    wb_sale = data["sales"][0]
    assert wb_sale["sale_date"] == "2026-12-06"
    assert wb_sale["marketplace_name"] == "WB"
    # Crucial invariant: Sale #2 MUST keep FIFO COGS = 1000.00 (from 03.12 lot), NOT 800.00!
    assert wb_sale["cogs"] == 1000.0
    assert wb_sale["net_profit"] == 200.0
    assert wb_sale["margin_pct"] == 13.33

    # Totals for 06.12..07.12: Sale #2 (rev 1500, cogs 1000, exp 300) + Sale #3 (rev 2400, cogs 1200, exp 440)
    assert data["kpi"]["revenue"] == 3900.0
    assert data["kpi"]["cogs"] == 2200.0
    assert data["kpi"]["expenses_total"] == 740.0
    assert data["kpi"]["net_profit"] == 960.0
    assert data["kpi"]["inventory_value"] == 2800.0

    # Historical inventory valuation as of 2026-12-05 (before Sale #2 and Sale #3)
    as_of_resp = client.get(
        "/api/analytics/overview",
        params={"date_to": "2026-12-05"},
    )
    assert as_of_resp.status_code == 200
    as_of = as_of_resp.json()
    assert as_of["period"]["inventory_as_of"] == "2026-12-05"
    assert as_of["kpi"]["cogs"] == 1800.0
    assert as_of["kpi"]["inventory_value"] == 5000.0
    assert as_of["kpi"]["inventory_units"] == 7
    assert as_of["kpi"]["total_purchased_value"] == 6800.0

    # Invalid date range rejected with 400
    bad_range = client.get(
        "/api/analytics/overview",
        params={"date_from": "2026-12-10", "date_to": "2026-12-05"},
    )
    assert bad_range.status_code == 400


def test_add_receipt_and_sale_live_recalculation(client: TestClient) -> None:
    meta = client.get("/api/meta").json()
    prod_a_id = next(p["id"] for p in meta["products"] if p["sku"] == "SKU-A")
    ozon_id = next(m["id"] for m in meta["marketplaces"] if m["code"] == "ozon")

    # 1. Add retroactive receipt for Товар А on 2026-12-02 (qty=1 @ 700)
    rec_resp = client.post(
        "/api/receipts",
        json={
            "receipt_date": "2026-12-02",
            "product_id": prod_a_id,
            "quantity": 1,
            "unit_cost": 700.0,
            "supplier_note": "Ретроактивная поставка",
        },
    )
    assert rec_resp.status_code == 201
    created_rec = rec_resp.json()
    assert created_rec["allocated_qty"] == 1
    assert created_rec["remaining_qty"] == 0

    overview_after_rec = client.get("/api/analytics/overview").json()
    assert overview_after_rec["sales"][0]["cogs"] == 1500.0
    assert overview_after_rec["sales"][0]["net_profit"] == 950.0

    # 2. Add a new sale on 2026-12-08 for Товар А (qty=2 @ 1600) — consumes remaining 2 @ 1000
    sale_resp = client.post(
        "/api/sales",
        json={
            "sale_date": "2026-12-08",
            "marketplace_id": ozon_id,
            "product_id": prod_a_id,
            "quantity": 2,
            "unit_price": 1600.0,
            "commission": 320.0,
            "logistics": 100.0,
            "advertising": 80.0,
        },
    )
    assert sale_resp.status_code == 201
    created_sale = sale_resp.json()
    assert created_sale["revenue"] == 3200.0
    assert created_sale["cogs"] == 2000.0
    assert created_sale["expenses_total"] == 500.0
    assert created_sale["net_profit"] == 700.0
    assert created_sale["margin_pct"] == 21.88

    final_overview = client.get("/api/analytics/overview").json()
    assert final_overview["kpi"]["total_purchased_value"] == (
        final_overview["kpi"]["cogs"] + final_overview["kpi"]["inventory_value"]
    )


def test_sale_drilldown_shows_exact_fifo_lots(client: TestClient) -> None:
    overview = client.get("/api/analytics/overview").json()
    sale_1_id = overview["sales"][0]["id"]

    resp = client.get(f"/api/analytics/sales/{sale_1_id}/drilldown")
    assert resp.status_code == 200
    drilldown = resp.json()

    assert drilldown["sale"]["id"] == sale_1_id
    assert len(drilldown["allocations"]) == 2
    assert drilldown["allocations"][0]["receipt_date"] == "2026-12-01"
    assert drilldown["allocations"][0]["quantity"] == 1
    assert drilldown["allocations"][0]["unit_cost"] == 800.0
    assert drilldown["allocations"][0]["total_cost"] == 800.0

    assert drilldown["allocations"][1]["receipt_date"] == "2026-12-03"
    assert drilldown["allocations"][1]["quantity"] == 1
    assert drilldown["allocations"][1]["unit_cost"] == 1000.0
    assert drilldown["allocations"][1]["total_cost"] == 1000.0

    assert len(drilldown["expenses"]) == 3
    assert drilldown["formula"] == {
        "revenue": 3000.0,
        "cogs": 1800.0,
        "expenses_total": 550.0,
        "net_profit": 650.0,
        "margin_pct": 21.67,
    }

    missing = client.get("/api/analytics/sales/999999/drilldown")
    assert missing.status_code == 404


def test_sale_rejected_with_422_when_insufficient_stock(client: TestClient) -> None:
    meta = client.get("/api/meta").json()
    prod_a_id = next(p["id"] for p in meta["products"] if p["sku"] == "SKU-A")
    wb_id = next(m["id"] for m in meta["marketplaces"] if m["code"] == "wb")

    # Товар А only has 1 unit left; requesting 3 units must fail with 422 and rollback cleanly
    resp = client.post(
        "/api/sales",
        json={
            "sale_date": "2026-12-07",
            "marketplace_id": wb_id,
            "product_id": prod_a_id,
            "quantity": 3,
            "unit_price": 1500.0,
            "commission": 150.0,
            "logistics": 50.0,
            "advertising": 50.0,
        },
    )
    assert resp.status_code == 422
    detail = resp.json()["detail"]
    assert detail["error"] == "insufficient_stock"
    assert detail["requested_qty"] == 3
    assert detail["available_qty"] == 1
    assert detail["shortage_qty"] == 2
    assert "Недостаточно остатков" in detail["message"]

    # Confirm DB was cleanly rolled back
    overview = client.get("/api/analytics/overview").json()
    assert len(overview["sales"]) == 3
    assert overview["kpi"]["net_profit"] == 1610.0


def test_insights_and_demo_reset(client: TestClient) -> None:
    insights_resp = client.get("/api/analytics/insights")
    assert insights_resp.status_code == 200
    insights = insights_resp.json()

    assert insights["mode"] == "deterministic"
    assert "1 610 ₽" in insights["summary"]
    categories = {item["category"] for item in insights["items"]}
    assert "driver" in categories
    assert "margin" in categories
    assert "expenses" in categories
    assert "cost_inflation" in categories
    assert "inventory" in categories

    # Mutate data, then call /api/demo/reset and verify exact restoration
    meta = client.get("/api/meta").json()
    prod_a_id = next(p["id"] for p in meta["products"] if p["sku"] == "SKU-A")
    client.post(
        "/api/receipts",
        json={
            "receipt_date": "2026-12-02",
            "product_id": prod_a_id,
            "quantity": 2,
            "unit_cost": 500.0,
        },
    )
    assert client.get("/api/analytics/overview").json()["kpi"]["total_purchased_value"] == 7800.0

    reset_resp = client.post("/api/demo/reset")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["status"] == "reset"

    restored = client.get("/api/analytics/overview").json()
    assert restored["kpi"]["revenue"] == 6900.0
    assert restored["kpi"]["cogs"] == 4000.0
    assert restored["kpi"]["net_profit"] == 1610.0
    assert restored["kpi"]["inventory_value"] == 2800.0


def test_alembic_migration_runs_cleanly_on_sqlite(tmp_path: Path, monkeypatch) -> None:
    backend_dir = Path(__file__).resolve().parents[1]
    db_file = tmp_path / "alembic_smoke.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    from app import config as app_config

    monkeypatch.setattr(app_config.settings, "database_url", db_url)

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "head")
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")


def test_cors_origins_parses_comma_separated_env(monkeypatch) -> None:
    from app.config import Settings

    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:8080, http://localhost:5173")
    parsed = Settings(_env_file=None)
    assert parsed.cors_origins == ["http://localhost:8080", "http://localhost:5173"]

    monkeypatch.setenv("CORS_ORIGINS", '["https://expim.internal","http://localhost:8080"]')
    parsed_json = Settings(_env_file=None)
    assert parsed_json.cors_origins == ["https://expim.internal", "http://localhost:8080"]


def test_insights_handles_loss_making_slice(client: TestClient) -> None:
    meta = client.get("/api/meta").json()
    prod_a_id = next(p["id"] for p in meta["products"] if p["sku"] == "SKU-A")
    wb_id = next(m["id"] for m in meta["marketplaces"] if m["code"] == "wb")

    # Add a deliberately loss-making sale on 2026-12-09 (rev 500, COGS 1000, exp 200 -> net -700)
    resp = client.post(
        "/api/sales",
        json={
            "sale_date": "2026-12-09",
            "marketplace_id": wb_id,
            "product_id": prod_a_id,
            "quantity": 1,
            "unit_price": 500.0,
            "commission": 100.0,
            "logistics": 50.0,
            "advertising": 50.0,
        },
    )
    assert resp.status_code == 201
    assert resp.json()["net_profit"] == -700.0

    insights = client.get(
        "/api/analytics/insights",
        params={"date_from": "2026-12-09", "date_to": "2026-12-09"},
    ).json()
    severities = {item["severity"] for item in insights["items"]}
    assert "critical" in severities
    assert not any(item["category"] == "driver" for item in insights["items"])
