# Ладушкоff · Telegram Mini App (DEMO)

Интерактивный концепт Telegram Mini App и бота для пекарни-кондитерской **«Ладушкоff»** (Москва, Жулебино, ул. Авиаконструктора Миля, 4/1). Сделан, чтобы показать потенциальному заказчику до заключения договора.

> ⚠️ **Демонстрационный концепт.** Не является официальным сервисом кондитерской «Ладушкоff».
> Ассортимент, цены, сроки и интервалы получения — **демонстрационные** (`shared/catalog.json`), иллюстрации товаров нарисованы (SVG).
> Реальные заказы и платежи не принимаются: каждая заявка помечается как демо — в приложении, в боте и в админ-панели.

<p>
<img src="docs/screenshots/home.png" width="190" alt="Главная">
<img src="docs/screenshots/constructor.png" width="190" alt="Конструктор торта">
<img src="docs/screenshots/checkout.png" width="190" alt="Оформление">
<img src="docs/screenshots/order.png" width="190" alt="Статус заявки">
<img src="docs/screenshots/admin-stats.png" width="190" alt="Статистика в админ-панели">
<img src="docs/screenshots/home-dark.png" width="190" alt="Тёмная тема">
</p>

## Что умеет

**Клиент (Mini App):** главная страница, каталог с категориями и поиском, избранное, карточка товара (торт на вес: 1–3 кг; штучные товары), корзина, **конструктор торта** (размер, 1–2 яруса, бисквит, начинка, покрытие, декор, надпись; живой предпросмотр и цена), выбор даты с учётом срока изготовления, интервал получения, самовывоз (доставка включается в админке после согласования), комментарий, статус заявки с таймлайном, отмена новой заявки, страница «О кондитерской», светлая и тёмная темы.

**Бот (aiogram 3):** приветствие с кнопкой открытия Mini App и кнопкой меню, статус заявок (`/status`), частые вопросы, связь с администратором (сообщение пересылается в чат админа, ответ реплаем уходит клиенту), уведомления о новой заявке и смене статуса.

**Админ-панель (в том же Mini App, `#/admin`):** заявки с фильтром по статусу и поиском, карточка заявки и смена статуса, товары (добавление, редактирование, удаление, быстрая правка цены, переключатель наличия, загрузка фото), статистика (KPI, заявки за 14 дней, статусы, популярные товары), настройки (приём заявок, доставка).

## Стек

| Слой | Технологии |
|---|---|
| Mini App | React 18 + TypeScript, Vite, Tailwind CSS, TanStack Query, Zustand, Framer Motion, Telegram Web Apps SDK |
| API | Python 3.12, FastAPI, SQLAlchemy 2 (async), Pydantic 2 |
| Бот | aiogram 3 (long polling) |
| БД | PostgreSQL 16 (локально и в тестах можно SQLite) |
| Инфраструктура | Docker Compose, nginx, Caddy (автоматический HTTPS) |

## Структура

```
.
├── shared/
│   ├── catalog.json          # ДЕМО-данные: магазин, категории, товары, конструктор, интервалы
│   └── pricing_cases.json    # общие тест-кейсы цен (backend + frontend)
├── backend/
│   ├── app/
│   │   ├── main.py           # FastAPI: роутеры, rate limit, заголовки безопасности
│   │   ├── config.py         # настройки из переменных окружения
│   │   ├── telegram_auth.py  # проверка Telegram initData (HMAC-SHA256)
│   │   ├── deps.py           # текущий пользователь, права администратора
│   │   ├── models.py         # таблицы БД
│   │   ├── schemas.py        # валидация входных данных
│   │   ├── pricing.py        # серверный расчёт цен
│   │   ├── ratelimit.py
│   │   ├── seed.py           # заполнение БД демо-данными
│   │   ├── routers/          # public.py, orders.py, admin.py
│   │   └── services/         # orders.py, notify.py, settings_store.py
│   ├── bot/                  # main.py (хендлеры), texts.py (тексты, FAQ)
│   ├── tests/                # pytest: API, авторизация, цены, бот
│   ├── Dockerfile
│   └── requirements*.txt
├── frontend/
│   ├── src/
│   │   ├── api/              # типы, HTTP-клиент, mock-API для автономного демо, хуки
│   │   ├── components/       # UI-кит, карточки, навигация, art/ — SVG-иллюстрации
│   │   ├── pages/            # экраны клиента и admin/
│   │   ├── lib/              # telegram.ts (SDK), pricing, форматирование, тема
│   │   └── store/            # корзина, локальные настройки
│   ├── e2e/smoke.cjs         # сквозной сценарий в мобильном браузере (Playwright)
│   ├── nginx.conf, Dockerfile
├── demo/ladushkoff-demo.html # автономная демо-версия одним файлом (без сервера)
├── deploy/Caddyfile
├── docker-compose.yml
├── .env.example
└── docs/                     # DEPLOY.md, ADMIN.md, TESTING.md, COSTS.md
```

