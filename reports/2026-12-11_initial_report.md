# DAILY CONTENT INTELLIGENCE REPORT — START
_2026-12-11, 13:20 EST · Первичный запуск проекта_

## Executive Summary
1. **Ниша:** «Free AI Tools & AI Explained — tested, not hyped». Подниши: Practical AI Agents, Real-or-AI.
2. **Бренд:** «Hype Check» (запасной — Proof Mode). Позиционирование против «AI slop»: каждый ролик = реальный тест + подвох.
3. **Голос:** один голос ElevenLabs (General American, ~30 лет, уверенный, без театральности), Multilingual v2, 50/75/10/1.05.
4. **Готово к производству:** 3 пакета (V001 Nano Banana 3, V002 ChatGPT Dots, V003 Real or AI?/SynthID).
5. **Главное ограничение:** из моей среды нет доступа к TikTok/YouTube/Reddit/Google Trends → вирусные аномалии
   TikTok сегодня **не измерены**. Решения — в разделе Learning Update.

## Research Statistics
| Источник | Реально исследовано | Тип данных |
|---|---|---|
| Hugging Face API | 15 моделей + 12 Spaces | первичные метрики (likes, downloads, trendingScore) |
| GitHub API | 20 репозиториев, созданных после 2026-11-20 | первичные метрики (звёзды, дата) |
| Веб-поиск | 16 запросов (новости AI, инструменты, правила TikTok/ElevenLabs/CapCut, рынок faceless) | вторичные источники, сводки |
| TikTok / Creative Center / Reels / Shorts / Reddit / Google Trends | **0** | заблокировано сетевой политикой |
Публикаций в соцсетях, реально просмотренных: **0**. Цель «до 250» сегодня не достигнута — не подменяю её оценками.

