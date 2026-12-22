# Задание №1. Архитектура системы и структура данных

> **Контекст:** Основа внутренней ERP / системы управленческой аналитики **EXPIM** для товарного бизнеса на **Ozon** и **Wildberries**. Система проектируется как модульное финансово-товарное ядро, способное безопасно пересчитывать себестоимость по методу **FIFO** (включая обновления маркетплейсов задним числом) и поэтапно подключать новые бизнес-модули (WMS, закупки, репрайсинг, ИИ-агенты) без переработки базы данных и ядра учёта.
>
> Связанные артефакты репозитория:
> - Производственный DDL PostgreSQL 16: [`sql/schema.sql`](../sql/schema.sql)
> - Отчётный SQL-запрос P&L и остатков: [`sql/reporting_pnl.sql`](../sql/reporting_pnl.sql)
> - Журнал архитектурных решений (ADR): [`docs/hypotheses-and-decisions.md`](./hypotheses-and-decisions.md)

---

## 1. Основные сущности доменной модели и их взаимосвязи

Ядро разделено на три слоя данных: **нормативно-справочный (Master Data)**, **неизменяемые операционные факты (Operational Ledger)** и **детерминированные расчётные проекции (Derived Projections)**.

| Слой | Таблица | Назначение и ключевая роль |
|---|---|---|
| **Master Data** | `products` | Канонический внутренний справочник товаров компании (`id`, `sku`, `name`, `category`). Единственный источник правды для складского и финансового учёта. |
| **Master Data** | `marketplaces` | Справочник каналов продаж (`ozon`, `wb`, в перспективе Яндекс Маркет, B2B/опт). |
| **Master Data** | `product_marketplace_listings` | Таблица маппинга «один внутренний товар ↔ N внешних карточек на маркетплейсах» с уникальным ключом `(marketplace_id, external_id)`. |
| **Integration** | `sync_batches` | Аудит и идемпотентность загрузок из API маркетплейсов (период, тип отчёта, статус, `payload_hash`). |
| **Operational Ledger** | `purchase_receipts` | Факты поступлений (партии/лоты закупки): дата, товар, количество, цена закупки `NUMERIC(14,2)`, ссылка на первичный документ (`external_ref`). |
| **Operational Ledger** | `sales` | Факты продаж с маркетплейсов (`marketplace_id`, `product_id`, `sale_date`, `quantity`, `unit_price`, `status`, `version`, `external_order_id`). |
| **Operational Ledger** | `expenses` | Финансовые расходы: прямые транзакционные (`sale_id IS NOT NULL` — комиссия, прямая логистика, атрибутированная реклама) и косвенные (`sale_id IS NULL` — хранение, штрафы, брендовая реклама). |
| **Derived Projection** | `fifo_allocations` | Детерминированная таблица списаний FIFO (`sale_id ↔ receipt_id`, `quantity`, `unit_cost`, вычисляемое хранимое поле `total_cost`). Полностью пересобирается движком при любом изменении хронологии товара. |

### Зачем канонический `product_id` отделён от идентификаторов Ozon и Wildberries

На практике один физический товар имеет разные и нестабильные внешние идентификаторы:
- на **Ozon** — `product_id`, `sku` (FBO/FBS разные SKU!), `offer_id`;
- на **Wildberries** — `nmID` (артикул WB), `chrtID` (размер), `barcode` (баркод), `vendorCode` (артикул продавца);
- при пересоздании карточки или продаже в нескольких комплектациях к одному `products.id` может быть привязано несколько листингов на одной и той же площадке.

Развязка через `product_marketplace_listings` с ограничением `UNIQUE (marketplace_id, external_id)` решает три задачи:
1. **Единая воронка FIFO по товару:** закупки приходят на канонический `product_id` (например, `SKU-A` / «Товар А»), а продажи с Ozon (`OZ-100451`) и WB (`WB-8841201`) списывают себестоимость из **общего пула партий** в строгом хронологическом порядке.
2. **Консолидированный P&L:** сравнение эффективности одного и того же SKU на Ozon против WB выполняется простым `GROUP BY product_id, marketplace_id` без ручного склеивания артикулов в отчётах.
3. **Защита от смены карточек:** перепривязка или архивация внешнего листинга (`is_active = FALSE`) не ломает историческую себестоимость и прошлые продажи.

---

## 2. Архитектура системы

