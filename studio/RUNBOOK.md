# RUNBOOK — ежедневная работа студии

Этот файл — инструкция для автоматической (ежедневной) сессии и для любой сессии, которая
продолжает производство. Конфигурация: `config/studio.json`. Роли и QC-рубрика: `agents/AGENTS.md`.

## Жёсткие правила
- **Все видео — на английском языке** (озвучка, субтитры, заголовки, описания, хэштеги). С владельцем общаться по-русски.
- Не выдумывать статистику. Метрики, недоступные через публичный API (удержание, CTR, показы,
  репосты), помечать «нет данных».
- Не копировать чужие сценарии/персонажей; только оригинальные истории.
- Не клонировать голоса реальных людей; только голоса из библиотеки ElevenLabs.
- Только лицензированные материалы: всё SFX/музыка генерируются процедурно (`engine/audio.py`).
- Не публиковать без QC ≥ 90. Не писать «опубликовано», пока Buffer не вернул подтверждение (id поста / статус).
- Не подключать новые платные сервисы и не превышать бюджет (`config/studio.json → budget`).
- Секреты никогда не запрашивать в чате.
- Дедупликация: перед публикацией проверить `db/videos.json` — один `script_id` публикуется
  на каждой платформе не более одного раза.
- ElevenLabs: всегда `estimate_only` → затем одна генерация, `generations_count: 1`, никогда не повторять вызов
  генерации для «ретрая» (каждый вызов списывает кредиты); статус — опросом `creative_get_flow_run_status`.
- Код и данные коммитить в ветку `claude/cool-fermi-7lxscp` (git pull перед началом, push после).

## 0. Подготовка свежего контейнера (1–2 мин)
```bash
cd studio/engine && npm install && cd ..       # шрифт Montserrat
python3 engine/audio.py sfxlib                 # процедурная библиотека SFX
python3 -c "import numpy" && ffmpeg -version | head -1 && node -e "require('playwright')"
```
Если numpy нет: `pip install numpy`.

## 1. Ежедневный цикл (09:00 America/New_York)
1. `git pull`. Прочитать `db/learnings.md`, `db/videos.json` и последние файлы `scripts_db/*.json`
   (чтобы не повторять темы и учитывать результаты).
2. **Trend Research + YouTube Analytics.** Через Zapier `youtube_make_api_get_request`:
   - 5–7 запросов `search.list` (part=snippet, type=video, videoDuration=short, order=viewCount,
     publishedAfter = сегодня − 7…14 дней, regionCode=US, relevanceLanguage=en, maxResults=20–50).
     Запросы на английском, ротировать: "in this world everyone", "what if animation", "animated story plot twist",
     "emotional story animation", "optical illusion brain test", "mystery riddle can you solve it" + темы из learnings.
     Не-англоязычные видео из выборки исключать.
   - `videos.list` (part=snippet,statistics,contentDetails; до 50 id за вызов) и `channels.list`
     (part=snippet,statistics).
   - Квота: search.list = 100 ед., остальные = 1 ед.; бюджет на день ≤ 1 500 ед.
   - Сохранить в `research/<YYYY-MM-DD>/videos.tsv` и `channels.tsv` (формат см. существующие файлы,
     разделитель `|`), затем `python3 research_tools/analyze.py research/<date>` → `metrics.md/json`.
   - Цель: 50–100 уникальных видео.
3. **Scriptwriter + Creative Director.** Написать ровно 10 новых оригинальных сценариев в
   `scripts_db/<date>.json` (поля: rank, id `S-YYYYMMDD-NN`, category, title, hook, voiceover, synopsis,
   twist, visual_style, duration_s, viral_score 1–100 (прогноз), why, est_cost_usd). Язык сценариев — английский (американский разговорный); в сообщении владельцу можно дать краткий перевод названия на русский.
   Отсортировать по viral_score. Хук ≤ 3 с, финал с твистом и вопросом зрителю (для комментариев).
