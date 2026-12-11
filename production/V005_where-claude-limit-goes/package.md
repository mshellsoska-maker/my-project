# PRODUCTION PACKAGE — V005 · «Where does your Claude limit actually go?»
_2026-12-11 · Серия: Talking to Claude · Категория: Evergreen / Educational · Opportunity Score: 80 (уверенность средняя)_
⚠️ Тема пересекается с роликом референса («Куда уходит лимит Claude?»). Это общий вопрос аудитории, а сценарий у нас свой:
диалог-разоблачение и официальные советы из справки Claude.

## 1. TITLE
**Your Claude limit isn't broken. Your chat is.**

## 2. HOOKS
- A (основной): *I asked Claude why my limit keeps running out so fast. The answer kind of called me out.*
- B: *Your Claude limit isn't broken. You're doing this.*
- C: *Three settings that make your Claude limit last longer.*

## 3. VOICEOVER
`voiceover_clean.txt` / `voiceover_elevenlabs.txt` · 137 слов · ≈ 50–54 с · ~840 символов.
Шутка про «чат на три дня» — реплика персонажа Max. Если есть свой реальный пример, лучше вставь его.

## 4. TIMELINE
| Timecode | Voiceover | Visual (ВЕРХ / НИЗ) | On-screen text | Editing instructions |
|---|---|---|---|---|
| 0:00–0:05 | I asked Claude why my limit keeps running out so fast. The answer kind of called me out. | ВЕРХ: индикатор «USAGE 12% left», мигает коралловым / НИЗ: `max_typing` → `max_shock` | `LIMIT 12%` (коралл) | «LIMIT» в плашке; звук тревожного «бип» |
| 0:05–0:09 | Because I do this. One giant chat. For days. | ВЕРХ: бесконечно длинный чат прокручивается вниз, полоса прокрутки крошечная / НИЗ: `max_facepalm`, `pip_sad` | `DAY 3` | Быстрая прокрутка (keyframe позиции) |
| 0:09–0:17 | Here's the thing. The longer the conversation, the more of your usage every new message burns. That's straight from Claude's own help page. | ВЕРХ: схема: сообщение 1 = маленький блок, сообщение 30 = огромный блок; затем плашка «Source: Claude Help Center» / НИЗ: `pip_alert` | `LONGER = COSTLIER` | Блоки растут на каждом слове «longer… more» |
| 0:17–0:21 | So, fix number one. New topic? New chat. | ВЕРХ: кнопка «+ New chat» нажимается / НИЗ: `max_point` | `FIX 01` (мята) | Касание-кружок на кнопке |
| 0:21–0:28 | Fix number two. Turn off connected apps and web search when you don't need them. Those tools are token-hungry. | ВЕРХ: переключатели «Apps» и «Web search» выключаются / НИЗ: `pip_happy` | `FIX 02` | Звук щелчка на каждом переключателе |
| 0:28–0:33 | Fix number three. Quick question? You don't need extended thinking. Turn it off. | ВЕРХ: переключатель «Extended thinking» → OFF / НИЗ: `max_thumbs` | `FIX 03` | |
| 0:33–0:40 | And you don't have to guess. Go to Settings, then Usage. You'll see where you stand, and when it resets. | ВЕРХ: путь «Settings → Usage», шкала и «resets in …» (стилизовано) / НИЗ: `max_smile` | `SETTINGS → USAGE` | Пауза 0.5 с после «resets» |
| 0:40–0:46 | That chat about one email I kept going for three days? Yeah. That one's on me. | ВЕРХ: тот же длинный чат, заголовок «re: one email» / НИЗ: `max_facepalm` → `pip_sad` | `ON ME` | Шутка: пауза 0.3 с перед «Yeah» |
| 0:46–0:52 | Follow for more from my desk. See you at the desk. | Экран поиска TikTok с ником | — | 1.5 с |

## 5. VISUAL PLAN
- **Верх:** стилизованные интерфейсы (не копия UI Claude). По желанию — 2–3 с записи экрана реального пути Settings → Usage в твоём приложении Claude: личные данные скрыть, проверь, что пункт так называется.
- **Низ:** max_typing, max_shock, max_facepalm, max_point, max_thumbs, max_smile, pip_sad, pip_alert, pip_happy.

## 6. AI IMAGE PROMPTS
Персонажи из набора. Дополнительно (иллюстрация «чат-рулон»):
```Same scene and characters as the reference. A ridiculously long paper scroll of chat messages unrolls from the laptop across the desk and onto the floor, Max looks embarrassed, Pip looks worried, no readable text, no logos```

## 7. AI VOICE SETTINGS
| Параметр | Значение |
|---|---|
| Голос / модель | James · Multilingual v2 · 45 / 75 / 15 / 1.05 |
| Эмоции | хук — заговорщически; «One giant chat. For days.» — с признанием вины; советы — бодро, коротко; концовка — смущённая усмешка |
| Паузы | 0.4 / 0.4 / 0.5 / 0.3 с (в тексте) |
| Кредиты / длительность | ≈840 · ≈50–54 с |

## 8. EDITING PLAN
Шаблон AI Desk → аудио → бейджи «FIX 01/02/03» одного стиля (узнаваемая структура) → субтитры по слову → финал.
Монтаж ≈35–45 мин.

## 9. PUBLISHING PACKAGE
- **Caption:** `Why your Claude limit runs out so fast — and 3 fixes from Claude's own help page. (Yes, I was the problem.) 🎙️AI voice (ElevenLabs) · cartoon made with AI`
- **Hashtags:** `#Claude #ClaudeAI #AItips #productivity #AI #techtok`
- **CTA:** «Follow for more from my desk» + комментарий «Which fix did you not know?»
- **Cover text:** `WHERE YOUR CLAUDE LIMIT GOES`
- **AI label:** ON · **Время (гипотеза):** вс 14 дек, 19:00–21:00 ET · **Альт. хук:** B.

## Sources (проверено 2026-12-11)
- [Claude Help Center — Understanding usage and length limits](https://support.claude.com/en/articles/11647753-understanding-usage-and-length-limits): длинные разговоры расходуют больше лимита; совет начинать новый чат; инструменты и коннекторы «token-intensive»; extended thinking можно выключить; Settings > Usage показывает использование и время сброса.
- Сверь названия пунктов меню в своём приложении перед записью экрана: интерфейс мог измениться.
