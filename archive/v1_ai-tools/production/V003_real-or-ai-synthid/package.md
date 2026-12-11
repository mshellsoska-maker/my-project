# PRODUCTION PACKAGE — V003 · Real or AI? Gemini + SynthID
_Создано: 2026-12-11 · Серия: Real or AI? · Категория: Evergreen / Educational · Opportunity Score: 80 (уверенность средняя)_

## 0. Перед съёмкой — проверь
- [ ] Проверка работает у тебя: gemini.google.com в Safari (по справке Google на момент публикации справки поддерживались веб-версия и Android; iOS — «coming soon»; сейчас могло измениться — проверь и в приложении).
- [ ] Тест 1: картинка, **сгенерированная тобой в Gemini** → спроси «Is this AI-generated?» → ожидаем: найден SynthID.
- [ ] Тест 2: **твоё собственное фото** с камеры → ожидаем: водяного знака нет.
- [ ] Если ответы Gemini отличаются от ожидаемого — пришли скриншот, я поправлю текст. Есть лимит проверок в сутки (по одному источнику ~10).
- Не используй чужие фото людей и вирусные фейки с реальными людьми — только свои изображения.

## 1. TITLE
**This free AI check has a catch**

## 2. HOOKS
- A (основной): *There's a free way to check if an image was made with Google's AI. But most people miss the catch.*
- B: *"No AI detected" doesn't mean it's real. Here's why.*
- C: *Google hides an invisible mark in its AI images. Here's how to find it.*

## 3. FULL AI VOICEOVER SCRIPT
`voiceover_clean.txt` / `voiceover_elevenlabs.txt` · 134 слова · ≈ 50–53 с.

## 4. TIMELINE
| Timecode | Voiceover | Visual | On-screen text | Editing instructions |
|---|---|---|---|---|
| 0:00–0:07 | There's a free way to check… most people miss the catch. | Две похожие картинки рядом (одна — твоя AI-генерация, другая — твоё фото) | REAL OR AI? | Вопросительный знак мигает между картинками |
| 0:07–0:13 | Google hides an invisible watermark… It's called SynthID. | Иллюстрация «невидимый узор» проступает поверх AI-картинки | INVISIBLE WATERMARK = SynthID | Эффект «скан-линии» сверху вниз (keyframe маски/прозрачности) |
| 0:13–0:17 | Open Gemini, upload the image, and ask: "Is this AI-generated?" | Запись экрана: загрузка в Gemini, ввод вопроса | "Is this AI-generated?" | Текст вопроса набирается по буквам (typewriter) |
| 0:17–0:21 | Gemini scans for that watermark and explains what it found. | Запись экрана: ответ Gemini (тест 1) | ✓ SYNTHID FOUND (только если так и показано) | Zoom на ключевую строку ответа |
| 0:21–0:25 | Now, the catch. It only detects Google's own AI. | Коралловая плашка | THE CATCH: GOOGLE AI ONLY | Пауза 0.5 с перед фразой |
| 0:25–0:36 | If Gemini finds no watermark… Another AI could still have made it. | Тест 2 (твоё фото) → ответ «нет водяного знака» → иллюстрация «другие AI» (знаки вопроса) | NO WATERMARK ≠ REAL | Знак «≠» крупно, коралл |
| 0:36–0:46 | So treat it as one clue, not a verdict… zoom in on the details. | Чек-лист из 3 пунктов | 1. SOURCE 2. OTHER VERSIONS 3. DETAILS | Пункты появляются по одному |
| 0:46–0:52 | Save this for the next time something looks too perfect. That's your Hype Check. | Плашка HYPE CHECK + иконка «сохранить» | SAVE THIS 🔖 | Держать кадр 1 с |

## 5. VISUAL PLAN
- **Запись экрана**: две проверки в Gemini (тест 1 и тест 2) — реальные ответы, без монтажа их содержимого.
- **Свои изображения**: одна AI-картинка (промпт 1), одно своё фото без людей/личных данных.
- **Анимация**: скан-линия, «≠», чек-лист.
- **Переходы**: склейки; 1 zoom на ответ Gemini.

## 6. AI IMAGE PROMPTS (9:16)
1. (для теста 1, сгенерировать **в Gemini**, чтобы был SynthID) ```Vertical 9:16 photo-realistic image of a cozy reading nook by a rainy window, warm lamp light, a cup of tea on a small wooden table, no people, no text```
2. ```Vertical 9:16, minimal 3D clay style: a picture frame with a faint glowing neon lime (#C6FF3D) invisible-ink pattern being revealed by a scanning light beam, dark graphite background (#0E0F12), no text, no logos```
3. ```Vertical 9:16, minimal 3D clay style: several floating picture frames with coral (#FF5A4E) question marks, one with a lime check mark, dark graphite background, soft light, no text, no logos```

## 7. AI VOICE SETTINGS
| Параметр | Значение |
|---|---|
| Голос / модель | Голос бренда · Eleven Multilingual v2 |
| Stability / Similarity / Style / Speed | 50 / 75 / 10 / 1.05; Speaker boost ON |
| Акцент / темп | General American · ~155 слов/мин (чуть медленнее: обучающий ролик) |
| Эмоция | Хук — заинтриговано; инструкция — чётко, по шагам; «does not mean» — с ударением на **not**; финал — тепло |
| Паузы | 0.4 с после хука; 0.5 с перед «Now, the catch»; 0.3 с перед финалом |
| Произношение | «Synth I.D.» (СИНТ-ай-ди), «A.I.», вопрос в кавычках читается как вопрос |
| Символы / кредиты | ~815 символов ≈ ~815 кредитов на дубль (оценка) |
| Длительность | ≈ 50–53 с |

## 8. EDITING PLAN
1. Голос → MP3 → CapCut (Module 14 §8).
2. Записи экрана в рамке бренда; на ответе Gemini — zoom 130% на ключевую фразу.
3. Auto captions → исправить «Synth I.D.» → «SynthID», «A.I.» → «AI».
4. В тексте экрана «✓ SYNTHID FOUND» ставить **только если ответ Gemini это подтверждает**.
5. Export 1080p / 30 fps. Монтаж ~35–45 мин.

## 9. PUBLISHING PACKAGE
- **Caption:** `Gemini can check for Google's invisible AI watermark (SynthID). But "no watermark" doesn't mean "real." Save this. 🔍 Voice: ElevenLabs (AI)`
- **Hashtags:** `#AI #RealOrAI #Gemini #deepfake #factcheck #techtok`
- **CTA:** «Save this» (сохранения — ключевой сигнал полезности) + комментарий «Want a part 2 on spotting AI video?»
- **Cover text:** `"NO AI" ≠ REAL`
- **Обложка:** две картинки рядом + крупный знак «≠».
- **AI label:** ON.
- **Время (гипотеза):** пн 15 дек, 12:00–13:00 ET.
- **Альтернативный хук для теста:** B — *"No AI detected" doesn't mean it's real. Here's why.*

## Sources (проверено 2026-12-11)
- [Google Gemini Help — Verify AI-generated images, videos, and audio](https://support.google.com/gemini/answer/16722517)
- [Google Blog — AI image verification in the Gemini app](https://blog.google/technology/ai/ai-image-verification-gemini-app/)
- [TechRadar](https://techradar.com/ai-platforms-assistants/gemini/you-can-now-ask-the-gemini-app-if-an-image-was-made-by-ai-thanks-to-googles-synthid-tool), [The Register](https://www.theregister.com/2025/11/20/google_ai_image_detector/) — ограничения (только Google AI; отрицательный результат не доказывает подлинность)
