/**
 * Admin panel inside the Telegram bot (no Mini App needed): inline-keyboard menu and short commands for staff.
 *
 * Security: the update already passed the webhook secret. The sender is looked up by Telegram id and must have a
 * role in admin_roles; everyone else gets silence. Every action then goes through the regular admin API in-process
 * with an admin session token minted for that one request (2 min, never sent anywhere), so role areas, validation,
 * owner-only rules (grants, monetization/real_prizes), idempotency and the audit log are exactly those of the web
 * admin panel. Grants use the callback id as the idempotency key: a Telegram retry never grants twice.
 */
import type { Context } from "hono";
import { DEFAULT_FLAGS, type FeatureFlag } from "@parallel/shared";
import type { AppEnv } from "../env";
import { randomToken, sha256Hex, signSession } from "../lib/auth";
import { escapeHtml, tg } from "../lib/telegram";

type C = Context<AppEnv>;
type Kb = { text: string; callback_data: string }[][];
export interface Staff {
  userId: number;
  epoch: number;
  role: string;
  publicId: string | null;
}
export interface TgMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: { id: number };
  text?: string;
}
export interface TgCallback {
  id: string;
  from: { id: number };
  message?: { message_id: number; chat: { id: number; type: string } };
  data?: string;
}

const OWNER_FLAGS = new Set(["monetization", "real_prizes"]);
const PUBLIC_ID = /^[A-Z0-9]{4,16}$/i;

/** Staff member behind a Telegram account, or null (then the bot stays silent). */
export async function staffByTg(c: C, tgId: number): Promise<Staff | null> {
  const r = await c.var.db
    .prepare(
      `SELECT u.id, u.session_epoch, a.role, p.public_id FROM users u JOIN admin_roles a ON a.user_id = u.id
       LEFT JOIN player_profiles p ON p.user_id = u.id WHERE u.telegram_id = ? AND u.status != 'banned'`,
    )
    .bind(String(tgId))
    .first<{
      id: number;
      session_epoch: number;
      role: string;
      public_id: string | null;
    }>();
  return r
    ? {
        userId: r.id,
        epoch: r.session_epoch,
        role: r.role,
        publicId: r.public_id,
      }
    : null;
}

