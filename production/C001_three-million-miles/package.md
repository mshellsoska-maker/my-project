# PRODUCTION PACKAGE — C001 · «Three Million Miles»
_2026-12-13 · Ниша: true car stories (3D toon animation, код) · Длительность 68.6 с · Расход: 439 кредитов ElevenLabs (только голос)_

## 1. TITLE
**One man drove the same car 3 million miles**

## 2. HOOKS
- A (используется): *Three million miles. One car. One owner.*
- B: *This Volvo has been to the Moon and back… six times.*
- C: *He bought a car in 1966 and never stopped driving it.*

## 3. VOICEOVER
`voiceover_clean.txt` (132 слова) / `voiceover_elevenlabs.txt` (890 символов; числа словами, `<break>`).

## 4. TIMELINE
Полная раскадровка (кадры, окружения, плашки, субтитры по словам) лежит в `timeline.json`.
Рендер: `node render/render.mjs "story.html?tl=prod/C001_three-million-miles/timeline.json" out.mp4 68.62 30 prod/C001_three-million-miles/audio/vo.mp3`
с `SIZE=720x1280 OUT=1080x1920 BLOOM=1 WORKERS=3` (ссылка `render/prod` ведёт на `production/`).

| Время | Текст | Кадр | Плашка |
|---|---|---|---|
| 0:00–0:04 | Three million miles. One car. One owner. | вид сверху → сбоку, сумерки | одометр 2,999,99x |
| 0:04–0:07 | June 30th, 1966 | машина едет на камеру | тег LONG ISLAND, NY · 1966 |
| 0:07–0:12 | science teacher… Volvo P1800 | облёт днём, низкий боковой | — |
| 0:12–0:16 | Price: $4,150 | низкий кадр сзади | ценник $4,150 |
| 0:16–0:20 | 1,500 miles first weekend | ночная погоня сзади | одометр 0 → 1,500 |
| 0:20–0:24 | 125 miles a day | дрон, день | 125 MILES A DAY |
| 0:24–0:36 | 1987 one million · 1998 Guinness | ночной город, облёт, боковой | одометр → 1,000,000 · штамп WORLD RECORD |
| 0:36–0:40 | Follow… (CTA) | быстрая погоня, линии скорости | FOLLOW ➜ |
| 0:40–0:48 | Sept 2013, Alaska, 3,000,000 | снег, горы | одометр → 3,000,000 + конфетти |
| 0:48–0:53 | Moon and back ×6 | кран вверх к луне | ×6 TO THE MOON & BACK |
| 0:53–0:59 | 3.2 million, same car, same driver | закат, погоня, облёт | 3.2M+ |
| 0:59–0:64 | Irv Gordon passed away in 2018… | машина уезжает | IRV GORDON · штамп STILL STANDS |
| 0:64–0:69 | Would you keep one car for 50 years? | дрон | COMMENT ↓ |

## 5. VISUAL PLAN
Код (Three.js + toon-шейдер + чёрный контур, `render/story.html`): 3D-модели машин (CC BY), процедурные
пригород / ночной город / Аляска, свечение (bloom), линии скорости, плашки и субтитры шрифтом Unbounded.
Машина — красное классическое купе (модель Datsun 240Z, перекрашенная): **не точная копия Volvo P1800**,
поэтому в кадре нет логотипов и названий марки на кузове.

## 6. SOURCES (факты сценария)
- Volvo Cars US, пресс-релизы 2013: покупка 30 июня 1966 за $4,150; учитель естествознания; 125 миль в день;
  3 млн миль в сентябре 2013 на Аляске (Volvo: 18 сентября; UPI: 15 сентября → в тексте только «September 2013»).
- carsales.com.au: более 1,500 миль в первый уик-энд.
- UPI, 1987: 1 млн миль.
- Motor1: рекорд Guinness 1998 (1.69 млн), итог 3,260,257 миль.
- Volvo Cars Australia, 2023: более 3.2 млн, рекорд держится.
- Wikipedia (Irv Gordon): умер в ноябре 2018.
- Примечание: в одной заметке UPI 1987 указано 90 миль в день (выброс; берём данные Volvo).

## 7. CAPTION / DESCRIPTION
```
One man. One Volvo. 3,000,000+ miles. 🚗 Would you keep one car for 50 years?
#carstories #cartok #volvo #worldrecord #truestory
AI voice (ElevenLabs). 3D models: "Datsun 240Z" by hanzoj, "Chevrolet Malibu 82" by Neakster, "Car" by uwcol (Sketchfab, CC BY 4.0)
```
TikTok: включить метку **AI-generated** (реалистичный AI-голос).

## 8. MODULE 14 — ElevenLabs
- Голос: James, `EkK5I93UQWFDigLMpZcX`; модель `eleven_flash_v2_5` (самая дешёвая); 1 дубль.
- 890 символов → **439 кредитов**; длительность 68.62 с; тайминги слов в `audio/words.json`.
- Паузы: `<break time="0.4s" />` между смысловыми блоками. Произношение: числа и годы словами, «P eighteen hundred».
- CapCut на iPad не нужен: готовый MP4 со звуком и субтитрами рендерится кодом.

## 9. STATUS
Черновик v1 отрендерен. **Не опубликован** — публикация только после твоего «ок».
