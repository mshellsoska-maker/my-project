# Publishing a video to TikTok via Buffer (Zapier)

Videos are NOT stored in the repo. Hosting = owner's Google Drive folder "Redline media"
(id `1cBn1StqEPOuL6fO7lqyChvp3lCVXtvgi`), shared publicly only until Buffer has ingested the file.

1. **Open an upload session** — Zapier `google_drive_make_api_mutating_request`:
   POST `https://www.googleapis.com/upload/drive/v3/files`, querystring `uploadType=resumable`,
   headers `Content-Type: application/json; charset=UTF-8`, `X-Upload-Content-Type: video/mp4`,
   body `{"name":"<ID>.mp4","parents":["1cBn1StqEPOuL6fO7lqyChvp3lCVXtvgi"]}`. Response header `location` = session URL.
2. **Upload bytes from the container:**
   `curl -s -X PUT -H "Content-Type: video/mp4" --data-binary @<file>.mp4 "<location>"` → JSON with file `id`.
3. **Share temporarily:** POST `https://www.googleapis.com/drive/v3/files/<id>/permissions` body `{"role":"reader","type":"anyone"}`.
4. **Buffer** — `buffer_add_to_queue`: organizationId `6b1ee0cb7bc56bb7867819b9`, channelId `6b1ee194ce80d47a49a08fae`,
   method `schedule`, dynamic_properties `{attachment:"video", video:"https://drive.google.com/uc?export=download&id=<id>",
   scheduling_type:"direct", scheduled_at:"YYYY-MM-DDTHH:MM:00-05:00", text:<caption>}`.
   Check the response: `media.video.details.location` must be a buffer-media-uploads URL (Buffer copied the file).
5. **Unshare:** DELETE `https://www.googleapis.com/drive/v3/files/<id>/permissions/anyoneWithLink`.
6. Log in `data/published_videos.csv`; `send_later` reminders: stats ~48h later.

**Mode = notification ("reminder"), owner's decision 2026-12-13.** Buffer sends a push to the owner's iPad at the slot;
the owner publishes from the TikTok app and there uploads the profile cover (`production/_brand/covers/<ID>_cover.png`,
sent to him beforehand) and turns on the AI-generated label. Buffer cannot set a custom cover; TikTok allows it only at publish time.

Caption: hook + question → `Fictional story · AI voice · 3D animation` → 3D model credits (render/models/CREDITS.md) → 5–7 hashtags.
Slots (ET): lunch 12:30, evening 19:30; max 2/day. Buffer has no AI-label toggle → the owner turns it on in TikTok.

## YouTube Shorts (решение владельца 2026-12-13: добавить только YouTube)
- Тот же файл и тот же Drive-шаг; в Buffer — второй вызов `buffer_add_to_queue` с channelId YouTube-канала
  (узнать: `list_dynamic_enum_values` по `channelId`), режим **автопубликации** (`direct`): обложку Shorts всё равно
  нельзя поставить свою, поэтому ручная публикация ничего не даёт.
- Канал: **Rearview Tales YouTube Channel**, channelId `6b1f0119ce80d47a49a2d0e6` (подключён 2026-12-13).
- dynamic_properties (проверено 2026-12-13): `video`, `yt_title` (≤100, крючок + `#Shorts`), `yt_category` "1"
  (Film & Animation), `yt_visibility` "public", `yt_license` "youtube", `yt_notify_subscribers` true,
  `yt_allow_embedding` true, `yt_made_for_kids` false, `scheduling_type` "direct", `scheduled_at`, `text`
  (= подпись TikTok + `#shorts`; для частей 2 строка «Part 1 is on the channel.»).
- Поля AI/синтетического контента в Zapier нет (Buffer пишет `is_ai_generated:false`). Для тун-анимации раскрытие
  YouTube обычно не требуется (правило касается реалистичного контента), но при желании владелец ставит отметку
  в YouTube Studio → ролик → «Изменённый или синтетический контент».
- Время: тот же слот, что и TikTok (12:30 / 19:30 ET).
- Метка синтетического контента YouTube: проверить, есть ли поле в Buffer. Если нет — напомнить владельцу
  при необходимости отметить в YouTube Studio. Обходить правила площадки нельзя.
- Статистику YouTube владелец присылает скриншотами вместе с TikTok (YouTube Studio → Аналитика ролика).

## Изменение 2026-12-13 (вечер): TikTok → автопубликация
- Владелец: «верни автопубликацию, а потом я быстро буду редачить». TikTok теперь `scheduling_type:"direct"`.
- Через ~7 мин после слота агент проверяет (buffer_new_sent_item), что пост вышел, и напоминает владельцу
  включить метку AI-generated (и сменить обложку, если TikTok это позволяет).
