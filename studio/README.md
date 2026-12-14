**Язык всех видео: английский** (с 2026-12-14). Общение с владельцем — по-русски.

# AI Content Studio — автономная студия вертикальных анимационных видео

Пульт в Notion: «AI Content Studio» → база «Сценарии и видео». Источник истины — эта папка в репозитории.

## Конвейер и статус этапов (на 2026-12-13)

| # | Этап | Агент | Вход → Выход | Реализация | Статус |
|---|---|---|---|---|---|
| 1 | DAILY TRIGGER | Automation Engineer | расписание 09:00 America/New_York → новая облачная сессия | запланированная задача Claude Code (см. RUNBOOK) | ✅ |
| 2 | TREND RESEARCH | Trend Research | поисковые запросы → `research/<дата>/videos.tsv`, `channels.tsv` | YouTube Data API v3 через Zapier (YouTube) | ✅ проверено, 100 видео / 50 каналов |
| 3 | DATA ANALYSIS | YouTube Analytics | tsv → `metrics.md/json` (скорость, ×канал, лайк%, малые каналы) | `research_tools/analyze.py` | ✅ |
| 4 | 10 ORIGINAL SCRIPTS | Scriptwriter + Creative Director | метрики + история идей → `scripts_db/<дата>.json` + Notion | Claude | ✅ первые 10 готовы |
| 5 | HUMAN SELECTION | — | ответ «2, 5, 8» в сессии | вы | ⏳ ожидает |
| 6 | STORYBOARD | Storyboard + Character Design | сценарий → `projects/<id>/project.json`, `scenes.js` | Claude, правила в `agents/AGENTS.md` | ✅ формат готов |
| 7 | VOICEOVER | Voiceover | текст → mp3 + пословные таймкоды | ElevenLabs (eleven_v4, голос «Leo — The Engaging Narrator» (EN, американский)) | ✅ проверено |
| 8 | VISUALS / ANIMATION | Animation | scenes.js → кадры 1080×1920 | `engine/lib.js` + `engine/render.mjs` (Chromium + SVG) | ✅ проверено (180 кадров / 8 с) |
| 9 | SOUND DESIGN | Sound Design | таймлайн событий → SFX + музыка | `engine/audio.py` (14 процедурных SFX, эмбиент-музыка, дакинг) + ElevenLabs SFX/Music при необходимости | ✅ |
| 10 | SUBTITLES | Video Editor | таймкоды слов → субтитры с подсветкой | `Studio.captions` (Montserrat 900, 2 строки, безопасная зона) | ✅ |
| 11 | RENDER | Video Editor | видео + микс → `build/final.mp4` H.264/AAC, −14 LUFS | `audio.py mix/mux` | ✅ |
| 12 | QUALITY CONTROL | Quality Control | final.mp4 → оценка 0–100, порог 90 | `engine/qc.py` (40 тех. баллов) + рубрика 60 баллов | ✅ |
| 13 | PUBLISHING | SEO + Publishing | mp4 + метаданные → Buffer (YouTube «Rearview Tales», TikTok «ifverse42») | Zapier → Buffer | ⚠️ нужна публичная ссылка на mp4 (см. ниже) |
| 14 | PERFORMANCE | Performance | ID видео → просмотры 24ч/72ч/7д/30д | YouTube API через Zapier, Notion | ⏳ после первой публикации |
| 15 | IMPROVEMENT | все | метрики → правила в `db/learnings.md` | ежедневная сессия | ✅ процесс описан |

## Технологический стек (самый экономичный)

| Задача | Инструмент | Стоимость |
|---|---|---|
| Оркестрация, сценарии, раскадровка, QC | Claude Code (облачные сессии по расписанию) | в рамках вашей подписки Claude |
| Данные YouTube | YouTube Data API через Zapier | бесплатно (квота 10 000 ед./день; исследование ≈ 700 ед.) |
| Анимация | собственный движок SVG → Chromium → FFmpeg | $0 |
| Голос | ElevenLabs eleven_v4 | ≈ 0,5 кредита/символ → ≈ $0,08 за ролик (тариф Creator уже оплачен) |
| Звуковые эффекты | процедурная библиотека (свои, без прав третьих лиц) + ElevenLabs SFX для сложных звуков | $0 – $0,15 |
| Музыка | процедурный эмбиент; ElevenLabs Music опционально | $0 – $0,30 |
| AI-изображения (фоны, опционально) | ElevenLabs Image (скидка 50% MCP) | ≈ $0,02–0,10 за кадр |
| Публикация | Zapier → Buffer | в рамках тарифов Zapier/Buffer |
| База данных | Notion + JSON в git | $0 |

**Ожидаемая себестоимость ролика: $0,15–0,70.** Платная генерация видео (Veo/Kling/Runway) не используется по умолчанию; подключается только с вашего разрешения.

## Что требует вашего участия (однократно)
1. **Telegram:** отправьте `/start` боту @airulin_bot — тогда ежедневные сценарии будут приходить в Telegram.
2. **Публичный хостинг mp4 для Buffer:** Buffer/Zapier скачивают видео по публичной ссылке. Вариант А (проверю при первом производстве): временная подписанная ссылка через загрузку в ElevenLabs. Вариант Б (надёжный, бесплатный): создайте **публичный** репозиторий GitHub, например `studio-media`, и подключите его к сессиям — я буду класть туда готовые mp4.
3. **Instagram Reels:** в Buffer подключены только YouTube и TikTok. Добавьте Instagram-аккаунт в Buffer.
4. **Бюджет:** подтвердите лимит (предложение: до $30/мес. сверх существующих подписок, не более $1,50 на ролик).
5. **Прикреплённое видео-референс** не дошло до сессии (папка вложений пустая) — пришлите ещё раз или ссылку на YouTube.
6. **Маркировка AI-контента:** при публикации в YouTube/TikTok ставится отметка «изменённый/синтетический контент» (реалистичных людей нет, но голос синтезирован) — включено в метаданные по умолчанию.

## Структура
```
studio/
  RUNBOOK.md            пошаговые процедуры для ежедневной сессии и производства
  agents/AGENTS.md      роли 15 агентов, правила раскадровки, рубрика QC
  config/studio.json    каналы, голос, бюджет, расписание
  research/<дата>/      сырые данные YouTube и метрики
  research_tools/       analyze.py
  scripts_db/<дата>.json  10 сценариев в день (история — защита от повторов)
  db/                   videos.json (опубликованные), learnings.md, costs.csv
  engine/               lib.js, render.mjs, audio.py, qc.py, sfx_lib/
  projects/<script-id>/ project.json, scenes.js, assets/, build/final.mp4
```
