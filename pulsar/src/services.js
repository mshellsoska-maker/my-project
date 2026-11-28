// Общая бизнес-логика сервисов — используется и ботом, и Mini App.
import { one, all, run, now, today, logError } from './util.js';
import { MODES, SAFETY_PROMPT, BRAND } from './config.js';
import * as ai from './ai.js';
import { spend, refundSpend, logUsage, rateLimit, getUser, activePlan, balance, maybeRewardReferrer } from './billing.js';

export class UserError extends Error {
  constructor(message, code = 'user') {
    super(message);
    this.code = code;
  }
}

const tier = (plan) => (plan === 'free' ? 'free' : 'paid');

async function guard(env, s, userId, service) {
  const u = await getUser(env, userId);
  if (!u) throw new UserError('Пользователь не найден. Отправьте /start боту.');
  if (u.banned) throw new UserError('Доступ ограничен. Напишите в поддержку.', 'banned');
  if (service && s.services[service] === false) throw new UserError('Сервис временно недоступен.', 'disabled');
  if (!(await rateLimit(env, s, userId))) throw new UserError('Слишком часто 🙂 Подождите пару секунд.', 'rate');
  return u;
}

async function charge(env, s, u, credits) {
  const plan = activePlan(u);
  try {
    await ai.checkBudget(env, s, plan !== 'free');
  } catch (e) {
    if (e instanceof ai.BudgetError) {
      throw new UserError(
        e.message === 'free'
          ? 'Бесплатная мощность на сегодня исчерпана. Попробуйте завтра или оформите подписку — у платных тарифов приоритетный доступ. 💎'
          : 'Сервис сейчас перегружен, попробуйте немного позже. Кредиты не списаны.',
        'budget'
      );
    }
    throw e;
  }
  const take = await spend(env, s, u.id, credits);
  if (!take) {
    throw new UserError(
      plan === 'free'
        ? `Недостаточно кредитов (нужно ${credits}). Бесплатный лимит обновится завтра, или выберите тариф/пакет в разделе «Тарифы» 💎`
        : `Недостаточно кредитов (нужно ${credits}). Докупите пакет кредитов в разделе «Тарифы».`,
      'credits'
    );
  }
  return take;
}

export async function getOrCreateDialog(env, userId, dialogId, mode) {
  if (dialogId) {
    const d = await one(env, 'SELECT * FROM dialogs WHERE id = ? AND user_id = ?', dialogId, userId);
    if (d) return d;
  }
  const t = now();
  const r = await run(
    env,
    'INSERT INTO dialogs(user_id, title, mode, created_at, updated_at) VALUES(?, ?, ?, ?, ?)',
    userId, null, MODES[mode] ? mode : 'assistant', t, t
  );
  return one(env, 'SELECT * FROM dialogs WHERE id = ?', r.meta.last_row_id);
}

export async function doChat(env, s, userId, { dialogId, text, modelKey = 'fast', mode, via = 'app' }) {
  text = String(text || '').trim();
  if (!text) throw new UserError('Пустое сообщение');
  const u0 = await getUser(env, userId);
  const plan0 = u0 ? activePlan(u0) : 'free';
  const t0 = tier(plan0);
  if (text.length > s.max_input_chars[t0]) {
    throw new UserError(
      `Сообщение слишком длинное (${text.length} симв.). Максимум — ${s.max_input_chars[t0]}` +
        (t0 === 'free' ? '. На платных тарифах лимит больше.' : '.')
    );
  }
  if (modelKey === 'smart' && plan0 === 'free') {
    throw new UserError('Умная модель доступна на тарифах BASIC и выше 💎', 'plan');
  }
  if (!s.models[modelKey] || modelKey === 'image' || modelKey === 'stt') modelKey = 'fast';
  const dialog0 = dialogId ? await one(env, 'SELECT mode FROM dialogs WHERE id = ? AND user_id = ?', dialogId, userId) : null;
  const modeKey = MODES[mode] ? mode : dialog0 ? dialog0.mode : 'assistant';
  const service = MODES[modeKey].service;
  const u = await guard(env, s, userId, service);
  const credits = s.credit_costs[modelKey] || 1;
  const take = await charge(env, s, u, credits);
  const dialog = await getOrCreateDialog(env, userId, dialogId, modeKey);

  try {
    const hist = await all(
      env,
      'SELECT role, content FROM messages WHERE dialog_id = ? ORDER BY id DESC LIMIT ?',
      dialog.id, s.history_messages[t0]
    );
    hist.reverse();
    // Ограничиваем объём контекста (~контроль себестоимости).
    let budgetChars = 9000;
    const ctx = [];
    for (let i = hist.length - 1; i >= 0; i--) {
      budgetChars -= hist[i].content.length;
      if (budgetChars < 0) break;
      ctx.unshift({ role: hist[i].role, content: hist[i].content });
    }
    const mode = MODES[dialog.mode] || MODES.assistant;
    const sys = mode.prompt + SAFETY_PROMPT + ` Сегодня ${today()}.` + (modelKey === 'fast' ? ' /no_think' : '');
    const messages = [{ role: 'system', content: sys }, ...ctx, { role: 'user', content: text }];
    const r = await ai.chat(env, s, modelKey, messages, s.max_output_tokens[t0]);
    const t = now();
    await run(env, 'INSERT INTO messages(dialog_id, user_id, role, content, created_at) VALUES(?, ?, ?, ?, ?)', dialog.id, userId, 'user', text, t);
    await run(env, 'INSERT INTO messages(dialog_id, user_id, role, content, created_at) VALUES(?, ?, ?, ?, ?)', dialog.id, userId, 'assistant', r.text, t);
    await run(
      env,
      'UPDATE dialogs SET updated_at = ?, title = COALESCE(title, ?) WHERE id = ?',
      t, text.slice(0, 60), dialog.id
    );
    await ai.addCost(env, r.cost, plan0 !== 'free');
    await logUsage(env, userId, 'chat', r.model, credits, r.cost, true, via);
    await maybeRewardReferrer(env, s, userId).catch((e) => logError(env, 'referral', e));
    return { reply: r.text, dialogId: dialog.id, credits, mode: dialog.mode };
  } catch (e) {
    await refundSpend(env, userId, take);
    await logUsage(env, userId, 'chat', s.models[modelKey].id, 0, 0, false, via);
    if (e instanceof UserError) throw e;
    await logError(env, 'doChat', e);
    throw new UserError('Нейросеть временно недоступна. Кредиты возвращены, попробуйте ещё раз.', 'ai');
  }
}

