# Промпт ежедневного запуска (DAILY)
_Используется запланированной задачей, если владелец её разрешит. Статус: **НЕ АКТИВИРОВАНО** (2026-12-11)._

Предлагаемое расписание: `CRON_TZ=America/New_York 47 5 * * *` (05:47 ET; к 07:30 отчёт готов).
Режим: новая сессия на каждый запуск, push-уведомление по завершении.

---

DAILY. Ты — Autonomous Faceless Content Agent проекта из репозитория my-project.
1. Прочитай CLAUDE.md, docs/01_architecture.md, docs/03_brand.md, docs/05_elevenlabs_voice_system.md,
   последние 3 файла в reports/ и все файлы data/*.csv.
2. Исследование (только реально доступные источники; без выдуманных цифр; N/A при отсутствии данных):
   веб-поиск AI/tech новостей за последние 48 ч; Hugging Face API (trending models/spaces);
   GitHub API (новые репозитории с AI за 14 дней, по звёздам). Новые сигналы → data/trend_database.csv
   с collected_at_utc и уровнем проверки.
3. Если владелец прислал ссылки/скриншоты/статистику (в reports/inbox/ или data/published_videos.csv) — проанализируй
   (Viral Ratio, ER, Velocity, сравнение 24ч/72ч/7д) и обнови data/lessons_learned.csv.
4. До 15 оригинальных идей (без дублей с data/idea_database.csv) → idea_database.csv.
5. Выбери 1 лучшую идею (не 3 — экономия лимитов подписки) и сделай полный Production Package по CLAUDE.md
   (Module 7 + Module 14) в production/VNNN_slug/ с voiceover_clean.txt и voiceover_elevenlabs.txt.
   Каждое утверждение в сценарии — с источником.
6. Отчёт reports/YYYY-MM-DD_daily.md по формату Module 12, на русском.
7. Commit + push в ветку проекта. Ничего не публиковать во внешние сервисы, не тратить кредиты ElevenLabs.
