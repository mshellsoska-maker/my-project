# Economy

Soft currency **PC (Parallel Coins)**. No cash-out, no crypto, no conversion to real money. All values below are
defaults from `packages/shared/src/config.ts`; admins can tune them live (audited).

## Sources (MINT → players)
| Source | Default |
|---|---|
| Starting grant | 5,000 PC |
| Shifts | profession base pay × quality score × profession-level bonus, costs 10 energy |
| NPC contracts | 6 per day, reward per delivered unit |
| Building income | per-hour rate × level, capped hours |
| Savings interest | 0.2 %/day, capped 500 PC/day |
| Season track / monthly ranking rewards / championships | fixed reward bands |

## Sinks (players → SINK, burned)
| Sink | Default |
|---|---|
| NPC shop purchases | catalog value × shop markup |
| Market fee | 3 % (seller side) |
| Exchange fee | 2 % |
| Player transfers | 1 % fee, 50,000 PC/day limit |
| Land plots | from 1,500 PC, rising with distance from the centre |
| Construction / upgrades / expansion | PC + materials (expansion base 20,000 PC + planks/stone/parts) |
| Founding an organization / city | 2,000 PC / 25,000 PC (city: level 5+) |
| Bus and taxi fares | 10 PC / 2 PC per tile |

City sales tax (0–10 %, set by the mayor) goes to the city treasury, not to the sink.

## Production chains
Raw (wood, stone, metal, grain, cotton) → processed (planks, stone blocks, parts, flour, fabric) → goods (bread,
garments, toolkits, furniture). Recipes run as timed batches in owned buildings; biome bonuses apply. Materials
feed construction and expansion, which creates the long-term demand.

## Markets
- **Market:** fixed-price listings; items move to escrow when listed; atomic buy with fee; 7-day expiry.
- **Exchange:** order book for materials and food; up to 3 fills per order request; buy remainder reserved in ESCROW.
- **Direct trades:** revisioned offers; any change resets both confirmations; the swap is one atomic batch.
- NPC buy-back prices vary daily by demand to stabilise raw material prices.

## Health metrics (admin → Economy)
Issued vs burned PC, escrow, circulating supply, 7-day flows by ledger type, largest balances, price history.
Target: burn ≥ 60 % of issuance over a season; adjust fees, base pay or contract rewards if inflation appears.

## Fairness
Rankings use points from useful actions with daily caps, not balances. Purchases (Stars) never give ranking points
and remove the buyer from the F2P board that month.

## Monetization (Telegram Stars) — paid advantages
Owner decision 2026-12-03 (DECISIONS #14): paid advantages are allowed. Source of truth:
`packages/shared/src/catalog/premium.ts` (migration 0004 seeds the same products; a test checks they match).

| Offer | Effect |
|---|---|
| VIP (30 days; 7 days in the founder pack) | XP +25 %, shift pay +20 %, max energy +50, energy regeneration +50 %, construction/production time −25 %, +10 market listings, 12 outfit slots |
| Boosts, 24 h each (stack by extending) | XP +100 % · shift pay +50 % · construction/production time −50 % |
| Energy cell (×5) | refills energy to max, outside the daily food cap; not tradable |
| Speed-up token (×5) | −1 h of a construction project (anyone's) or of your production batch; not tradable |
| Founder pack (max 3 per player) | found an organization with no fee and no level requirement, 25 000 PC minted into its treasury (provenance `purchased`) + materials |
| PC packs, material kits, outfits, decor, supporter badge | fixed contents |

Rules: time cuts never exceed 75 %. Every effect is fixed and listed before buying; no random paid rewards, no
timers that pressure. Spending cap `starsDailyCap` (default 2500 ⭐ per rolling 24 h). Refunds (admin, after
Telegram's refund) take back PC up to the balance, items up to held quantity, VIP days, boost hours and unused
founder credits. Championships with real prizes give everyone the same task and attempts, so paid perks do not
apply. Real-money exchange of game assets is impossible: premium items are not tradable and Stars never move
between players. The `monetization` flag is OFF until the owner enables it.
