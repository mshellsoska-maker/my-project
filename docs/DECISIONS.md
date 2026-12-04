# Decisions (ADR log)

1. **Cloudflare Workers + D1 + Workers Assets, one Worker.** Free tier, global, no servers. Static Mini App and
   admin are served by the same Worker; API under `/api/v1`.
2. **Hono** for routing (small, Workers-native), **zod** for validation shared with the client.
3. **Batch-as-transaction (`Tx` builder).** D1 has no interactive transactions; every mutation is one batch with
   in-batch assertions (`assert_tr` trigger), CHECK and UNIQUE constraints as race guards.
4. **Double-entry ledger** with MINT/SINK/ESCROW system wallets; invariant `SUM(balance)=0` tested.
5. **Stateless HMAC sessions** with a per-user epoch for revocation — no session table lookups per request.
6. **Polling, not WebSockets.** Presence/updates are polled with ETags; Durable Objects would leave the free plan
   sooner. Revisit at scale.
7. **Lazy + cron housekeeping** with idempotent status transitions instead of a job queue.
8. **Deterministic world** (seeded noise) so only player changes are stored.
9. **Procedural art** generated in code at runtime: zero asset licensing risk, tiny download, consistent style.
10. **Three.js 3D world, React for UI.** (Was Phaser 3 isometric sprites until 2026-12-03; replaced at the owner's
    request for a better, non-pixel look.) Low-poly procedural geometry batched per chunk keeps draw calls low on
    phones, and Three.js is smaller than Phaser (~129 KB vs ~340 KB gzip). React + Tailwind for sheets/menus; a
    small event bus bridges them.
13. **Modern Isometric Life art direction** (2026-12-03): orthographic true-isometric camera over the 3D scene
    (reads as a classic iso city builder but with real light/shadows), Dark Glass UI with fixed tokens, Manrope +
    Space Grotesk self-hosted (OFL). Graphics quality tiers with an auto mode that measures fps and steps down.
11. **Monetization OFF by default**, owner-only flags; purchases exclude from F2P board and never give points.
12. **Node dev server on `node:sqlite`** mirroring D1 semantics, so local dev and tests need no Cloudflare account.
14. **Paid advantages are allowed** (owner decision 2026-12-03, supersedes the "cosmetic/convenience only" part of
    #11). Stars buy VIP (XP/pay/energy/build bonuses), 24 h boosts, energy cells, speed-up tokens, materials, PC
    and a founder pack. Guard rails kept: every effect is fixed and shown before buying (no random paid rewards,
    no countdown pressure), a daily Stars cap, purchases still never give ranking points and remove the buyer from
    the F2P board for the month, championships with real prizes give everyone the same task so paid perks do not
    apply there, and the `monetization` flag stays OFF until the owner turns it on.
15. **Teleport instead of walking through streets** (owner decision 2026-12-03). Travel to a building or plot is
    instant and free; the client plays a beam effect. Walking/vehicles remain behind the `teleportTravel` config
    (set 0 to restore). Interiors will keep walking (room-scale movement is part of the multiplayer feel).
16. **Businesses are bought, not built only** (owner request 2026-12-03). Players buy workplaces and earn from the
    shifts of whoever works there. Revenue is new money (customers are the NPC economy), but wages come out of the
    owner's till and are held in escrow at shift start, so a worker is never unpaid and an owner can lose money by
    overpaying. Civic buildings stay with the city; one player can own at most three businesses.
17. **One interior plan for server and client** (2026-12-03). Interiors are generated from a seed by shared code, so
    the server can check access, slots and decor against exactly what the player sees, and no layout is stored per
    building. Only what players change (level, finish, decor, visibility) is stored.
18. **Real-time rooms on Durable Objects, one per building** (2026-12-03). Only interiors are real-time; the city
    stays asynchronous. A SQLite-backed DO (the only kind on Workers Free) with hibernatable WebSockets holds a
    building's live state in socket attachments; nothing per step is persisted. Access comes from a signed ticket
    the API issues after the normal access check, so the room server never queries D1. Rooms talk with a fixed
    list of quick messages until moderation and age rules for free text exist.
19. **Every organization has a building** (owner request 2026-12-03). Founding needs headquarters: a new `org_hq`
    (no income, so founding is not a cheap way to get a money-making building) on a free plot paid at the normal
    plot price, or a building the founder already owns. Homes, parks and civic buildings cannot be headquarters;
    one building holds at most one organization (unique index).
20. **Private text chat, 16+ self-declared** (owner decision 2026-12-03: "Текст с фильтром 16+"). Free-text private
    chat between two players, opened from a player's card or the person menu inside buildings. It works only when
    BOTH players switched on "I am 16 or older" in Settings — a self-declaration that the game cannot verify, and
    the UI and docs say so. Every message passes a stricter filter than public text (links, phone numbers, e-mails,
    @handles, messenger names, ru/en abuse including spaced-out and look-alike letters, shouting and repeated
    words), DB-counted limits (10/min, 300/day, 5 new conversations/day with non-friends, 3 messages to a stranger
    who has not replied, no identical repeat within 10 min), blocks either way, and no writing while restricted.
    Messages can be reported (the report keeps a snapshot), moderators can hide them (audited), and they are
    deleted after 30 days except while under an open report. Notifications are in-app only and never carry text.
21. **Live streets with area of interest** (owner request 2026-12-03). One street Durable Object per world;
    each player only receives players within 36 cells. Walking is planned on the server; the last tile is saved
    once per street session, guarded by `pos_at` so teleports win. Players can teleport to any open tile of the
    known world, not only to buildings and plots. Splitting the world into district spaces is the next step if
    one world outgrows a single object.

