# Как делать этот стиль на iPad за $0
_2026-12-11_

## Схема
```
Один раз (≈1–1.5 ч):   набор персонажей Max + Pip (12–16 картинок) → папка «AI Desk / characters» в «Файлах»
Каждое видео:
  1. ElevenLabs: голос James → MP3                                  (~5 мин)
  2. Верх: запись экрана твоего реального чата с Claude на iPad
           и/или графика по плану                                    (~10 мин)
  3. Низ: 3–6 картинок персонажей из набора, по ритму речи             (из набора)
  4. CapCut: монтаж по шаблону, субтитры по слову                      (~30–40 мин)
```

## 1. Набор персонажей (Gemini / Nano Banana 3, бесплатно с лимитами, 18+)
Почему Gemini: Nano Banana 3 умеет точно править отдельные объекты и держать одного и того же персонажа по референсу,
а по сообщениям прессы ещё и разбивать картинку на слои. Делаем **одну мастер-картинку**, а потом только просим изменить эмоцию или позу.

### Шаг 1 — мастер-сцена (горизонтально или квадрат, потом обрежем под нижнюю половину)
```
Stylized 3D animated feature film look, cozy night home office. Front-facing medium shot of a wooden desk.
On the left: Max, a friendly fictional man around 28 years old, short dark curly hair, thin round glasses,
light stubble, olive-green zip hoodie over a white t-shirt, sitting at the desk with both hands resting on it,
gentle half-smile, looking at the camera. On the right, floating above the desk: Pip, a small grapefruit-sized
flying AI robot with a glossy white rounded shell, a glowing mint-green visor face with two dot eyes and a
curved smile, a short antenna with a softly glowing tip, and two tiny floating hands. Warm desk lamp light from
the left, a blurred indigo city skyline through the window behind, a small plant, a coffee mug, a closed laptop.
Soft cinematic lighting, rich indigo and warm amber palette, clean composition, no text, no logos.
Aspect ratio 4:3.
```
Сохрани лучший вариант как `master.png`. Если лицо Max «плывёт» между генерациями, всегда прикладывай `master.png` как референс.

### Шаг 2 — эмоции (каждый раз прикладываешь master.png)
Шаблон: `Keep the exact same scene, characters, lighting and camera. Change only: …`
| Файл | Что поменять (Change only: …) |
|---|---|
| `max_smile.png` | Max smiles warmly at the camera |
| `max_shrug.png` | Max shrugs with both palms up, eyebrows raised |
| `max_point.png` | Max raises his index finger like he has an idea |
| `max_facepalm.png` | Max facepalms with one hand, embarrassed |
| `max_typing.png` | Max types on the open laptop, looking at it |
| `max_shock.png` | Max looks surprised, mouth slightly open |
| `max_thumbs.png` | Max gives a thumbs up |
| `pip_happy.png` | Pip raises both tiny hands, excited, eyes as happy arcs |
| `pip_confused.png` | Pip tilts sideways, a small question mark glows on its visor |
| `pip_sad.png` | Pip droops lower, visor eyes look sad |
| `pip_sleep.png` | Pip rests on the desk, visor shows closed eyes, tiny "z" glow |
| `pip_loading.png` | Pip's visor shows a spinning loading ring |
| `pip_alert.png` | Pip's antenna glows coral red, visor shows "!" |
Совет: если ненужные изменения «расползаются» по картинке, используй выделение объекта касанием (Nano Banana 3),
чтобы менялся только Max или только Pip.

### Шаг 3 — проверка
Одинаковые лицо, очки, худи и цвет Pip на всех кадрах. Если в одной генерации что-то «уехало», перегенерируй только её.
Все картинки помечаем как AI-generated при публикации.

## 2. Верхняя половина
- **Главный вариант (честно и легко):** запись экрана твоего **настоящего** разговора с Claude в приложении на iPad
  (Пункт управления → Запись экрана). Перед записью увеличь шрифт; личные данные в кадр не попадают.
- **Графика:** окно чата, счётчики, бейджи «STEP 01». Можно собрать в CapCut (Text + Shapes) по описанию в пакете.
- **Готовые анимации от меня (опция, бесплатно):** у меня в облаке есть ffmpeg, поэтому я могу **сам отрендерить верхнюю половину
  видео** (анимированные окна чата, бейджи, субтитры по слову) и положить MP4 в репозиторий. Нужен твой MP3 от ElevenLabs
  (загрузишь сюда, как загрузил ролик): я разметлю тайминг слов и синхронизирую анимацию. Тогда в CapCut останется
  только наложить низ с персонажами. **Скажи, если хочешь: сделаю пилот на первом ролике.**

## 3. Шаблон CapCut (собрать один раз, потом дублировать проект)
1. New project → холст **9:16**, фон `#0B1020`.
2. Нижняя дорожка: картинка персонажей (масштаб так, чтобы заняла нижние ~48%; Max и Pip видны целиком).
   Лёгкое «дыхание»: keyframe масштаба 100% → 102% → 100% каждые 2–3 с.
3. Смена эмоций — просто заменяй картинку на нужной фразе (Replace), ровно на ударном слове.
4. Плашки над Pip: Text → капс, фон-плашка мятная или коралловая, анимация входа Pop.
5. Верхняя дорожка (overlay): запись экрана или графика в окне со скруглёнными углами, верхние ~45% кадра.
6. Audio → MP3 от ElevenLabs (см. `docs/05_elevenlabs_voice_system.md` §8).
7. Captions → Auto captions → English → стиль **по одному слову** (в CapCut есть шаблоны «word by word» / highlight;
   названия в бета-версии для iPad могут отличаться). Положение — самый верх, ключевые слова вручную в мятную плашку.
8. Звуки: тихий «pop» на появлении плашек, клик/«дзинь» на ответе Claude (библиотека CapCut); музыка 6–10%.
9. Финал 1.5 с: экран поиска TikTok с ником (сделай один раз как картинку и используй во всех роликах).
10. Сохрани проект как «TEMPLATE — AI Desk» и для каждого видео дублируй его.

Ритм: смена кадра или плашки каждые **1–2 с**. Это важнее красоты.