Система проектируется как **модульный монолит с чёткими доменными границами и асинхронной шиной событий (Transactional Outbox)** — это даёт скорость разработки и строгую ACID-консистентность финансовых данных на старте, при этом позволяя выносить тяжёлые воркеры и новые модули в отдельные сервисы по мере роста.

```mermaid
flowchart TD
    subgraph EXT["Внешние источники и каналы"]
        OZ["Ozon Seller & Performance API"]
        WB["Wildberries Marketplace & Statistics API"]
        SUP["Учёт закупок / 1С / Поставщики"]
    end

    subgraph CONN["Слой коннекторов (Ingestion Workers)"]
        SCHED["Планировщик синка (Cron / Temporal / Arq)"]
        RL["Rate Limiter (Token Bucket + Backoff)"]
        OZW["Ozon Connector Worker"]
        WBW["WB Connector Worker"]
        RAW["Staging: raw_marketplace_events (JSONB + SHA-256)"]
        QUAR["Карантин несопоставленных SKU (unmapped_marketplace_items)"]
    end

    subgraph CORE["Ядро учёта и доменная логика (FastAPI / Python)"]
        NORM["Нормализатор и дедупликатор фактов"]
        FIFO["FIFO Recalculation Engine (pg_advisory_xact_lock)"]
        INV["Валидатор инвариантов (Conservation Law)"]
        OUTBOX_PUB["Outbox Relay Publisher"]
        API["REST API & BFF (FastAPI + OpenAPI + P&L SQL)"]
        DIGEST["AI Executive Digest (Deterministic + LLM Hook)"]
    end

    subgraph DB["PostgreSQL 16 (System of Record)"]
        OPS["Операционные факты: products, purchase_receipts, sales, expenses, sync_batches"]
        PROJ["Расчётные проекции: fifo_allocations, daily_product_mp_pnl / MatViews"]
        OUTBOX["Таблица outbox_events (Transactional Outbox)"]
    end

    subgraph UI["Интерфейс собственника"]
        NGX["Nginx Reverse Proxy"]
        SPA["Executive Dashboard (React 19 + TS + Recharts)"]
    end

    subgraph BUS["Шина событий и подключаемые модули"]
        EVBUS["Event Bus (NATS JetStream / RabbitMQ / Kafka)"]
        WMS["Модуль WMS (Склады и локации FBO/FBS)"]
        PROC["Модуль закупок (Прогноз спроса и PO)"]
        REPR["Модуль репрайсинга (Контроль мин. маржи)"]
        AIAG["ИИ-агенты (Алерты, root-cause, черновики заказов)"]
    end

    SCHED --> RL
    RL --> OZW
    RL --> WBW
    OZ <--> OZW
    WB <--> WBW
    OZW --> RAW
    WBW --> RAW
    RAW --> NORM
    SUP --> NORM
    NORM -->|"SKU не найден"| QUAR
    NORM -->|"Валидный факт"| OPS

    NORM --> FIFO
    FIFO <--> OPS
    FIFO --> PROJ
    FIFO --> INV
    FIFO -->|"В той же ACID-транзакции"| OUTBOX

    OUTBOX --> OUTBOX_PUB
    OUTBOX_PUB --> EVBUS

    OPS --> API
    PROJ --> API
    API --> DIGEST
    API <--> NGX
    NGX <--> SPA

    EVBUS --> WMS
    EVBUS --> PROC
    EVBUS --> REPR
    EVBUS --> AIAG

    WMS -.->|"События приёмки"| NORM
    PROC -.->|"Read-only API / Views"| API
    REPR -.->|"Read-only API / Views"| API
    AIAG -.->|"Read-only API / Tools"| API
```

### Ключевые архитектурные решения (обоснование)
- **PostgreSQL 16 как единый финансовый System of Record:** строгие `NUMERIC(14, 2)` без потерь точности `float`, `CHECK`-ограничения на уровне СУБД (включая `CHECK (total_cost >= 0 AND total_cost = quantity * unit_cost)` для гарантированной консистентности `fifo_allocations`), транзакционные advisory-блокировки по ключу товара.
- **Разделение OLTP-записи и аналитического чтения:** ядро рассчитывает `fifo_allocations` при изменении фактов, а аналитические запросы ([`sql/reporting_pnl.sql`](../sql/reporting_pnl.sql)) читают уже готовые аллокации с предагрегацией по `sale_id` (исключая декартово размножение строк при джойне `sales × fifo_allocations × expenses`).
- **Изоляция коннекторов через Staging (`raw_marketplace_events`):** изменения формата API Ozon или WB не роняют финансовое ядро; сырые JSON-ответы можно безопасно перепроиграть после обновления парсера.

