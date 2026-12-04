import { afterEach, describe, expect, it } from "vitest";
import { setTgFetch } from "../src/lib/telegram";
import { makeWorld } from "./helpers";

type Sent = { method: string; body: Record<string, unknown> };

function bot() {
  const w = makeWorld();
  const sent: Sent[] = [];
  setTgFetch(async (url, init) => {
    sent.push({
      method: url.split("/").pop()!,
      body: JSON.parse(String(init.body)) as Record<string, unknown>,
    });
    return new Response(JSON.stringify({ ok: true, result: true }));
  });
  const h = { "x-telegram-bot-api-secret-token": "whsecret" };
  let u = 1;
  const say = (text: string, from = 999) =>
    w.req(
      "POST",
      "/telegram/webhook",
      {
        update_id: u++,
        message: {
          message_id: u,
          chat: { id: from, type: "private" },
          from: { id: from, language_code: "ru" },
          text,
        },
      },
      undefined,
      h,
    );
  const tap = (data: string, from = 999, id = `cb${u}x0000`) =>
    w.req(
      "POST",
      "/telegram/webhook",
      {
        update_id: u++,
        callback_query: {
          id,
          from: { id: from },
          message: { message_id: 42, chat: { id: from, type: "private" } },
          data,
        },
      },
      undefined,
      h,
    );
  const last = (method?: string) =>
    [...sent].reverse().find((x) => !method || x.method === method)!;
  const texts = () =>
    sent
      .filter(
        (x) => x.method === "sendMessage" || x.method === "editMessageText",
      )
      .map((x) => String(x.body.text));
  const buttons = (x: Sent) =>
    (
      (
        x.body.reply_markup as {
          inline_keyboard?: { text: string; callback_data: string }[][];
        }
      )?.inline_keyboard ?? []
    ).flat();
  return { w, sent, say, tap, last, texts, buttons };
}