- Buffer через Zapier не умеет удалять/менять посты; старые посты удаляет владелец. После его правок
  проверять очередь чтением `buffer_new_queue_item` (время постов может сдвигаться — сверять due_time).
- Важно (проверено 2026-12-13): когда владелец удаляет посты в Buffer, время оставшихся постов может сдвигаться.
  Поэтому: при пересоздании — сначала владелец очищает очередь, агент читает очередь (должна быть пустой),
  потом ставит посты и ещё раз читает очередь, сверяя due_time и порядок частей.

## Статистика YouTube — автоматически (подключено 2026-12-13)
- Zapier app YouTube (YouTubeV4CLIAPI) подключён владельцем. Канал Rearview Tales: channel id `UCe2P4OzBKV6zVHj_ozAUnNA`,
  handle `@rearviewtales-y3b`, uploads playlist `UUe2P4OzBKV6zVHj_ozAUnNA`.
- Цифры по роликам: `youtube_find_video` (channel_id) / `video_in_playlist` → id роликов; статистика — `get_report`
  (YouTube Analytics: views, likes, comments, averageViewDuration, averageViewPercentage; задержка данных 24–48 ч)
  или raw-запрос `GET https://www.googleapis.com/youtube/v3/videos?part=statistics&id=...`.
- TikTok: официального пути в Zapier нет (только рекламные приложения) → скриншоты TikTok Studio от владельца;
  проверить, отдаёт ли Buffer (buffer_new_sent_item) статистику по отправленным TikTok-постам.

## Лимит YouTube в Buffer (урок 2026-12-14)
Buffer Free: **не больше 2 YouTube-постов за любые 24 часа подряд** (скользящее окно, не календарный день; посты, поставленные
не агентом, тоже считаются). Ошибка: "The daily posting limit for this channel has been reached". Перед постановкой YT прочитать
`buffer_new_sent_item` + очередь YouTube и проверить окно 24 ч для нового времени. Упавший пост не редактируется через Zapier —
ставить заново (`buffer_add_to_queue`, method `schedule`) с видео по ссылке `media.video.details.location` из упавшего поста.
Ошибка лимита выставляется **при создании поста**, через ~30–50 с, когда Buffer закончит обработку видео (урок 2026-12-16, C006-YT).
Поэтому после постановки перечитать очередь YouTube, когда у поста `is_video_processing=false`, и проверить, что `status` не `error`.
Новое время проверять строго: в любом окне 24 ч (включая границу) — не больше 2 постов; при ровно 24 ч сдвигать на +30 мин.
**Урок 2026-12-17 (C007-YT):** пост прошёл проверку при создании (status buffer), но упал с той же ошибкой **в момент публикации**
(12-17 13:00). В окне 24 ч *до* него был только 1 пост (C005-YT 12-16 20:10), зато *после* — C006-YT 12-18 09:15 (+20 ч).
Все прошлые ошибки (C003, C005, C006, C007) объясняются правилом: **в окне ±24 ч вокруг каждого YouTube-поста (прошлые И
запланированные) должен быть не больше чем 1 другой пост.** Это гипотеза по 4 случаям, не документация Buffer.
Практика: ставить YouTube «парами» — 2 поста в один день, следующая пара не раньше чем через 24 ч 30 мин после второго поста
предыдущей пары (или просто 1 пост в день с интервалом ≥ 24 ч 30 мин). Проверять статус ещё раз после выхода (send_later +7 мин).

**Урок 2026-12-18 (C008-YT) — правило ужесточено, пары НЕ работают.** C006-YT вышел 12-18 09:15, C008-YT в 13:30 того же дня
упал при публикации, хотя в окне ±24 ч был только 1 другой пост. Под историю канала (успехи 12-14 19:32, 12-15 20:05, 12-16 20:10,
12-18 09:15; сбои 12-14 12:30, 12-15 12:31, 12-16 12:45, 12-17 13:00, 12-18 13:30) подходит правило:
**не больше 1 YouTube-публикации за любые 24 ч; посты с ошибкой не считаются** (9 из 10 случаев; исключение — пара 12-13 19:31/20:34
и успех 12-14 19:32 через 23 ч). Это гипотеза, не документация Buffer.
Практика с 2026-12-18: **YouTube — строго 1 пост в сутки, интервал ≥ 24 ч 30 мин от последнего УСПЕШНОГО YouTube-поста**
(и от любого запланированного). Если пост упал — перевыложить на ближайший слот, удовлетворяющий этому правилу.