export async function doImage(env, s, userId, { prompt, via = 'app' }) {
  prompt = String(prompt || '').trim();
  if (prompt.length < 3) throw new UserError('Опишите, что нарисовать (минимум 3 символа).');
  if (prompt.length > 800) throw new UserError('Описание слишком длинное (максимум 800 символов).');
  const u = await guard(env, s, userId, 'image');
  const plan = activePlan(u);
  const credits = s.credit_costs.image;
  const take = await charge(env, s, u, credits);
  let cost = 0;
  try {
    const prep = await ai.prepareImagePrompt(env, s, prompt);
    cost += prep.cost;
    if (prep.blocked) {
      await refundSpend(env, userId, take);
      await ai.addCost(env, cost, plan !== 'free');
      await logUsage(env, userId, 'image', 'blocked', 0, cost, false, via);
      throw new UserError('Такой запрос нарушает правила сервиса. Попробуйте другое описание.', 'blocked');
    }
    const img = await ai.image(env, s, prep.prompt);
    cost += img.cost;
    await ai.addCost(env, cost, plan !== 'free');
    await logUsage(env, userId, 'image', img.model, credits, cost, true, via);
    await maybeRewardReferrer(env, s, userId).catch((e) => logError(env, 'referral', e));
    return { b64: img.b64, prompt: prep.prompt, credits };
  } catch (e) {
    if (e instanceof UserError) throw e;
    await refundSpend(env, userId, take);
    if (cost) await ai.addCost(env, cost, plan !== 'free');
    await logUsage(env, userId, 'image', s.models.image.id, 0, cost, false, via);
    await logError(env, 'doImage', e);
    throw new UserError('Не удалось создать изображение. Кредиты возвращены, попробуйте ещё раз.', 'ai');
  }
}

export async function doVoice(env, s, userId, { bytes, duration, via = 'bot' }) {
  const u = await guard(env, s, userId, 'voice');
  const plan = activePlan(u);
  const maxMin = plan === 'free' ? 3 : 15;
  if (duration > maxMin * 60) {
    throw new UserError(`Слишком длинная запись. Максимум — ${maxMin} мин${plan === 'free' ? ' (на платных тарифах — 15 мин)' : ''}.`);
  }
  const minutes = Math.max(1, Math.ceil(duration / 60));
  const credits = minutes * s.credit_costs.voice_min;
  const take = await charge(env, s, u, credits);
  try {
    const r = await ai.transcribe(env, s, bytes, duration);
    await ai.addCost(env, r.cost, plan !== 'free');
    if (!r.text) {
      await logUsage(env, userId, 'voice', r.model, 0, r.cost, false, via);
      throw new UserError('Не удалось распознать речь. Кредиты возвращены.', 'empty');
    }
    await logUsage(env, userId, 'voice', r.model, credits, r.cost, true, via);
    const ins = await run(env, 'INSERT INTO transcripts(user_id, text, created_at) VALUES(?, ?, ?)', userId, r.text, now());
    await maybeRewardReferrer(env, s, userId).catch((e) => logError(env, 'referral', e));
    return { text: r.text, id: ins.meta.last_row_id, credits };
  } catch (e) {
    await refundSpend(env, userId, take);
    if (e instanceof UserError) throw e;
    await logUsage(env, userId, 'voice', s.models.stt.id, 0, 0, false, via);
    await logError(env, 'doVoice', e);
    throw new UserError('Не удалось расшифровать запись. Кредиты возвращены, попробуйте ещё раз.', 'ai');
  }
}

