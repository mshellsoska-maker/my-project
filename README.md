# The AI Desk — Faceless Claude Cartoon Channel

Рабочая база TikTok-проекта: 3D-мульт про разговоры и работу с Claude, American English, faceless, голос James (ElevenLabs).
Открывать с iPad: приложение GitHub или Safari → этот репозиторий.

## С чего начать
1. `docs/09_final_format.md` — итоговый формат канала.
2. `docs/08_style_production_ipad.md` — промпты персонажей для Gemini (сделать один раз).
3. `production/V004_claude-runs-my-channel-day1/` — первый ролик.
4. `docs/05_elevenlabs_voice_system.md` — голос James и перенос аудио.

## Структура
| Путь | Содержимое |
|---|---|
| `CLAUDE.md` | правила агента (читается в каждой сессии) |
| `docs/00_capability_audit.md` | что агент реально может / не может |
| `docs/01_architecture.md` | конвейер, команды, хранилище, автоматизация |
| `docs/03_brand.md` | бренд, палитра, субтитры, серии |
| `docs/05_elevenlabs_voice_system.md` | Module 14: голос, настройки, лимиты, права, перенос в CapCut |
| `docs/07_reference_analysis.md` | разбор 5 референсов |
| `docs/08_style_production_ipad.md` | персонажи, стиль, сборка на iPad |
| `docs/09_final_format.md` | итоговый формат |
| `render/` | облачный рендерер видео |
| `archive/v1_ai-tools/` | первая версия (AI tools) |
| `production/VNNN_*/` | Production Package + `voiceover_elevenlabs.txt` + `voiceover_clean.txt` |
| `data/*.csv` | Trend / Idea / Published / Lessons + voice_log |
| `reports/` | отчёты DAILY / WEEKLY |
| `automation/daily_prompt.md` | промпт ежедневного запуска (не активирован) |

## Команды
START · DAILY · TREND · VIRAL · NICHE · PRODUCE · ANALYZE · BRAND · WEEKLY · AUTO · STATUS · UPDATE · VOICE