4. Создать 10 страниц в Notion (data source из `config/studio.json`), статус «Предложен».
5. Отправить владельцу сводку: Telegram (если `telegram_chat_id` известен) + ответ сессии.
   Формат: номер, ID, название, хук, оценка, длительность, стоимость, ссылка на Notion.
6. Ждать выбора («2, 5, 8»). Выбор = разрешение на производство и публикацию в согласованных аккаунтах.

## 2. Производство (для каждого выбранного сценария)
Проект: `projects/<script_id>/` (`project.json`, `scenes.js`, `assets/`, `build/`). Пример: `projects/_demo`.
1. **Storyboard.** Финализировать текст VO (30–60 с ≈ 75–150 слов). Разбить на сцены по 1.5–3 с.
   Правила кадра — `agents/AGENTS.md`.
2. **Voiceover.** `creative_generate_speech` (model `eleven_v4`, голос из config, estimate → generate).
   Скачать mp3 по `content_url` в `assets/vo.mp3`; слова с таймингами → `build/words.json`
   (`[{text,start,end}]`). Записать стоимость в `db/costs.csv`.
3. **Animation.** Написать `scenes.js` (сцены — функции времени, библиотека `engine/lib.js`:
   character, bigText, phone, notification, particles, captions...). Таймкоды сцен привязывать к
   `words.json`.
4. Сборка:
   ```bash
   python3 engine/audio.py envelope projects/<id>
   node engine/render.mjs projects/<id> --preview      # кадры-превью для визуальной проверки
   node engine/render.mjs projects/<id> --workers 4
   python3 engine/audio.py mix projects/<id>
   python3 engine/audio.py mux projects/<id>
   python3 engine/qc.py projects/<id>/build/final.mp4
   ```
5. **QC.** Технический балл (qc.py, 40) + просмотр ≥ 12 кадров (ffmpeg `-vf fps=1/3`) и оценка по рубрике.
   < 90 → исправить и пересобрать. Итог записать в `projects/<id>/qc.json` и в Notion («QC оценка»).
6. **SEO.** Для каждой платформы: заголовок (≤ 60 симв.), описание, 3–5 хэштегов, обложка
   (кадр из `--preview`), пометка об ИИ-контенте где требуется.
7. **Публикация.** Нужен публичный URL mp4 (см. README «Хостинг видео»). Затем
   `buffer_add_to_queue` через Zapier для каждого канала из config. Сохранить id поста Buffer.
   Статус «Запланирован» → «Опубликован» только после подтверждения от Buffer/YouTube.
8. Обновить `db/videos.json`, Notion, `db/costs.csv`; коммит + push.

## 3. Аналитика результатов
- При каждом ежедневном запуске: для видео из `db/videos.json` с наступившими контрольными точками
  (24 ч / 72 ч / 7 д / 30 д) получить статистику YouTube (`videos.list` part=statistics по id) и записать
  в `db/videos.json` + Notion. TikTok-метрики — только если доступны через Buffer; иначе «нет данных».
- Раз в неделю (воскресенье): отчёт `reports/<date>-weekly.md` — что сработало (хуки, темы, длительность,
  стиль), что нет, выводы → `db/learnings.md`. Сводку отправить владельцу.

## 4. Ошибки и отказоустойчивость
- Сервис недоступен → до 3 повторов с паузой (кроме генераций ElevenLabs — их не повторять вслепую;
  сначала проверить `creative_get_generations`/статус).
- YouTube API недоступен → использовать данные предыдущего дня + пометить в отчёте.
- ElevenLabs недоступен/кончились кредиты → сообщить владельцу; альтернатива — OpenAI TTS через Zapier
  (`chatgpt_openai_convert_text_to_speech`) только после подтверждения стоимости.
- Buffer недоступен → видео остаётся в статусе «QC», публикация переносится, владелец уведомляется.
- Критическая ошибка, которую нельзя исправить → сообщение владельцу с описанием и предложением.