## Emerging Trends (5)
1. **Агенты, которые работают в фоне** — ChatGPT Dots для Plus с 2 дек ([OpenAI](https://openai.com/index/bringing-dots-to-more-people-in-chatgpt/)); на GitHub — волна проектов «для AI-агентов» (sculta 18.3k★, opengame 6.7k★ за ~2 недели).
2. **Точное AI-редактирование изображений** — Nano Banana 3 (8 дек): выделение объекта касанием, слои ([9to5Google](https://9to5google.com/2026/12/08/nano-banana-3-launch/)); Ideogram 4.6 dev в топе HF.
3. **AI у себя на устройстве (open-weight)** — Qwen4-35B-A3B: 8.4k likes за 8 дней; GGUF-версия — 24.1 млн загрузок (HF API).
4. **Усталость от «AI slop» / запрос на проверяемость** — рост интереса к инструментам верификации ([Digiday](https://digiday.com/media/after-an-oversaturation-of-ai-generated-content-creators-authenticity-and-messiness-are-in-high-demand/), [Google SynthID в Gemini](https://support.google.com/gemini/answer/16722517)).
5. **AI внутри привычных бесплатных приложений** — Canva Cora, Google Vids (3 бесплатных AI-видео/мес) — _один вторичный источник, требует проверки_ ([ucstrategies](https://ucstrategies.com/news/new-ai-tools-december-2026/)).

## Viral Outliers
**TikTok: подтверждённых — 0** (нет доступа к данным; Viral Ratio/ER/Velocity не рассчитывались).
Аномалии на платформах-источниках тем (не соцсети, но реальные метрики):
| Объект | Метрика | Почему важно |
|---|---|---|
| unsloth/Qwen4-35B-A3B-GGUF | 24 144 575 загрузок с 3 дек | массовый интерес к локальному AI → тема I004 |
| wrong-nebula/sculta | 18 293★ за 9 дней | «инструменты для агентов» — горячая тема для Agent Watch |
| gary23w/f-ck_data_brokers | 5 415★ за 15 дней | приватность — экспериментальная тема I010 |

## Content Opportunities (10 идей — полностью в `data/idea_database.csv`)
Opportunity Score: вес «вирусных показателей» (20%) **исключён** из-за отсутствия данных, остальные 80% перенормированы. Полнота данных — низкая.
| ID | Идея | Категория | Хук | Score |
|---|---|---|---|---|
| I001 | Nano Banana 3: one-tap layers | Trending | Google just turned one tap into Photoshop-style layers. | 84 |
| I003 | Real or AI? SynthID check | Evergreen | There's a free way to check if an image was made with Google's AI… | 80 |
| I002 | ChatGPT Dots | Trending | ChatGPT can now keep working… after you close the app. | 78 |
| I008 | Same prompt, 3 free AIs | Original AI Experiment | I gave three free AIs the exact same job. One clearly won. | 76 |
| I005 | Canva Cora real test | Trending | Canva just added a free AI assistant. I gave it one job. | 74 |
| I007 | Agent vs chatbot in 45s | Evergreen | Everyone says "AI agent." Here's what it actually means. | 73 |
| I006 | Google Vids free AI video | Trending | Google will make you a free AI video. Three a month. Is it any good? | 72 |
| I009 | 3 signs of mass-produced AI video | Educational | Your feed is full of AI videos. Here are three tells. | 71 |
| I004 | 24M downloads: open models explained | Educational | 24 million downloads in a week — for an AI you run yourself. | 70 |
| I010 | Open-source data-broker opt-out tool | Experimental | 5,000 developers starred a script that tells data brokers to delete your info. | 62 |

## Ready-to-Produce Videos
- `production/V001_nano-banana-3/` — package.md, voiceover_elevenlabs.txt, voiceover_clean.txt (≈54–58 с)
- `production/V002_chatgpt-dots/` — (≈60–64 с)
- `production/V003_real-or-ai-synthid/` — (≈50–53 с)

## Today's Best Video
**V001 — Nano Banana 3.** Самая свежая тема (3 дня), бесплатная для пользователя, наглядная, и её можно
**реально показать** на iPad → идеально для позиционирования «tested, not hyped». Условие: функция уже
появилась в твоём Gemini и тебе 18+. Если нет — первым идёт V003 (вечнозелёная, тоже с реальной демонстрацией).

## Action Checklist (минимум на сегодня/завтра)
1. [ ] Подтверди: тебе 18+ (ElevenLabs, монетизация TikTok, часть функций Gemini).
2. [ ] Выбери название: Hype Check / Proof Mode / другое из `docs/03_brand.md`. Проверь username в TikTok.
3. [ ] Зарегистрируй TikTok, поставь аватар (промпт в brand) и био.
4. [ ] ElevenLabs: кастинг 3–5 голосов на фразе из `docs/05_elevenlabs_voice_system.md` §2 → пришли мне имя и Voice ID.
5. [ ] Проверь в Gemini на iPad: есть ли выделение объекта касанием (для V001).
6. [ ] Ответь на вопросы ниже (расписание, Notion).

## Learning Update
- Позиционирование строится на гипотезе L001 (доказательный контент > AI-визуалы) — проверим по completion/saves первых 6 роликов.
- Free ElevenLabs ≈ 8–11 озвученных роликов/мес → в плане чередование голос/без голоса (тест L003).
- Для реального VIRAL-модуля нужны данные: (а) твои ссылки/скриншоты 5–10 роликов в день из ленты; (б) бесплатный YouTube Data API key.

## Sources (собрано 2026-12-11)
Новости: [OpenAI Dots](https://openai.com/index/bringing-dots-to-more-people-in-chatgpt/) · [Engadget](https://www.engadget.com/2322656/openai-is-testing-dots-personal-agents-on-its-20-per-month-plus-tier/) · [Android Authority](https://www.androidauthority.com/chatgpt-plus-dots-rollout-3742219/) · [Google Nano Banana 3](https://blog.google/innovation-and-ai/models-and-research/gemini-models/nano-banana-3/) · [9to5Google](https://9to5google.com/2026/12/08/nano-banana-3-launch/) · [Digital Trends](https://www.digitaltrends.com/computing/geminis-nano-banana-3-is-here-with-precise-object-edits-image-layers-and-transparent-backgrounds/) · [AI weekly recap](https://www.buildfastwithai.com/blogs/ai-weekly-recap-week-06-december-2026) · [New AI tools Dec 2026](https://ucstrategies.com/news/new-ai-tools-december-2026/)
Верификация AI: [Gemini Help](https://support.google.com/gemini/answer/16722517) · [Google Blog](https://blog.google/technology/ai/ai-image-verification-gemini-app/) · [The Register](https://www.theregister.com/2025/11/20/google_ai_image_detector/)
Рынок: [Digiday](https://digiday.com/media/after-an-oversaturation-of-ai-generated-content-creators-authenticity-and-messiness-are-in-high-demand/) · [Kapwing](https://www.kapwing.com/resources/the-tiktok-ai-slop-report/) · [eMarketer](https://www.emarketer.com/content/exclusive--ai-slop-threat-creator-economy) · [makeviral (примеры faceless-аккаунтов)](https://www.makeviral.ai/blog/faceless-tiktok-ideas)
Правила: [TikTok AI-generated content](https://support.tiktok.com/en/using-tiktok/creating-videos/ai-generated-content) · [TikTok Creator Rewards](https://newsroom.tiktok.com/introducing-the-new-creator-rewards-program) · [ElevenLabs Terms](https://elevenlabs.io/terms) · [ElevenLabs pricing (вторичн.)](https://dupple.com/learn/is-elevenlabs-free) · [CapCut iPad free features](https://www.capcut.com/help/why-capcut-ipad-has-free-standard-pro-features)
Первичные данные: Hugging Face API, GitHub API — запрос 2026-12-11 18:20 UTC.