/** One admin API call as this staff member (same checks and audit as the web admin panel). */
async function api<T = Record<string, unknown>>(
  c: C,
  s: Staff,
  method: string,
  path: string,
  body?: unknown,
  key?: string,
): Promise<{ status: number; data: T & { error?: { message: string } } }> {
  if (!c.env.SESSION_SECRET)
    return {
      status: 500,
      data: { error: { message: "SESSION_SECRET missing" } } as T & {
        error: { message: string };
      },
    };
  const token = await signSession(
    c.env.SESSION_SECRET,
    s.userId,
    s.epoch,
    c.var.now + 120_000,
    "a",
  );
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
  };
  if (key) headers["idempotency-key"] = key;
  const res = await c.var.internal(
    new Request(`https://internal/api/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: { message: string };
  };
  return { status: res.status, data };
}

const send = (c: C, chat: number, text: string, kb?: Kb) =>
  tg(c.env, "sendMessage", {
    chat_id: chat,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(kb ? { reply_markup: { inline_keyboard: kb } } : {}),
  });
const edit = (c: C, chat: number, id: number, text: string, kb?: Kb) =>
  tg(c.env, "editMessageText", {
    chat_id: chat,
    message_id: id,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: kb ?? [] },
  });
const toast = (c: C, cb: TgCallback, text: string, alert = false) =>
  tg(c.env, "answerCallbackQuery", {
    callback_query_id: cb.id,
    text: text.slice(0, 190),
    show_alert: alert,
  });

const fmt = (n: number) => Math.round(n).toLocaleString("ru-RU");
const back: Kb[number] = [{ text: "⬅️ Меню", callback_data: "ad:menu" }];
const errText = (r: {
  status: number;
  data: { error?: { message: string } };
}) =>
  `❌ ${r.status === 403 ? "Нет прав" : r.status === 409 ? "Уже выполнено" : (r.data.error?.message ?? `Ошибка ${r.status}`)}`;

// ---------------------------------------------------------------- screens

async function menuScreen(c: C, s: Staff): Promise<[string, Kb]> {
  const maint = c.var.flags.maintenance;
  const text =
    `🛡 <b>PARALLEL · админка</b>\nРоль: <b>${s.role}</b>\n` +
    `Техработы: ${maint ? "🔴 <b>ВКЛЮЧЕНЫ</b> — игроки не могут играть" : "🟢 выключены"}\n\n` +
    "Команды:\n<code>/p имя или ID</code> — найти игрока\n<code>/grant ID сумма [причина]</code> — выдать PC\n" +
    "<code>/ban ID причина</code> · <code>/unban ID</code>\n<code>/maint on</code> · <code>/maint off</code>";
  const kb: Kb = [
    [
      { text: "📊 Обзор", callback_data: "ad:ov" },
      {
        text: maint ? "🟢 Выключить техработы" : "🛠 Включить техработы",
        callback_data: `ad:ft:maintenance:${maint ? 0 : 1}`,
      },
    ],
    [
      { text: "🚩 Флаги", callback_data: "ad:fl" },
      { text: "🚨 Жалобы", callback_data: "ad:rp" },
    ],
  ];
  if (s.role === "owner")
    kb.push([{ text: "🎁 Себе (тест)", callback_data: "ad:me" }]);
  kb.push([{ text: "🔑 Код для веб-админки", callback_data: "ad:code" }]);
  return [text, kb];
}

async function overviewScreen(c: C, s: Staff): Promise<[string, Kb]> {
  const r = await api<{
    players: number;
    dau: number;
    mau: number;
    economy: { issued: number; burned: number; circulating: number };
    openReports: number;
    openAppeals: number;
    rewardsInReview: number;
  }>(c, s, "GET", "/admin/overview");
  if (r.status !== 200) return [errText(r), [back]];
  const o = r.data;
  return [
    `📊 <b>Обзор</b>\n👥 Игроков: <b>${fmt(o.players)}</b>\n🟢 За сутки: <b>${fmt(o.dau)}</b> · за 30 дней: ${fmt(o.mau)}\n\n` +
      `💰 В обороте: <b>${fmt(o.economy.circulating)}</b> PC\nВыпущено: ${fmt(o.economy.issued)} · сожжено: ${fmt(o.economy.burned)}\n\n` +
      `🚨 Жалоб: ${o.openReports} · апелляций: ${o.openAppeals} · наград на проверке: ${o.rewardsInReview}`,
    [[{ text: "🔄 Обновить", callback_data: "ad:ov" }], back],
  ];
}

function flagsScreen(c: C, s: Staff): [string, Kb] {
  const kb: Kb = (Object.keys(DEFAULT_FLAGS) as FeatureFlag[]).map((f) => {
    const on = c.var.flags[f];
    const lock = OWNER_FLAGS.has(f) && s.role !== "owner" ? " 🔒" : "";
    // turning on money-related flags needs a second tap
    const data =
      !on && OWNER_FLAGS.has(f) ? `ad:fc:${f}` : `ad:ft:${f}:${on ? 0 : 1}:fl`;
    return [{ text: `${on ? "✅" : "▫️"} ${f}${lock}`, callback_data: data }];
  });
  kb.push(back);
  return [
    "🚩 <b>Флаги</b>\nНажми, чтобы переключить. Изменения применяются в течение минуты и пишутся в аудит.",
    kb,
  ];
}

function selfScreen(s: Staff): [string, Kb] {
  if (!s.publicId)
    return [
      "Сначала создай персонажа в игре — тогда можно выдавать ресурсы себе.",
      [back],
    ];
  const id = s.publicId;
  return [
    `🎁 <b>Себе для тестов</b> (<code>${id}</code>)\nСобственный персонаж выпадает из честного (F2P) рейтинга месяца. Всё пишется в аудит.`,
    [
      [
        { text: "+10 000 PC", callback_data: `ad:g:${id}:p:10000:me` },
        { text: "+100 000", callback_data: `ad:g:${id}:p:100000:me` },
        { text: "+1 000 000", callback_data: `ad:g:${id}:p:1000000:me` },
      ],
      [
        { text: "Ур. 10", callback_data: `ad:g:${id}:l:10:me` },
        { text: "Ур. 20", callback_data: `ad:g:${id}:l:20:me` },
        { text: "Ур. 50", callback_data: `ad:g:${id}:l:50:me` },
      ],
      [
        { text: "⚡ Энергия", callback_data: `ad:g:${id}:e:1:me` },
        { text: "📦 Материалы ×100", callback_data: `ad:g:${id}:m:100:me` },
      ],
      back,
    ],
  ];
}

interface PlayerRow {
  public_id: string;
  name: string;
  level: number;
  status: string;
  balance: number | null;
  last_active_at: number | null;
  created_at: number;
  supporter: number;
}

async function findPlayers(c: C, s: Staff, q: string) {
  const r = await api<{ items: PlayerRow[] }>(
    c,
    s,
    "GET",
    `/admin/players?q=${encodeURIComponent(q)}`,
  );
  return r.status === 200 ? r.data.items : null;
}

function ago(c: C, t: number | null) {
  if (!t) return "—";
  const m = Math.max(0, Math.round((c.var.now - t) / 60_000));
  return m < 60
    ? `${m} мин назад`
    : m < 1440
      ? `${Math.round(m / 60)} ч назад`
      : `${Math.round(m / 1440)} дн назад`;
}

async function playerScreen(
  c: C,
  s: Staff,
  publicId: string,
): Promise<[string, Kb]> {
  const items = await findPlayers(c, s, publicId);
  if (!items) return ["❌ Нет прав на просмотр игроков", [back]];
  const p = items.find((x) => x.public_id === publicId.toUpperCase());
  if (!p) return ["Игрок не найден", [back]];
  const st =
    p.status === "banned"
      ? "⛔ забанен"
      : p.status === "restricted"
        ? "⚠️ ограничен"
        : "✅ активен";
  const text =
    `👤 <b>${escapeHtml(p.name)}</b> · Ур. ${p.level}\nID: <code>${p.public_id}</code>\n💰 ${fmt(p.balance ?? 0)} PC\nСтатус: ${st}${p.supporter ? " · ⭐ supporter" : ""}\n` +
    `Был в игре: ${ago(c, p.last_active_at)}`;
  const id = p.public_id;
  const kb: Kb = [];
  if (s.role === "owner")
    kb.push(
      [
        { text: "+1 000 PC", callback_data: `ad:g:${id}:p:1000` },
        { text: "+10 000", callback_data: `ad:g:${id}:p:10000` },
        { text: "+100 000", callback_data: `ad:g:${id}:p:100000` },
      ],
      [
        { text: "⚡ Энергия", callback_data: `ad:g:${id}:e:1` },
        { text: "Ур. 10", callback_data: `ad:g:${id}:l:10` },
        { text: "📦 Материалы ×50", callback_data: `ad:g:${id}:m:50` },
      ],
    );
  kb.push(
    p.status === "banned"
      ? [{ text: "✅ Разбанить", callback_data: `ad:ub:${id}` }]
      : [{ text: "⛔ Забанить", callback_data: `ad:b:${id}` }],
  );
  kb.push([{ text: "🔄 Обновить", callback_data: `ad:p:${id}` }], back);
  return [text, kb];
}

async function reportsScreen(c: C, s: Staff): Promise<[string, Kb]> {
  const r = await api<{
    items: {
      id: number;
      reason: string;
      details: string | null;
      target_type: string;
      target_id: string;
      reporter: string | null;
    }[];
  }>(c, s, "GET", "/admin/reports");
  if (r.status !== 200) return [errText(r), [back]];
  const items = r.data.items.slice(0, 5);
  if (!items.length) return ["🚨 Открытых жалоб нет 👍", [back]];
  const lines = items.map(
    (x) =>
      `#${x.id} · ${x.target_type} <code>${escapeHtml(x.target_id)}</code> · ${escapeHtml(x.reason)}${x.details ? `\n   «${escapeHtml(x.details.slice(0, 120))}»` : ""}${x.reporter ? `\n   от ${escapeHtml(x.reporter)}` : ""}`,
  );
  const kb: Kb = items.map((x) => [
    { text: `✅ #${x.id} решена`, callback_data: `ad:rr:${x.id}:r` },
    { text: `✖️ #${x.id} отклонить`, callback_data: `ad:rr:${x.id}:d` },
  ]);
  kb.push(back);
  return [
    `🚨 <b>Открытые жалобы</b> (${r.data.items.length})\n\n${lines.join("\n")}`,
    kb,
  ];
}

