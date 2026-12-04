# Roadmap (Update 3.0 phases)

Status legend: ✅ done and tested · 🟡 partly done · ⬜ not started. Honest status — a screen alone is not "done".

| Phase | What | Status |
|---|---|---|
| 0 Audit | Audit of the live build, docs updated to 3.0 | ✅ (PROGRESS.md "Audit 3.0") |
| 1 Core gameplay | Work Engine actions, Mission Engine (state machine, templates), Variety Engine, work HUD, workstations | 🟡 Mission Engine, Variety Engine, mission HUD, stations inside buildings done (WORK_ENGINE.md); mission chains, workstation upgrades, other professions to do |
| 2 Retail | Shop interior with shelves, till, stock, NPC customers, 8–15 seller templates | 🟡 10 seller templates at the till, displays, storage rack and desk, carried boxes; visible NPC customers and real shop stock to do |
| 3 Living city | Decorative buildings, density, districts, ambient traffic and pedestrians, lighting | 🟡 Nova City ×4, day/night, weather, seasons, tunnels; block decor, streets (pavers, curbs, signals, bus stops, furniture), traffic with signals/buses/cyclists, shop facades and night windows, live streets (players see each other); districts and NPC customers to do |
| 4 Logistics | Storekeeper, courier on the real map, carried goods, real stock moves | 🟡 deliver/stock/load mini-tasks; real stock moves only via production/market |
| 5 Construction | Sites with visual stages, collective projects | 🟡 construction projects and crowd-funding exist; staged visuals to do |
| 6 Co-op | Shared rooms, synced actions, team missions, async projects | 🟡 live rooms and streets; team missions to do |
| 7 Career & business | Ranks with duties, mastery, mission builder, delegation, portfolio | 🟡 org roles/permissions, businesses, HQ; career 3.0 to do |
| 8 Autonomous economy | Economic NPCs, supply/demand, recipes, World Director | 🟡 recipes, NPC shops, market; Director and NPC agents to do |
| 9 Self-evolving world | Procedural districts, migration, city stages | 🟡 deterministic chunks, player cities; growth rules to do |
| 10 Personal life | Property, interiors editor, goals, PARALLEL OS, biography | 🟡 homes, furnishing, outfits; OS/biography to do |
| 11 Civilization | Technologies, universities, megaprojects, alliances | ⬜ |
| 12 Polish | Art, sound, tutorial, perf, load tests (stepwise, controlled) | 🟡 tutorial, quality presets |

Constraints that hold for every phase: free tier only, server authority, ledger invariant, ≤45 statements per
request, no paid services without the owner's approval, no claims without tests.