---

## 3. ER-диаграмма и структура базы данных

Диаграмма полностью соответствует производственной схеме [`sql/schema.sql`](../sql/schema.sql).

```mermaid
erDiagram
    products {
        bigint id PK "GENERATED BY DEFAULT AS IDENTITY"
        varchar sku UK "NOT NULL"
        varchar name "NOT NULL"
        varchar category
        boolean is_active "DEFAULT TRUE"
        timestamptz created_at
        timestamptz updated_at
    }

    marketplaces {
        bigint id PK "GENERATED BY DEFAULT AS IDENTITY"
        varchar code UK "ozon | wb"
        varchar name "NOT NULL"
        timestamptz created_at
    }

    product_marketplace_listings {
        bigint id PK "GENERATED BY DEFAULT AS IDENTITY"
        bigint product_id FK "REFERENCES products(id)"
        bigint marketplace_id FK,UK "UQ(marketplace_id, external_id)"
        varchar external_id UK "Ozon offer_id / WB nmID"
        varchar external_sku
        boolean is_active "DEFAULT TRUE"
        timestamptz created_at
    }

    sync_batches {
        bigint id PK "GENERATED BY DEFAULT AS IDENTITY"
        bigint marketplace_id FK "REFERENCES marketplaces(id)"
        varchar source_type "sales | finance_report | returns"
        date period_from "NOT NULL"
        date period_to "NOT NULL"
        varchar status "running | completed | failed"
        integer records_count "CHECK >= 0"
        varchar payload_hash "SHA-256"
        timestamptz started_at
        timestamptz finished_at
    }

    purchase_receipts {
        bigint id PK "GENERATED BY DEFAULT AS IDENTITY"
        bigint product_id FK "REFERENCES products(id)"
        date receipt_date "NOT NULL"
        integer quantity "CHECK > 0"
        numeric unit_cost "NUMERIC(14,2) CHECK >= 0"
        varchar supplier_note
        varchar external_ref UK
        timestamptz created_at
    }

    sales {
        bigint id PK "GENERATED BY DEFAULT AS IDENTITY"
        bigint marketplace_id FK,UK "UQ(marketplace_id, external_order_id)"
        bigint product_id FK "REFERENCES products(id)"
        date sale_date "NOT NULL"
        integer quantity "CHECK > 0"
        numeric unit_price "NUMERIC(14,2) CHECK >= 0"
        varchar status "completed | returned | cancelled"
        varchar external_order_id UK
        bigint sync_batch_id FK "REFERENCES sync_batches(id)"
        integer version "CHECK > 0"
        timestamptz created_at
        timestamptz updated_at
    }

    expenses {
        bigint id PK "GENERATED BY DEFAULT AS IDENTITY"
        bigint sale_id FK "NULLABLE, ON DELETE CASCADE"
        bigint marketplace_id FK,UK "UQ(marketplace_id, external_tx_id)"
        bigint product_id FK "NULLABLE"
        date expense_date "NOT NULL"
        varchar expense_type "commission | logistics | advertising | storage | penalty | other"
        numeric amount "NUMERIC(14,2) CHECK >= 0"
        varchar external_tx_id UK
        bigint sync_batch_id FK "REFERENCES sync_batches(id)"
        timestamptz created_at
    }

    fifo_allocations {
        bigint id PK "GENERATED BY DEFAULT AS IDENTITY"
        bigint sale_id FK,UK "UQ(sale_id, receipt_id), ON DELETE CASCADE"
        bigint receipt_id FK,UK "REFERENCES purchase_receipts(id)"
        bigint product_id FK "REFERENCES products(id)"
        integer quantity "CHECK > 0"
        numeric unit_cost "NUMERIC(14,2) CHECK >= 0"
        numeric total_cost "NUMERIC(14,2) CHECK (total_cost = quantity * unit_cost)"
        timestamptz allocated_at
    }

    products ||--o{ product_marketplace_listings : "маппится на площадки"
    marketplaces ||--o{ product_marketplace_listings : "имеет карточки"
    marketplaces ||--o{ sync_batches : "загружает батчи"
    products ||--o{ purchase_receipts : "поступает партиями"
    products ||--o{ sales : "продаётся"
    marketplaces ||--o{ sales : "фиксирует продажи"
    sync_batches ||--o{ sales : "источник синка"
    sales ||--o{ expenses : "прямые расходы заказа"
    marketplaces ||--o{ expenses : "начисляет расходы"
    products ||--o{ expenses : "расходы на SKU"
    sync_batches ||--o{ expenses : "источник синка"
    sales ||--o{ fifo_allocations : "списывает партии"
    purchase_receipts ||--o{ fifo_allocations : "расходуется по FIFO"
    products ||--o{ fifo_allocations : "разрез товара"
```