## Быстрый старт

### 1. Посмотреть демо без установки

Откройте `demo/ladushkoff-demo.html` в браузере (Chrome, Safari, Firefox; лучше в мобильном режиме DevTools, 390×844). Данные хранятся в браузере, админ-панель доступна по кнопке «Панель управления» на странице «О кондитерской» или по адресу `…/ladushkoff-demo.html#/admin`. Пересобрать: `cd frontend && npm run build:demo` → `frontend/dist-demo/index.html`.

### 2. Локальная разработка

Нужны Python 3.12+ и Node.js 20+.

```bash
# API (SQLite по умолчанию, данные заполняются автоматически)
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
DEMO_BROWSER_IS_ADMIN=true uvicorn app.main:app --reload --port 8000

# Mini App (в другом терминале) — http://localhost:5173, /api проксируется на :8000
cd frontend
npm install
npm run dev            # или npm run dev:mock — без бэкенда, на демо-данных в браузере

# Бот (нужен BOT_TOKEN; WEBAPP_URL — HTTPS-адрес, например туннель ngrok/cloudflared)
cd backend && BOT_TOKEN=... WEBAPP_URL=https://... ADMIN_IDS=... ADMIN_CHAT_ID=... python -m bot.main
```

Чтобы открыть Mini App внутри Telegram при локальной разработке, нужен публичный HTTPS-адрес: например `cloudflared tunnel --url http://localhost:5173` — полученный адрес укажите в `WEBAPP_URL`.

### 3. Docker (как на сервере)

```bash
cp .env.example .env      # заполните BOT_TOKEN, WEBAPP_URL, ADMIN_IDS, ADMIN_CHAT_ID, POSTGRES_PASSWORD
docker compose up -d --build                  # db + api + bot + web на :8080
docker compose --profile https up -d --build  # + Caddy с HTTPS для DOMAIN
```

Подробно — [docs/DEPLOY.md](docs/DEPLOY.md).

## Переменные окружения

Полный список с комментариями — в [`.env.example`](.env.example). Ключевые:

| Переменная | Назначение |
|---|---|
| `APP_MODE` | `demo` (по умолчанию) или `production` |
| `BOT_TOKEN` | токен бота; нужен и API (проверка initData, уведомления) |
| `WEBAPP_URL` | HTTPS-адрес Mini App для кнопок бота |
| `ADMIN_IDS` | Telegram ID администраторов через запятую |
| `ADMIN_CHAT_ID` | куда присылать заявки и вопросы клиентов |
| `DEMO_ALLOW_BROWSER` / `DEMO_BROWSER_IS_ADMIN` | доступ из обычного браузера в DEMO (для показа заказчику) |

## Тесты и проверки

```bash
cd backend && . .venv/bin/activate
ruff check app bot tests && mypy app bot && pytest -q
TEST_DATABASE_URL=postgresql+asyncpg://user:pass@localhost:5432/test pytest -q   # на PostgreSQL

cd frontend
npm run typecheck && npm run lint && npm test && npm run build
npm run preview & node e2e/smoke.cjs        # нужен запущенный API
node e2e/smoke.cjs "file://$PWD/dist-demo/index.html"
```

Результаты прогона и список проверок, требующих реального Telegram и сервера, — [docs/TESTING.md](docs/TESTING.md).

## Безопасность

- Токены и ключи — только в переменных окружения на сервере; `.env` в `.gitignore`.
- Каждый запрос к API проверяет Telegram `initData` (HMAC-SHA256 от токена бота, срок жизни 24 ч). В `production` без валидной подписи — 401.
- Права администратора — только по `ADMIN_IDS` (в `demo` дополнительно можно включить браузерный доступ для показа).
- Цены всегда пересчитываются на сервере; цене с клиента не доверяем.
- Защита от дублей: ключ идемпотентности на каждое оформление + уникальный индекс в БД + обработка гонки параллельных запросов.
- Rate limit: 120 запросов/мин на IP, 5 заявок/мин на пользователя.
- Валидация входных данных (Pydantic), очистка управляющих символов, экранирование HTML в сообщениях бота, проверка сигнатуры загружаемых изображений (JPG/PNG/WebP, до 3 МБ).
- Минимум персональных данных: имя и телефон только для заявки; банковские данные не собираются и не хранятся.
- HTTPS через Caddy (Let's Encrypt) — Telegram открывает Mini App только по HTTPS.

## Документация

- [docs/DEPLOY.md](docs/DEPLOY.md) — развёртывание на сервере, настройка бота, резервные копии, переход в PRODUCTION
- [docs/ADMIN.md](docs/ADMIN.md) — инструкция для администратора
- [docs/TESTING.md](docs/TESTING.md) — отчёт о тестировании
- [docs/COSTS.md](docs/COSTS.md) — ежемесячные расходы и возможные интеграции