async function loginCode(c: C, s: Staff) {
  const code = randomToken(24);
  await c.var.db
    .prepare(
      "INSERT INTO admin_login_codes (code_hash, user_id, expires_at) VALUES (?, ?, ?)",
    )
    .bind(await sha256Hex(code), s.userId, c.var.now + 10 * 60_000)
    .run();
  return `🔑 Код для веб-админки (10 мин, одноразовый):\n<code>${code}</code>`;
}

// ---------------------------------------------------------------- actions

type GrantKind = "p" | "l" | "e" | "m";
function grantBody(kind: GrantKind, n: number) {
  const reason = "via Telegram bot";
  if (kind === "p") return { pc: n, reason };
  if (kind === "l") return { level: n, reason };
  if (kind === "m") return { allMaterials: n, reason };
  return { energy: "full" as const, reason };
}
const grantLabel = (kind: GrantKind, n: number) =>
  kind === "p"
    ? `+${fmt(n)} PC`
    : kind === "l"
      ? `уровень ${n}`
      : kind === "m"
        ? `материалы ×${n}`
        : "полная энергия";

async function setFlag(c: C, s: Staff, flag: string, on: boolean) {
  const r = await api(c, s, "PUT", `/admin/flags/${encodeURIComponent(flag)}`, {
    enabled: on,
  });
  if (r.status === 200) c.set("flags", { ...c.var.flags, [flag]: on }); // show the new state right away
  return r;
}