### Индексная стратегия (`sql/schema.sql`)
- `idx_receipts_product_date_id (product_id, receipt_date, id)` — последовательное сканирование партий товара при пересчёте FIFO без сортировки в памяти.
- `idx_sales_product_date_id (product_id, sale_date, id) WHERE status = 'completed'` — частичный индекс: отменённые и возвращённые заказы исключаются из горячего пути пересчёта FIFO.
- `idx_sales_date_mp_product (sale_date, marketplace_id, product_id)` — быстрый срез управленческой отчётности по периоду, каналу и товару.
- `idx_expenses_sale_id (sale_id)` и `idx_expenses_date_mp_product (expense_date, marketplace_id, product_id)` — эффективная предагрегация прямых и косвенных расходов.
- `idx_fifo_sale_id`, `idx_fifo_receipt_id`, `idx_fifo_product_id` — быстрый drill-down по продаже, расчёт остатков на дату `as_of` и массовое удаление/перезапись аллокаций одного товара.

---

## 4. Связь поступлений, продаж, возвратов, расходов и расчёт FIFO

### Почему «неизменяемые факты + пересчитываемая проекция», а не мутируемое поле `remaining_qty`

Наивный подход — хранить в `purchase_receipts` колонку `remaining_qty` и уменьшать её в момент прихода продажи. Этот подход **неизбежно разрушает учёт** в e-commerce, потому что маркетплейсы присылают корректировки задним числом, а бухгалтерия заносит приходные накладные с задержкой. Если 05.12 прошла продажа, а 08.12 в систему внесли поступление от 02.12 по более низкой цене, инкрементальный счётчик уже «забыл» правильный порядок слоёв.

В EXPIM применяется схема **Immutable Facts + Derived `fifo_allocations` Projection**:
1. Все входные операции (`purchase_receipts`, `sales`, `expenses`) пишутся как факты с бизнес-датой.
2. Таблица `fifo_allocations` является полностью воспроизводимой функцией от хронологии конкретного `product_id`.
3. Любое добавление или изменение поступления/продажи (включая ретроактивную дату) запускает `FifoEngine.recalculate_product(product_id)` внутри одной ACID-транзакции под эксклюзивной блокировкой товара `pg_advisory_xact_lock(product_id)`.

```mermaid
sequenceDiagram
    autonumber
    actor Caller as Пользователь / Sync Worker
    participant API as FastAPI Service
    participant FIFO as FifoEngine
    participant PG as PostgreSQL 16

    Caller->>API: POST /api/receipts или /api/sales (в т.ч. задним числом)
    API->>PG: BEGIN TRANSACTION
    API->>PG: SELECT pg_advisory_xact_lock(product_id)
    Note over PG: Сериализация только по одному product_id (другие товары пишутся параллельно)
    API->>PG: INSERT fact (purchase_receipts или sales + expenses)

    API->>FIFO: recalculate_product(product_id)
    FIFO->>PG: SELECT receipts ORDER BY receipt_date, id
    FIFO->>PG: SELECT completed sales ORDER BY sale_date, id
    FIFO->>FIFO: Хронологический проход по партиям (receipt_date <= sale_date)

    alt Недостаточно остатка на дату продажи
        FIFO-->>API: InsufficientStockError (точный дефицит шт)
        API->>PG: ROLLBACK
        API-->>Caller: 422 Unprocessable Entity (данные не повреждены)
    else Остатков достаточно
        FIFO->>PG: DELETE FROM fifo_allocations WHERE product_id = :pid
        FIFO->>PG: BULK INSERT новые fifo_allocations
        FIFO->>FIFO: Проверка Conservation Law (Закупки == COGS + Остатки)
        API->>PG: INSERT outbox_events (FifoRecalculated)
        API->>PG: COMMIT (автоматическое снятие advisory-лока)
        API-->>Caller: 201 Created + актуальные COGS, прибыль, остатки
    end
```

