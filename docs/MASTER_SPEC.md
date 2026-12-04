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

## Update 3.0 — "Living World" (owner brief, 2026-12-04)
The owner's "Ultimate Master Update 3.0" is the priority source for gameplay, autonomous world, professions,
missions, visuals, economy and social features. It extends — never resets — the existing game, data and economy.

**Five linked layers:** personal life → social world → business → cities → civilization. Work of one employee
moves the organization, organizations move the city, cities move the civilization, which opens new options.

**Priorities (in order):** fun core gameplay · stability · controls · multiplayer · varied professions · a living
visual world · a connected economy · autonomous growth · scale · extras. A few deep professions beat many shallow.

**Key systems (logical modules, not services):** Work Engine (reusable actions: MoveTo, PickUp, Carry, Place,
Scan, Sort, Assemble, Inspect, Configure, Verify, …), Mission Engine (templates → missions with a state machine
Available → Assigned → In progress → Paused → Completed/Failed/Cancelled → Settled), Mission Variety Engine
(8–15 truly different templates per developed profession, recent-history anti-repeat), mission chains, Interactive
Workstations (id, position, state, actions, profession/permission requirements, sharing rules), Mastery and
Career 3.0 (ranks change duties, not only pay), World Director (rule-based needs → projects → contracts → jobs),
economic NPCs (clearly marked as system characters), Ambient World Engine (decorative traffic and pedestrians,
client-only, never in statistics or the economy), procedural city/decoration engine, technology epochs.

**Extra hard rules from 3.0:**
- Ambient NPCs and cars are decoration: no fake players, no fake statistics, no payouts. Economic NPCs are labelled.
- No mandatory paid AI APIs; missions come from verified templates and rules.
- World Director changes data only through the same server rules (budget, permissions, ledger) and is logged.
- Never punish absence (no decay of property, no guilt prompts, no artificial urgency); no gambling, no paid random
  rewards, no multi-level referral schemes; virtual assets never convert to real money.
- Free progression: profession, promotion, founding an organization and property never require payment.
- Founding 100: a real, server-checked cap; a certificate activated later, no empty organizations created upfront.
- Simulation level of detail and event-driven/offline catch-up; never simulate invisible decoration.
- Free text and DMs only with moderation, age limits and privacy settings (private chat: self-declared 16+, filter).

**Phases (order is a guide):** 0 audit · 1 core gameplay (Work/Mission engines, HUD, workstations) · 2 retail
experience (one profession to high quality) · 3 living city · 4 logistics · 5 construction · 6 cooperative play ·
7 career & business · 8 autonomous economy · 9 self-evolving world · 10 personal life · 11 civilization · 12 polish.
Status per phase: ROADMAP.md. Audit and next steps: PROGRESS.md.
