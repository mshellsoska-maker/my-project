# Развёртывание

## 1. Что понадобится

- VPS с Ubuntu 22.04/24.04: 1 vCPU, 1–2 ГБ RAM, 15+ ГБ диска (для этой нагрузки достаточно).
- Домен (или поддомен), например `app.example.ru`, с A-записью на IP сервера.
- Бот, созданный в [@BotFather](https://t.me/BotFather).

## 2. Создание бота

1. В @BotFather: `/newbot` → имя и username → получите **токен** (`BOT_TOKEN`).
2. `/setdescription`, `/setabouttext`, `/setuserpic` — оформление (в DEMO обязательно укажите, что это демонстрационный концепт).
3. Кнопку меню «Заказать» бот ставит сам при запуске, если задан `WEBAPP_URL` (HTTPS).
4. По желанию: `/newapp` — прямая ссылка на Mini App вида `t.me/<bot>/<app>`, укажите тот же `WEBAPP_URL`.
5. Узнайте свой Telegram ID (например, у @userinfobot) → `ADMIN_IDS`.
6. Чат для уведомлений `ADMIN_CHAT_ID`: ваш ID (личка с ботом — сначала нажмите /start) или ID группы администраторов (добавьте бота в группу; ID группы начинается с `-100…`). Чтобы бот видел ответы в группе, отключите ему Privacy mode (`/setprivacy` → Disable) или отвечайте реплаем на его сообщения.

## 3. Установка на сервер

```bash
# Docker
curl -fsSL https://get.docker.com | sh

# Код
git clone <repo-url> ladushkoff && cd ladushkoff
cp .env.example .env
nano .env
```

Заполните в `.env`:

```env
APP_MODE=demo                 # для показа; для работы — production (см. раздел 6)
BOT_TOKEN=123456:ABC...
WEBAPP_URL=https://app.example.ru
ADMIN_IDS=111111111
ADMIN_CHAT_ID=111111111
POSTGRES_PASSWORD=<длинный случайный пароль>   # openssl rand -hex 24
DOMAIN=app.example.ru
DEMO_BROWSER_IS_ADMIN=false
```

Запуск с автоматическим HTTPS:

```bash
docker compose --profile https up -d --build
docker compose ps
docker compose logs -f api bot
```

Проверка: `https://app.example.ru/api/health` → `{"ok":true}`; в боте `/start` → «Открыть приложение».

Если HTTPS уже обеспечивает хостинг или свой nginx — запускайте без профиля `https`: сервис `web` слушает `WEB_PORT` (по умолчанию 8080), проксируйте на него.

## 4. Обновление

```bash
git pull
docker compose --profile https up -d --build
```

Схема БД создаётся автоматически при первом запуске (`create_all`). Перед изменением моделей в PRODUCTION подключите миграции Alembic (см. раздел 6).

## 5. Резервные копии

```bash
# ежедневный дамп в 03:30 (crontab -e)
30 3 * * * cd /root/ladushkoff && docker compose exec -T db pg_dump -U ladushkoff ladushkoff | gzip > /root/backups/db-$(date +\%F).sql.gz && find /root/backups -mtime +14 -delete
```

Восстановление: `gunzip -c db-2026-12-01.sql.gz | docker compose exec -T db psql -U ladushkoff ladushkoff`.
Загруженные фото лежат в томе `media` (`docker run --rm -v ladushkoff_media:/m -v $PWD:/b alpine tar czf /b/media.tgz -C /m .`).

## 6. Переход из DEMO в PRODUCTION (чек-лист)

- [ ] Согласовать с заказчиком ассортимент, цены, сроки изготовления, интервалы, часы работы, условия доставки и тексты FAQ; заменить данные в `shared/catalog.json` (до первого запуска) или через админ-панель.
- [ ] Загрузить реальные фотографии товаров (админка → Товары → Загрузить фото).
- [ ] `APP_MODE=production`, `DEMO_ALLOW_BROWSER=false`, `DEMO_BROWSER_IS_ADMIN=false`.
- [ ] Очистить демо-заявки: `docker compose exec db psql -U ladushkoff -c "TRUNCATE orders, order_items, order_events RESTART IDENTITY CASCADE;"`.
- [ ] Подключить Alembic для миграций схемы.
- [ ] Политика обработки персональных данных (имя, телефон) и ссылка на неё в форме оформления.
- [ ] Настроить резервные копии и мониторинг (например, Uptime Kuma или UptimeRobot на `/api/health`).
- [ ] Оплата — только после согласования (см. `docs/COSTS.md`).

## 7. Масштабирование

Текущая конфигурация рассчитана на один экземпляр API: ограничение частоты запросов и состояния диалогов бота хранятся в памяти процесса. Для нескольких экземпляров: Redis для rate limit и `RedisStorage` для FSM aiogram, бот на webhook.