### Семантика периода и хронологии
- FIFO **всегда** рассчитывается по **полной хронологии** товара от первой партии до последней продажи.
- Фильтр периода `[date_from, date_to]` в отчётности ([`sql/reporting_pnl.sql`](../sql/reporting_pnl.sql)) накладывается **после** расчёта аллокаций: в P&L попадают продажи с `sale_date BETWEEN date_from AND date_to`, сохраняя их истинную историческую себестоимость.
- Остатки на складе оцениваются на срез конца периода (`as_of = date_to`): все поступления `receipt_date <= as_of` минус аллокации продаж `sale_date <= as_of`.

### Обработка возвратов в продакшене
В полной версии системы возврат фиксируется как отдельное связанное событие (ссылка на исходную продажу `parent_sale_id` + дата возврата + физический статус товара), причём финансовая логика ветвится в зависимости от состояния возвращённой единицы:
1. **Годный возврат (возвращается в продажу на склад МП/свой склад):**
   - Исходная продажа сторнируется (или создаётся событие возврата с отрицательной выручкой).
   - Себестоимость восстанавливается строго по **исходной цене списанного слоя** (создаётся возвратный слой / contra-COGS проводка со ссылкой на исходный `fifo_allocations.unit_cost`), чтобы повторная продажа этой единицы унаследовала её реальную закупочную цену, а не искажала среднюю.
   - Обратная логистика и платная обработка возврата маркетплейсом записываются в `expenses` (`expense_type = 'logistics'`), уменьшая итоговую прибыль.
2. **Брак / повреждение / утилизация (не возвращается в продаваемый остаток):**
   - Свободный остаток **не увеличивается**.
   - Себестоимость единицы не возвращается на склад, а переклассифицируется в убыток от списания (`write_off_loss`) плюс стоимость утилизации/обратной логистики в `expenses`.

### Привязка расходов и Закон сохранения стоимости (Conservation Law)
- **Прямые расходы** (комиссия, логистика доставки, атрибутированная реклама) привязываются к `expenses.sale_id`, обеспечивая прозрачный drill-down до рубля по каждой продаже.
- **Косвенные расходы** (`expenses.sale_id IS NULL`: хранение на складах МП, брендовая реклама, штрафы) распределяются на уровне аналитической витрины по драйверам аллокации (пропорционально выручке, штукам или литражу SKU).
- **Инвариант контроля (Conservation Law):** для каждого товара и всего портфеля в любой момент времени после `COMMIT` обязано выполняться тождество:

$$\sum_{i} \text{Закупки}_i = \sum_{j} \text{FIFO COGS}_j + \sum_{k} \text{Стоимость остатков}_k$$

На эталонных данных задания EXPIM:
- Закупки: `1 × 800 + 3 × 1 000 + 5 × 600 = 6 800 ₽`
- FIFO COGS: `(1 × 800 + 1 × 1 000) + (1 × 1 000) + (2 × 600) = 4 000 ₽`
- Остатки: `1 × 1 000 + 3 × 600 = 2 800 ₽`
- Проверка: `6 800 ₽ == 4 000 ₽ + 2 800 ₽` (расхождение `0,00 ₽`).

---

## 5. Интеграция с API Ozon и Wildberries

Интеграционный контур строится по принципу **ELT с промежуточным сырым слоем и строгой идемпотентностью**:

1. **Гибридная модель получения данных (Pull + Webhooks):**
   - **Основной источник правды — периодический Pull-синк** по расписанию (оперативные заказы каждые 15–30 минут + ежедневное скользящее окно 7–35 дней для финальных финансовых отчётов реализации Ozon/WB, где комиссии, логистика и корректировки финализируются с задержкой).
   - **Webhooks (push-уведомления Ozon)** используются только как ускоритель (триггер внеочередного опроса по конкретному `posting_number`), но никогда как единственный канал доставки из-за риска потери вебхуков.
2. **Сырой буфер (`raw_marketplace_events`):**
   - Каждый ответ API сначала сохраняется «как есть» в JSONB с метаданными (`marketplace_id`, `endpoint`, `period`, `received_at`, `payload_hash`).
   - Это даёт полную **воспроизводимость (replayability)**: если Ozon изменит классификацию новой услуги или мы обнаружим баг в парсере, данные переразбираются локально без повторного выбивания квот API маркетплейса.