async function moderate(
  c: C,
  s: Staff,
  publicId: string,
  action: "ban" | "unban",
  reason: string,
) {
  return api(
    c,
    s,
    "POST",
    `/admin/players/${encodeURIComponent(publicId)}/moderate`,
    { action, reason },
  );
}

// ---------------------------------------------------------------- entry points

/** Staff commands in a private chat. Returns false when the message is not an admin command (or not staff). */
export async function handleAdminCommand(
  c: C,
  msg: TgMessage,
): Promise<boolean> {
  const from = msg.from;
  if (!from || !msg.text || msg.chat.type !== "private") return false;
  const [raw, ...args] = msg.text.trim().split(/\s+/);
  const cmd = (raw ?? "").split("@")[0]!.toLowerCase();
  if (!["/admin", "/p", "/grant", "/ban", "/unban", "/maint"].includes(cmd))
    return false;
  const s = await staffByTg(c, from.id);
  if (!s) return cmd !== "/p"; // silence for players (a player's "/p" falls through to the usual help)
  const chat = msg.chat.id;
  switch (cmd) {
    case "/admin": {
      const [t, kb] = await menuScreen(c, s);
      await send(c, chat, t, kb);
      return true;
    }
    case "/p": {
      const q = args.join(" ").trim();
      if (!q) {
        await send(c, chat, "Напиши: <code>/p имя или ID</code>");
        return true;
      }
      const items = await findPlayers(c, s, q);
      if (!items) await send(c, chat, "❌ Нет прав на просмотр игроков");
      else if (!items.length) await send(c, chat, "Никого не нашёл");
      else if (items.length === 1 || items[0]!.public_id === q.toUpperCase()) {
        const [t, kb] = await playerScreen(c, s, items[0]!.public_id);
        await send(c, chat, t, kb);
      } else
        await send(
          c,
          chat,
          `Нашёл ${items.length}${items.length >= 50 ? "+" : ""}:`,
          items
            .slice(0, 10)
            .map((p) => [
              {
                text: `${p.name} · Ур. ${p.level} · ${p.public_id}`,
                callback_data: `ad:p:${p.public_id}`,
              },
            ]),
        );
      return true;
    }
    case "/grant": {
      const [id, amount, ...why] = args;
      const n = Number(amount);
      if (!id || !PUBLIC_ID.test(id) || !Number.isInteger(n) || n < 1) {
        await send(c, chat, "Формат: <code>/grant ID сумма [причина]</code>");
        return true;
      }
      const reason = why.join(" ").trim() || "via Telegram bot";
      const r = await api(
        c,
        s,
        "POST",
        `/admin/players/${id.toUpperCase()}/grant`,
        { pc: n, reason: reason.length >= 3 ? reason : "via Telegram bot" },
        `tgmsg_${chat}_${msg.message_id}`,
      );
      await send(
        c,
        chat,
        r.status === 200
          ? `✅ Выдано +${fmt(n)} PC игроку <code>${id.toUpperCase()}</code>`
          : errText(r),
      );
      return true;
    }
    case "/ban":
    case "/unban": {
      const [id, ...why] = args;
      const reason = why.join(" ").trim();
      if (!id || !PUBLIC_ID.test(id) || (cmd === "/ban" && reason.length < 3)) {
        await send(
          c,
          chat,
          cmd === "/ban"
            ? "Формат: <code>/ban ID причина</code>"
            : "Формат: <code>/unban ID</code>",
        );
        return true;
      }
      const r = await moderate(
        c,
        s,
        id.toUpperCase(),
        cmd === "/ban" ? "ban" : "unban",
        reason || "via Telegram bot",
      );
      await send(
        c,
        chat,
        r.status === 200
          ? `✅ ${cmd === "/ban" ? "Забанен" : "Разбанен"}: <code>${id.toUpperCase()}</code>`
          : errText(r),
      );
      return true;
    }
    case "/maint": {
      const v = (args[0] ?? "").toLowerCase();
      if (v !== "on" && v !== "off") {
        await send(
          c,
          chat,
          `Техработы сейчас: ${c.var.flags.maintenance ? "🔴 включены" : "🟢 выключены"}\n<code>/maint on</code> · <code>/maint off</code>`,
        );
        return true;
      }
      const r = await setFlag(c, s, "maintenance", v === "on");
      await send(
        c,
        chat,
        r.status === 200
          ? v === "on"
            ? "🛠 Техработы включены: игроки видят экран техработ, сотрудники играют."
            : "🟢 Техработы выключены: игра открыта."
          : errText(r),
      );
      return true;
    }
  }
  return false;
}

