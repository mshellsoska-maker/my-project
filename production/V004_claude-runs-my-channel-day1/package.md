# PRODUCTION PACKAGE — V004 · «I hired Claude to run my TikTok — Day 1»
_2026-12-11 · Серия: Claude Runs My Channel (#1) · Категория: Original AI Experiment · Opportunity Score: 82 (уверенность средняя)_
**Первый ролик канала.** Знакомит с Max, Pip и идеей канала. Всё в сценарии — реальные события этого проекта от 11 декабря.

## 1. TITLE
**I hired Claude to run my TikTok (Day 1)**

## 2. HOOKS
- A (основной): *I just hired Claude to run my TikTok. This is day one.*
- B: *My new employee can't even open TikTok. It's running my TikTok anyway.*
- C: *I gave an AI one job: grow this channel from zero.*

## 3. VOICEOVER
`voiceover_clean.txt` / `voiceover_elevenlabs.txt` · 158 слов · ≈ 58–62 с · ~930 символов.

## 4. TIMELINE
| Timecode | Voiceover | Visual (ВЕРХ / НИЗ) | On-screen text (плашка над Pip) | Editing instructions |
|---|---|---|---|---|
| 0:00–0:04 | I just hired Claude to run my TikTok. This is day one. | ВЕРХ: бейдж-пропуск «NEW HIRE · CLAUDE · ROLE: CONTENT TEAM» въезжает сверху / НИЗ: `max_smile` | `DAY 1` | Субтитры: «HIRED» и «DAY ONE» в мятной плашке. Звук «ding» на бейдже |
| 0:04–0:08 | First thing it did? It checked what it can actually do. | ВЕРХ: окно чата, Claude печатает чек-лист «web search ✓ · files ✓ · TikTok …» / НИЗ: `pip_loading` | `CHECKING…` | Галочки появляются по одной |
| 0:08–0:13 | And it told me straight up: "I can't open TikTok." Not "I'll try." Just… no. | ВЕРХ: в чек-листе строка «TikTok ✗» краснеет / НИЗ: `max_shock` → на «no» `pip_alert` | `NO TIKTOK` (коралл) | Пауза 0.4 с после «no»; лёгкая тряска кадра на «no» |
| 0:13–0:15 | Okay. So what can you do? | ВЕРХ: Max печатает вопрос в чат / НИЗ: `max_shrug` | `SO…?` | |
| 0:15–0:21 | Turns out, a lot. It searches the web, pulls real numbers on trending AI models, and writes. Fast. | ВЕРХ: 3 карточки «WEB SEARCH», «REAL NUMBERS 24,144,575 downloads», «WRITING» / НИЗ: `pip_happy` | `HIRED ✓` (мята) | Карточки по слову; цифра «24,144,575» — реальная (HF, Qwen4 GGUF) |
| 0:21–0:28 | In one morning, it picked a niche, named the channel, planned thirty days, and wrote three full scripts. | ВЕРХ: список STEP 01–04 с галочками: NICHE ✓ NAME ✓ 30-DAY PLAN ✓ 3 SCRIPTS ✓ / НИЗ: `max_point` | `1 MORNING` | Каждая галочка на своём слове |
| 0:28–0:35 | Then I showed it a cartoon channel I liked. And it said: "I'll learn the style. I won't copy the person." | ВЕРХ: размытая обложка «cartoon channel» (абстрактный силуэт, **без чужого контента**) → пузырь ответа Claude / НИЗ: `max_typing` | `STYLE ✓ COPY ✗` | Чужие видео не показываем: только абстрактная заглушка |
| 0:35–0:40 | So it designed its own characters. Me, sort of. And this little guy. | ВЕРХ: «скетч» персонажей (контур) → цветная версия / НИЗ: на «Me» `max_smile`, на «little guy» крупный план Pip `pip_happy` | `MAX` → `PIP` | Zoom-in на Pip 120% на «little guy» |
| 0:40–0:46 | Here's the deal. Claude researches and writes. I make the voice, edit, and post. | ВЕРХ: две колонки «CLAUDE: research · scripts» / «ME: voice · edit · post» / НИЗ: `max_thumbs` | `THE DEAL` | Пауза 0.5 с после «post» |
| 0:46–0:50 | Its salary? The twenty-dollar plan I was already paying for. | ВЕРХ: платёжная ведомость «SALARY: $20/mo (already paid)» / НИЗ: `max_shrug` → `pip_happy` | `$20` (янтарь) | Пауза перед ответом, звук кассы |
| 0:50–0:56 | Day one is done. Follow to see if an AI can actually grow a channel. | ВЕРХ: счётчик «FOLLOWERS: 0 → ?» / НИЗ: `max_point` | `0 → ?` | Цифра «0» пульсирует |
| 0:56–0:60 | See you at the desk. | Экран поиска TikTok с ником | — | Держать 1.5 с |

## 5. VISUAL PLAN
- **Верх:** вариант A — графика в CapCut (Text + Shapes, палитра бренда). Вариант B — я рендерю MP4 после твоего MP3 (см. docs/08 §2).
  Окно «чата» — **наш стилизованный интерфейс**, а не копия интерфейса Claude. Подпись «Claude» в шапке окна допустима как название сервиса.
- **Низ:** 7 картинок из набора персонажей (docs/08 §1): max_smile, max_shock, max_shrug, max_point, max_typing, max_thumbs, pip_loading, pip_alert, pip_happy.
- Переходы: резкие склейки, смена каждые 1–2 с.

## 6. AI IMAGE PROMPTS
Персонажи — из общего набора (docs/08). Дополнительно для 0:35:
```Same scene and characters as the reference. Make it look like a rough pencil sketch on paper being colored in, half sketch on the left, finished colorful 3D on the right, no text```

## 7. AI VOICE SETTINGS (Module 14)
| Параметр | Значение |
|---|---|
| Голос / модель | **James** (проверь, что акцент American) · Eleven Multilingual v2 |
| Stability / Similarity / Style / Speed | 45 / 75 / 15 / 1.05 · Speaker boost ON |
| Характер | Max: дружелюбный, слегка удивлённый, самоироничный рассказчик |
| Эмоции | хук — гордо-интригующе; «Just… no.» — сухо, с паузой; «Turns out, a lot» — оживление; «Its salary?» — пауза, затем лёгкая усмешка |
| Паузы | уже в тексте ElevenLabs: 0.4 / 0.4 / 0.5 / 0.3 с |
| Произношение | «A.I.»; цитаты Claude читать чуть ровнее, «как цитату» |
| Кредиты | ≈930 на дубль (оценка) |
| Длительность | ≈58–62 с |

## 8. EDITING PLAN
Шаблон «TEMPLATE — AI Desk» (docs/08 §3) → заменить аудио → расставить картинки персонажей по таблице →
верхние карточки → Auto captions по слову → мятные плашки на ключевых словах → финальный экран с ником.
Монтаж ≈40–50 мин (первый раз дольше, пока собираешь шаблон).

## 9. PUBLISHING PACKAGE
- **Caption:** `Day 1: I hired Claude to run this channel. It researches + writes, I voice, edit & post. Can an AI grow a TikTok from zero? Follow the experiment. 🎙️AI voice (ElevenLabs) · cartoon made with AI`
- **Hashtags:** `#Claude #AI #ClaudeAI #AIexperiment #techtok #day1`
- **CTA:** «Follow to see…» + закреплённый комментарий: «What should Claude make me do on Day 2?»
- **Cover text:** `I HIRED CLAUDE (DAY 1)`
- **Обложка:** Max + Pip, Pip держит бейдж «NEW HIRE».
- **AI label:** ON (AI-голос и AI-картинки).
- **Время (гипотеза):** сб 13 дек, 11:00–13:00 ET.
- **Альтернативный хук для теста:** B.

## Sources / факт-чек
- Все события — из этого репозитория: `docs/00_capability_audit.md` (нет доступа к TikTok), `data/trend_database.csv` T002 (24 144 575 загрузок, HF API, 2026-12-11), `reports/2026-12-11_initial_report.md` (ниша, название, 30 дней, 3 сценария).
- «$20 plan»: у владельца Claude Pro. Сверь цену своей подписки (в США $20/мес при помесячной оплате) и поправь фразу, если у тебя другая.

## Production log (2026-12-11)
- Voice: ElevenLabs `eleven_v4`, James `EkK5I93UQWFDigLMpZcX`, text `voiceover_eleven_v4.txt`; 2 takes (audio/take1.mp3 used, 57.3 s). ~990 credits.
- Characters: owner's style reference → base 5:4 + 7 emotions (gemini-3-pro-image via ElevenLabs, `assets/characters/v004/`). ~3,650 credits (MCP 50% discount).
- Captions: word timings from local faster-whisper (`audio/take1_words.json`), checked 1:1 against the script.
- Render: `node render/compose.mjs production/V004_claude-runs-my-channel-day1/timeline.json out.mp4` → `V004_final.mp4` (1080×1920, 30 fps, 57.6 s; mp4 is git-ignored).
- Before posting: TikTok AI-generated label ON; description: "Fan-made. Not affiliated with Anthropic. Voice: ElevenLabs."
