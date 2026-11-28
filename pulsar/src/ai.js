// Обёртка над Cloudflare Workers AI с учётом себестоимости каждого запроса.
import { one, run, today, logError, bytesToBase64 } from './util.js';

export class BudgetError extends Error {}
export class AiError extends Error {}

function tokensEstimate(text) {
  return Math.ceil(String(text || '').length / 3);
}

export function llmCost(s, modelId, inTok, outTok) {
  const p = s.pricing[modelId] || { in: 0.3, out: 2.3 }; // неизвестная модель — считаем по верхней цене
  return (inTok * p.in + outTok * p.out) / 1e6;
}

export async function spentToday(env) {
  const r = await one(env, 'SELECT cost_usd, free_cost_usd FROM daily_stats WHERE day = ?', today());
  return { total: r ? r.cost_usd : 0, free: r ? r.free_cost_usd : 0 };
}

// Перед запросом: проверка глобального суточного бюджета (защита от расходов).
export async function checkBudget(env, s, isPaid) {
  const spent = await spentToday(env);
  if (spent.total >= s.daily_budget_usd) throw new BudgetError('total');
  if (!isPaid && spent.free >= s.daily_budget_usd * s.free_share) throw new BudgetError('free');
}

export async function addCost(env, cost, isPaid) {
  await run(
    env,
    `INSERT INTO daily_stats(day, cost_usd, free_cost_usd, requests) VALUES(?, ?, ?, 1)
     ON CONFLICT(day) DO UPDATE SET cost_usd = cost_usd + excluded.cost_usd,
       free_cost_usd = free_cost_usd + excluded.free_cost_usd, requests = requests + 1`,
    today(),
    cost,
    isPaid ? 0 : cost
  );
}

function extractText(r) {
  if (r == null) return '';
  if (typeof r === 'string') return r;
  if (typeof r.response === 'string') return r.response;
  if (r.response && typeof r.response === 'object') return JSON.stringify(r.response);
  if (r.choices && r.choices[0]) return r.choices[0].message?.content || r.choices[0].text || '';
  if (r.result) return extractText(r.result);
  return '';
}

export function cleanReply(t) {
  return String(t)
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/^[\s\S]*?<\/think>/, '')
    .trim();
}

export async function chat(env, s, modelKey, messages, maxTokens) {
  const m = s.models[modelKey] || s.models.fast;
  const ids = [m.id, ...(m.fallbacks || [])];
  let lastErr;
  for (const id of ids) {
    try {
      const r = await env.AI.run(id, { messages, max_tokens: maxTokens, temperature: 0.6 });
      const text = cleanReply(extractText(r));
      if (!text) throw new AiError('empty response');
      const inTok = r.usage?.prompt_tokens ?? tokensEstimate(messages.map((x) => x.content).join(' '));
      const outTok = r.usage?.completion_tokens ?? tokensEstimate(text);
      return { text, model: id, cost: llmCost(s, id, inTok, outTok) };
    } catch (e) {
      lastErr = e;
      await logError(env, `ai.chat ${id}`, e);
    }
  }
  throw new AiError(String(lastErr && lastErr.message));
}

// Подготовка промпта картинки: перевод на английский + модерация одним дешёвым запросом.
export async function prepareImagePrompt(env, s, prompt) {
  const sys =
    'You convert user requests into prompts for an image generator. Output ONLY a concise English prompt (max 60 words), no quotes. ' +
    'If the request asks for sexual content, nudity, minors in any suggestive context, gore, real-person deepfakes, hate symbols, or illegal activity, output exactly: BLOCKED';
  const r = await chat(env, s, 'fast', [
    { role: 'system', content: sys + ' /no_think' },
    { role: 'user', content: prompt.slice(0, 800) },
  ], 160);
  const out = r.text.replace(/^["'\s]+|["'\s]+$/g, '');
  return { prompt: out, blocked: /^BLOCKED\b/i.test(out), cost: r.cost };
}

export async function image(env, s, prompt) {
  const m = s.models.image;
  const steps = Math.min(8, Math.max(1, m.steps || 4));
  const r = await env.AI.run(m.id, { prompt, steps });
  const b64 = r && (r.image || r.result?.image);
  if (!b64) throw new AiError('no image');
  const tiles = 4; // 1024x1024 = 4 тайла 512x512
  const cost = tiles * s.pricing.image_tile_512 + steps * s.pricing.image_step;
  return { b64, cost, model: m.id };
}

export async function transcribe(env, s, bytes, durationSec) {
  const m = s.models.stt;
  const ids = [m.id, ...(m.fallbacks || [])];
  let lastErr;
  for (const id of ids) {
    try {
      const input = id.includes('large-v3-turbo') ? { audio: bytesToBase64(bytes) } : { audio: [...bytes] };
      const r = await env.AI.run(id, input);
      const text = (r && (r.text || r.result?.text || '')).trim();
      const minutes = Math.max(1, Math.ceil((durationSec || 60) / 60));
      return { text, cost: minutes * s.pricing.stt_minute, model: id };
    } catch (e) {
      lastErr = e;
      await logError(env, `ai.stt ${id}`, e);
    }
  }
  throw new AiError(String(lastErr && lastErr.message));
}