/** Inline-keyboard taps from the admin menu. */
export async function handleAdminCallback(c: C, cb: TgCallback): Promise<void> {
  const data = cb.data ?? "";
  if (
    !data.startsWith("ad:") ||
    !cb.message ||
    cb.message.chat.type !== "private"
  )
    return;
  const s = await staffByTg(c, cb.from.id);
  if (!s) {
    await toast(c, cb, "—");
    return;
  }
  const chat = cb.message.chat.id;
  const mid = cb.message.message_id;
  const parts = data.split(":");
  const show = async (screen: [string, Kb], note?: string) => {
    await toast(c, cb, note ?? "");
    await edit(c, chat, mid, screen[0], screen[1]);
  };
  switch (parts[1]) {
    case "menu":
      return show(await menuScreen(c, s));
    case "ov":
      return show(await overviewScreen(c, s));
    case "fl":
      return show(flagsScreen(c, s));
    case "fc": {
      const f = parts[2] ?? "";
      return show([
        `⚠️ Включить <b>${escapeHtml(f)}</b>?\n${f === "monetization" ? "Откроет магазин за Telegram Stars. Реальные платежи должны оставаться выключенными до проверки правил Telegram, возрастных требований и родительского согласия." : "Откроет реальные призы. Нужна проверка правил и юридических требований."}`,
        [
          [{ text: `Да, включить ${f}`, callback_data: `ad:ft:${f}:1:fl` }],
          [{ text: "Отмена", callback_data: "ad:fl" }],
        ],
      ]);
    }
    case "ft": {
      const [, , flag = "", v, from] = parts;
      const r = await setFlag(c, s, flag, v === "1");
      const note =
        r.status === 200
          ? `${flag}: ${v === "1" ? "ВКЛ" : "ВЫКЛ"}`
          : errText(r);
      return show(
        from === "fl" ? flagsScreen(c, s) : await menuScreen(c, s),
        note,
      );
    }
    case "me":
      return show(selfScreen(s));
    case "g": {
      const [, , id = "", kind, nRaw, from] = parts;
      const n = Number(nRaw);
      if (
        !PUBLIC_ID.test(id) ||
        !["p", "l", "e", "m"].includes(kind ?? "") ||
        !Number.isInteger(n)
      )
        return void (await toast(c, cb, "Bad button"));
      const r = await api(
        c,
        s,
        "POST",
        `/admin/players/${id}/grant`,
        grantBody(kind as GrantKind, n),
        `tgcb_${cb.id}`,
      );
      const note =
        r.status === 200
          ? `✅ ${grantLabel(kind as GrantKind, n)}`
          : errText(r);
      if (from === "me")
        return void (await toast(c, cb, note, r.status !== 200));
      return show(await playerScreen(c, s, id), note);
    }
    case "p":
      return show(await playerScreen(c, s, parts[2] ?? ""));
    case "b": {
      const id = parts[2] ?? "";
      return show([
        `⛔ Забанить <code>${escapeHtml(id)}</code>?\nИгрок выйдет из игры, его лоты и сделки отменятся. Действие пишется в аудит.`,
        [
          [{ text: "Да, забанить", callback_data: `ad:bb:${id}` }],
          [{ text: "Отмена", callback_data: `ad:p:${id}` }],
        ],
      ]);
    }
    case "bb":
    case "ub": {
      const id = parts[2] ?? "";
      const r = await moderate(
        c,
        s,
        id,
        parts[1] === "bb" ? "ban" : "unban",
        "via Telegram bot",
      );
      return show(
        await playerScreen(c, s, id),
        r.status === 200
          ? parts[1] === "bb"
            ? "⛔ Забанен"
            : "✅ Разбанен"
          : errText(r),
      );
    }
    case "rp":
      return show(await reportsScreen(c, s));
    case "rr": {
      const r = await api(
        c,
        s,
        "POST",
        `/admin/reports/${Number(parts[2])}/resolve`,
        { status: parts[3] === "r" ? "resolved" : "dismissed" },
      );
      return show(
        await reportsScreen(c, s),
        r.status === 200 ? "✅ Готово" : errText(r),
      );
    }
    case "code":
      await toast(c, cb, "");
      await send(c, chat, await loginCode(c, s));
      return;
    default:
      await toast(c, cb, "");
  }
}