describe("admin panel in the Telegram bot", () => {
  afterEach(() => setTgFetch((u, i) => fetch(u, i)));

  it("owner: menu, maintenance on/off, flags, grants (idempotent per tap), player search and ban — all audited", async () => {
    const { w, sent, say, tap, last, buttons } = bot();
    const owner = await w.player(999, "Owner");
    const p = await w.player(100, "Alice");

    await say("/admin");
    const menu = last("sendMessage");
    expect(String(menu.body.text)).toContain("админка");
    expect(buttons(menu).map((b) => b.callback_data)).toContain(
      "ad:ft:maintenance:1",
    );

    // maintenance from a button: players are locked out, the owner still plays; then off again
    await tap("ad:ft:maintenance:1");
    expect(
      w.one<{ enabled: number }>(
        "SELECT enabled FROM feature_flags WHERE key = 'maintenance'",
      ).enabled,
    ).toBe(1);
    expect(String(last("editMessageText").body.text)).toContain("ВКЛЮЧЕНЫ");
    w.advance(120_000);
    expect((await w.req("GET", "/me", undefined, p.token)).status).toBe(503);
    expect((await w.req("GET", "/me", undefined, owner.token)).status).toBe(
      200,
    );
    await say("/maint off");
    expect(String(last("sendMessage").body.text)).toContain("выключены");
    w.advance(120_000);
    expect((await w.req("GET", "/me", undefined, p.token)).status).toBe(200);
    expect(
      w.all("SELECT * FROM audit_logs WHERE action = 'flag.set'").length,
    ).toBe(2);

    // money flags need a confirmation screen first
    await tap("ad:fl");
    const fl = last("editMessageText");
    expect(
      buttons(fl).find((b) => b.text.includes("monetization"))!.callback_data,
    ).toBe("ad:fc:monetization");

    // a grant from the player card; Telegram retrying the same tap grants nothing more
    await say(`/p ${p.publicId}`);
    const card = last("sendMessage");
    expect(String(card.body.text)).toContain("Alice");
    const bal = () =>
      w.one<{ balance: number }>(
        "SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'",
        p.userId,
      ).balance;
    const before = bal();
    await tap(`ad:g:${p.publicId}:p:10000`, 999, "cb-grant-000001");
    await tap(`ad:g:${p.publicId}:p:10000`, 999, "cb-grant-000001");
    expect(bal()).toBe(before + 10_000);
    expect(w.ledgerSum()).toBe(0);
    expect(
      sent.some(
        (x) =>
          x.method === "answerCallbackQuery" &&
          String(x.body.text).includes("Уже выполнено"),
      ),
    ).toBe(true);

    // custom amount by command, self grants
    await say(`/grant ${p.publicId} 2500 test reward`);
    expect(bal()).toBe(before + 12_500);
    await tap(`ad:g:${owner.publicId}:l:10:me`);
    expect(
      w.one<{ level: number }>(
        "SELECT level FROM player_profiles WHERE user_id = ?",
        owner.userId,
      ).level,
    ).toBeGreaterThanOrEqual(10);
    // the heaviest button (all materials + the card redrawn) stays in one invocation's D1 budget, bot + admin API together
    await tap(`ad:g:${p.publicId}:m:50`);
    expect(w.lastQueries).toBeLessThanOrEqual(45);
    await tap(`ad:g:${owner.publicId}:m:100:me`);
    expect(w.lastQueries).toBeLessThanOrEqual(45);
    expect(
      w.all("SELECT * FROM audit_logs WHERE action = 'economy.grant'").length,
    ).toBe(5);

    // ban needs a confirmation tap, then the player is out
    await tap(`ad:b:${p.publicId}`);
    expect(String(last("editMessageText").body.text)).toContain("Забанить");
    await tap(`ad:bb:${p.publicId}`);
    expect((await w.req("GET", "/me", undefined, p.token)).status).toBe(401);
    await say(`/unban ${p.publicId}`);
    expect(
      w.one<{ status: string }>(
        "SELECT status FROM users WHERE id = ?",
        p.userId,
      ).status,
    ).toBe("active");
    expect(w.ledgerSum()).toBe(0);
  });

  it("is silent for players and keeps role limits for staff", async () => {
    const { w, sent, say, tap, last } = bot();
    await w.player(999, "Owner");
    const p = await w.player(100, "Alice");
    const mod = await w.player(300, "Mod");
    w.one(
      "INSERT INTO admin_roles (user_id, role, created_at) VALUES (?, 'moderator', 0)",
      mod.userId,
    );

    // a player gets nothing from admin commands or forged buttons
    const n = sent.length;
    await say("/admin", 100);
    await say(`/grant ${p.publicId} 1000000`, 100);
    await tap("ad:ft:maintenance:1", 100);
    expect(
      sent.slice(n).filter((x) => x.method !== "answerCallbackQuery"),
    ).toEqual([]);
    expect(
      w.all(
        "SELECT * FROM feature_flags WHERE key = 'maintenance' AND enabled = 1",
      ).length,
    ).toBe(0);

    // a moderator can search and ban, but cannot grant or change flags
    await say("/admin", 300);
    expect(String(last("sendMessage").body.text)).toContain("moderator");
    await say(`/grant ${p.publicId} 1000`, 300);
    expect(String(last("sendMessage").body.text)).toContain("Нет прав");
    await say("/maint on", 300);
    expect(String(last("sendMessage").body.text)).toContain("Нет прав");
    await tap("ad:ft:monetization:1:fl", 300);
    expect(
      w.all(
        "SELECT * FROM feature_flags WHERE key = 'monetization' AND enabled = 1",
      ).length,
    ).toBe(0);
    await say(`/ban ${p.publicId} spam links`, 300);
    expect(
      w.one<{ status: string }>(
        "SELECT status FROM users WHERE id = ?",
        p.userId,
      ).status,
    ).toBe("banned");
    expect(w.ledgerSum()).toBe(0);
  });
});
