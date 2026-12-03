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
Rankings use points from useful actions with daily caps, not balances. Purchases (Stars) never give points, PC
for rankings, or exclusive power; they are cosmetic/convenience and remove the buyer from the F2P board that month.
