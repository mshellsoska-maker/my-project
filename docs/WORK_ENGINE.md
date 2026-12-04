# Work & Mission Engine

Update 3.0, phases 1–2. A shift is no longer one abstract mini-game: for professions that have missions, it is a
short **mission** of 2–3 **steps**, each played at a real **station** inside the workplace (till, displays, storage
rack, desk). The server generates, scores and pays; the client only shows and walks.

Code: `packages/game-engine/src/missions.ts` (pure, deterministic), `apps/api/src/routes/economy.ts` (shift
endpoints), `apps/web/src/screens/mission.tsx` (HUD + step panels), `apps/web/src/game/Interior3D.ts` (signs,
target marker, carried box), `apps/web/src/screens/interior.tsx` (wiring).

## Model
- **Template** — id, size, minimum difficulty and ordered steps `{ kind, at }`. 10 seller templates: rush hour,
  opening the store, delivery day, restock a shelf, help a customer, online order, returns desk, stock count, new
  prices, big basket.
- **Station** — `till`, displays `d1 d2 d3 i1 i2` (one product category each, from `shopLayout(buildingId)`), racks
  `r1 r2 r3` and `desk` in storage, `floor` (find steps: tap the displays themselves).
- **Step kinds** — `scan` (scan every item; a damaged barcode is typed from the price book), `till` (total with
  discounts; card, or cash with change in the fewest notes), `pickup` (boxes that add up to the request), `shelve`
  (place first-expiry-first, bin the expired), `find` (which display has these goods), `pricetags` (find the
  wrong tags), `receive` (OK / short / extra per delivery line), `refund` (store policy: 14 days, receipt → refund,
  none → exchange, opened household goods → decline), `count`, `pack` (heavy below, fragile on top).
- **Catalogue** — 25 retail products in 5 categories; each has a 3-digit code (101 + 7·id) for the keypad.

`generateMission(template, seed, difficulty, buildingId)` is deterministic: the server stores only the template and
seed on the shift and regenerates the mission whenever needed. `solveStep` gives the correct answer (shown after a
mistake as a kind explanation), `scoreStep` returns 0–1000 per step, `missionScore` the shift's score.

## Variety engine
`pickTemplate(rng, difficulty, recent)` skips the last 3 templates the player did and halves the weight of ones
seen in the last 6, among those allowed at the difficulty. The server reads the player's last 6 shift templates.

## Server flow
1. `POST /jobs/shift/start` — for `MISSION_WORK` (seller in shops/markets) the shift row gets `template` and
   `progress = '[]'`. Cafes and other professions keep the classic task.
2. `POST /jobs/shift/step {shiftId, step, answer}` — steps in order; the answer is validated by the step kind and
   scored on the server; one guarded `UPDATE … WHERE progress = ?` (a double submit gets 409). Returns
   `{ step, score, solution, progress, done }`.
3. `POST /jobs/shift/complete` — only when every step is done; pay from `missionScore` through the ledger, once.
All within the 45-statement budget (tested).

## Client
- The mission HUD shows the template, step dots and the next station ("Go" walks there, through doors if it is in
  another room); category signs float over the displays and a bouncing ▼ marks the target.
- While a `shelve` step follows a `pickup`, the player carries a box in their hands.
- Panels use their own keypad (no phone keyboard). Numbers and coins are big touch targets.

## Adding a profession
Add templates with the new station kinds to `missions.ts` (with engine tests: every template and seed solvable),
map the profession and building types in `MISSION_WORK`, add a panel per new step kind and locale strings.
Next candidates: warehouse worker (racks, pallets, picking lists), courier (route + hand-over), cafe (orders,
recipes at the counter).