3. **Идемпотентность на уровне БД:**
   - Продажи: `UNIQUE (marketplace_id, external_order_id)` (`uq_sales_mp_external_order`).
   - Финансовые транзакции/расходы: `UNIQUE (marketplace_id, external_tx_id)` (`uq_expenses_mp_external_tx`).
   - Батчи загрузки: `sync_batches` фиксирует `payload_hash` (SHA-256) — повторный неизменённый пакет игнорируется без лишней нагрузки на БД и FIFO.
4. **Защита от лимитов API (Rate Limiting & Backoff):**
   - Персональный **Token Bucket** в Redis на каждую пару `(marketplace_id, api_token_group)` с учётом жёстких лимитов WB (`429 Too Many Requests` на статистике) и квот Ozon.
   - Экспоненциальный backoff с jitter, circuit breaker при массовых 5xx маркетплейса и Dead-Letter Queue (DLQ) для проблемных пакетов.
5. **Маппинг SKU и карантин (`unmapped_marketplace_items`):**
   - Если в продажах появился новый внешний артикул (`offer_id` / `nmID`), ещё не привязанный в `product_marketplace_listings`, воркер **не роняет загрузку и не теряет деньги**: запись паркуется в таблице карантина с алертом ответственному менеджеру. После привязки SKU к каноническому `product_id` карантинные события автоматически догружаются в `sales`/`expenses` и запускают пересчёт FIFO.

---

## 6. Модульная расширяемость без переработки ядра

Чтобы подключать новые направления (склад, закупки, ценообразование, ИИ-агенты) без модификации таблиц `purchase_receipts`, `sales`, `fifo_allocations`, ядро экспортирует **три стабильных контракта**:

1. **Transactional Outbox + Доменные события:** в той же транзакции, где обновляется состояние БД, ядро пишет событие в `outbox_events`. Отдельный relay-процесс гарантирует доставку (at-least-once) в шину событий (`NATS JetStream` / `RabbitMQ` / `Kafka`):
   - `ReceiptRecorded` (`product_id`, `receipt_id`, `quantity`, `unit_cost`, `receipt_date`)
   - `SaleSynced` (`sale_id`, `product_id`, `marketplace_id`, `quantity`, `revenue`, `status`)
   - `FifoRecalculated` (`product_id`, `affected_date_from`, `new_cogs_delta`, `remaining_qty`, `remaining_value`)
   - `LowStockDetected` (`product_id`, `remaining_qty`, `days_of_supply`)
2. **Стабильные Read-контракты:** версионируемые SQL-представления (`v_product_pnl`, `v_inventory_lots`) и OpenAPI/REST эндпоинты (`/api/v1/...`). Новые модули не обращаются к внутренним таблицам ядра напрямую «на запись».
3. **Изоляция схем модулей:** каждый новый модуль владеет собственной схемой БД (`wms.*`, `procurement.*`, `pricing.*`, `ai.*`) и ссылается на ядро только по неизменным `product_id` и `marketplace_id`.

### Примеры подключения будущих модулей без правок ядра

| Будущий модуль | Как подключается к ядру | Что потребляет / что порождает |
|---|---|---|
| **Складской учёт (WMS)** | Собственные таблицы локаций и перемещений (`wms.warehouses`, `wms.stock_movements`: свой склад / в пути / FBO Ozon / FBO WB). | Слушает `SaleSynced` (списание с FBO/FBS-локации); при приёмке поставки от поставщика вызывает команду ядра `POST /api/receipts` → порождает `ReceiptRecorded`. |
| **Закупки и прогнозирование спроса** | Подписчик событий + аналитический воркер. | Слушает `SaleSynced` и `LowStockDetected`, читает `v_inventory_lots` и скорость продаж (velocity), рассчитывает точку дозаказа (ROP) и формирует черновик заказа поставщику (PO). |
| **Автоматический репрайсинг** | Независимый сервис управления ценами на Ozon/WB. | Подписывается на `FifoRecalculated` (мгновенно узнаёт о переходе на более дорогую партию закупки!), пересчитывает минимальную безубыточную цену с учётом комиссий и обновляет цены через API площадок. |
| **ИИ-агенты и копайлоты** | Оркестратор с read-only инструментами (API/SQL-витрины) + human-in-the-loop для действий. | Реагирует на события (`LowStockDetected`, аномальное падение маржи), проводит root-cause анализ по drill-down расходам/партиям, формирует утренний Executive Digest и готовит черновики действий на согласование руководителю. |