const SUPPORT_FAQ = (s) => `Ты — AI-помощник поддержки сервиса ${BRAND.name} (Telegram-бот и Mini App). Ты нейросеть, сообщай об этом при необходимости. Отвечай кратко и по-русски, используя только факты ниже. Если вопрос про возврат денег, спор, юридический вопрос или ты не знаешь ответа — предложи нажать «Написать человеку».
ФАКТЫ:
- Сервисы: AI-чат (быстрая модель — всем, умная — на платных тарифах), режимы: переводчик, копирайтер, контент-план, бизнес-помощник, помощник программиста; генерация изображений; расшифровка голосовых (отправьте голосовое сообщение боту в чат).
- Работают на моделях Cloudflare Workers AI (Qwen, Llama, FLUX, Whisper). Это не ChatGPT и не официальный продукт OpenAI/Anthropic/Google.
- Стоимость в кредитах: сообщение быстрой модели — ${s.credit_costs.fast}, умной — ${s.credit_costs.smart}, изображение — ${s.credit_costs.image}, минута голоса — ${s.credit_costs.voice_min}.
- Бесплатно: ${s.free_daily_credits} кредитов каждые сутки (обновление в 00:00 UTC = 03:00 МСК) + ${s.welcome_bonus} приветственных.
- Тарифы (Star-подписка на 30 дней с автопродлением): ${Object.values(s.plans).filter((p) => p.enabled).map((p) => `${p.title} — ${p.stars} ⭐, ${p.credits} кредитов`).join('; ')}. Пакеты без срока: ${Object.values(s.packs).filter((p) => p.enabled).map((p) => `${p.title} — ${p.stars} ⭐`).join('; ')}.
- Оплата только звёздами Telegram (⭐ Stars) — так требуют правила Telegram для цифровых услуг. Звёзды покупаются в самом Telegram.
- Отменить автопродление: Профиль → Подписка → «Отменить автопродление» (доступ сохранится до конца оплаченного периода) или в настройках Telegram.
- Реферальная программа: за каждого друга, который начал пользоваться сервисом, — ${s.referral.inviter_bonus} бонусных кредитов (до ${s.referral.monthly_cap} в месяц), другу — ${s.referral.invitee_bonus}. Денежных выплат нет.
- Промокод: Профиль → «Ввести промокод» или команда /promo КОД.
- Возвраты: команда /paysupport или «Написать человеку».
- История диалогов хранится 30 дней, её можно удалить в чате.`;

export async function doSupportAi(env, s, userId, question) {
  question = String(question || '').trim().slice(0, 1000);
  if (!question) throw new UserError('Напишите вопрос');
  const u = await getUser(env, userId);
  if (!u || u.banned) throw new UserError('Доступ ограничен');
  const d = today();
  const used = u.support_ai_date === d ? u.support_ai_used : 0;
  if (used >= s.support_ai_daily) throw new UserError('Лимит вопросов AI-поддержке на сегодня исчерпан. Нажмите «Написать человеку».');
  try {
    await ai.checkBudget(env, s, true);
  } catch {
    throw new UserError('AI-поддержка временно недоступна. Нажмите «Написать человеку».');
  }
  await run(
    env,
    'UPDATE users SET support_ai_used = CASE WHEN support_ai_date = ? THEN support_ai_used + 1 ELSE 1 END, support_ai_date = ? WHERE id = ?',
    d, d, userId
  );
  const r = await ai.chat(
    env,
    s,
    'fast',
    [
      { role: 'system', content: SUPPORT_FAQ(s) + ' /no_think' },
      { role: 'user', content: question },
    ],
    500
  );
  await ai.addCost(env, r.cost, true);
  await logUsage(env, userId, 'support_ai', r.model, 0, r.cost, true, 'app');
  return { answer: r.text };
}

export async function createTicket(env, s, userId, text) {
  text = String(text || '').trim().slice(0, 3000);
  if (text.length < 3) throw new UserError('Опишите вопрос подробнее');
  const open = await one(
    env,
    "SELECT COUNT(*) AS n FROM tickets WHERE user_id = ? AND created_at > ?",
    userId, now() - 3600
  );
  if (open && open.n >= 5) throw new UserError('Слишком много обращений за час. Мы ответим на предыдущие.');
  const r = await run(env, 'INSERT INTO tickets(user_id, text, created_at) VALUES(?, ?, ?)', userId, text, now());
  return r.meta.last_row_id;
}

export function userView(s, u) {
  const b = balance(s, u);
  return {
    id: u.id,
    first_name: u.first_name,
    username: u.username,
    plan: b.plan,
    plan_title: b.plan === 'free' ? 'FREE' : s.plans[b.plan]?.title || b.plan.toUpperCase(),
    plan_until: b.plan === 'free' ? 0 : u.plan_until,
    autorenew: b.plan !== 'free' && !!u.sub_charge_id && !u.sub_canceled,
    balance: b,
    total_requests: u.total_requests,
    model: u.model,
    notify: !!u.notify,
    created_at: u.created_at,
  };
}
