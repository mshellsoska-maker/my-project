# PARALLEL — master spec (condensed)

**"Your Second World".** A persistent, asynchronous multiplayer world inside a Telegram Mini App: life sim + city
builder + economy + business + social sandbox. The owner's original brief ("Ultimate Master Prompt v2.0") is
summarised here; this file is the reference for scope decisions.

## Pillars
1. **A living shared world** — 2.5D isometric, deterministic infinite map grown by players from Nova City (64×64),
   day/night, weather, NPC traffic and pedestrians, player-founded cities.
2. **Meaningful work and trade** — professions with skill-based mini-tasks, energy, production chains, NPC shops,
   market, exchange, direct trades, contracts; one soft currency (PC) on a double-entry ledger.
3. **Building together** — plots, buildings, upgrades, crowd-funded expansion projects, organizations with roles,
   cities with mayors, taxes and treasuries.
4. **Fair competition** — monthly UTC rankings (Global, F2P, Supporters, Business, Builders, Organizations,
   Cities, Professions) and championships with an equal start. Money never buys rank.
5. **Respectful monetization** — Telegram Stars for cosmetics/convenience only, OFF by default, owner-controlled.

## Hard rules
- Server is the only authority; no fake users, rankings, payments or auth. Unfinished features stay behind flags.
- Zero budget: Cloudflare free tier + Telegram. No paid service, purchase or plan without explicit owner approval.
- No secrets in git/logs/frontend; no bot token in the client; never trust `initDataUnsafe`.
- Local dev mode fully disabled in production. Never simulate a successful payment in production.
- No copied assets from other games; all art is procedural and original (see ASSET_LICENSES.md).
- No large-scale tests against public infrastructure without permission. Deploy only after owner permission.
- Languages: Russian and English.

## Platform surface
Mini App (game), Telegram bot (/start /play /profile /ranking /season /help /settings /paysupport, notifications,
deep links `startapp=city_<id>|player_<id>|building_<id>|org_<id>|plot_<id>|ranking|season|settings|championships`),
admin panel with audit logs.

See GAME_DESIGN.md for systems, ECONOMY.md for numbers, ARCHITECTURE.md for the technical design.
