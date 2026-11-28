/* Pulsar AI — Telegram Mini App (vanilla JS, без сборки) */
(function () {
  'use strict';
  const tg = window.Telegram && window.Telegram.WebApp;
  const S = {
    me: null,
    route: 'home',
    prev: 'home',
    chat: { dialogId: null, mode: 'assistant', model: 'fast', messages: [], sending: false, dialogs: [] },
    image: { busy: false, src: null, prompt: '' },
    support: { log: [], busy: false },
    admin: { tab: 'overview', data: {} },
  };
  const app = document.getElementById('app');
  const tabbar = document.getElementById('tabbar');

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
  const fmtDT = (ts) => (ts ? new Date(ts * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
  const haptic = (t = 'light') => { try { tg && tg.HapticFeedback && tg.HapticFeedback.impactOccurred(t); } catch (e) {} };
  const notifyH = (t) => { try { tg && tg.HapticFeedback && tg.HapticFeedback.notificationOccurred(t); } catch (e) {} };
  let toastTimer;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 2600);
  }

  async function api(path, body, method) {
    const res = await fetch('/api/' + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: { 'content-type': 'application/json', authorization: 'tma ' + (tg ? tg.initData : '') },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) { const err = new Error(data.error || 'Ошибка сети'); err.code = data.code; err.status = res.status; throw err; }
    return data;
  }

  const P = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-6h4v6"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.4A8 8 0 1 1 21 12Z"/><path d="M8.5 11h7M8.5 14.5h4.5"/>',
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
    gem: '<path d="M6 3h12l4 6-10 12L2 9l4-6Z"/><path d="M2 9h20M12 21 8 9l4-6 4 6-4 12"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    send: '<path d="M5 12h13M12 5l7 7-7 7"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18"/>',
    pen: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    brief: '<rect x="3" y="7" width="18" height="13" rx="3"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
    code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 4l-4 16"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
    brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1Z"/><path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    gift: '<rect x="3" y="8" width="18" height="5" rx="1.5"/><path d="M5 13v8h14v-8M12 8v13M12 8c-2-4-6-3-5 0M12 8c2-4 6-3 5 0"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 1-1 1.7v.5M12 17h.01"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    hist: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    tool: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z"/>',
    share: '<path d="M12 3v13M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M9 4h6M9 13h.01M15 13h.01M9.5 17h5M2 13v3M22 13v3"/>',
  };
  const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

  // Простой безопасный рендер Markdown
  function md(src) {
    const parts = String(src || '').split('```');
    return parts
      .map((part, i) => {
        if (i % 2) {
          const nl = part.indexOf('\n');
          const code = nl > -1 && /^[\w+#.-]*$/.test(part.slice(0, nl).trim()) ? part.slice(nl + 1) : part;
          return `<pre><code>${esc(code.replace(/\n$/, ''))}</code></pre>`;
        }
        let t = esc(part);
        t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/^#{1,6}\s+(.+)$/gm, '<b>$1</b>');
        const lines = t.split('\n');
        let out = '', inList = false;
        for (const ln of lines) {
          const m = ln.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
          if (m) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${m[1]}</li>`; continue; }
          if (inList) { out += '</ul>'; inList = false; }
          out += ln.trim() ? `<p>${ln}</p>` : '';
        }
        if (inList) out += '</ul>';
        return out;
      })
      .join('');
  }

  const C = () => S.me.config;
  const B = () => S.me.user.balance;
  const isFree = () => S.me.user.plan === 'free';

  // ---------- навигация ----------
  const TABS = [
    ['home', 'Главная', 'home'],
    ['chat', 'AI-чат', 'chat'],
    ['services', 'Сервисы', 'grid'],
    ['plans', 'Тарифы', 'gem'],
    ['profile', 'Профиль', 'user'],
  ];
  const SUB = ['image', 'support', 'admin', 'history'];

  function go(route, opts = {}) {
    if (route !== S.route && !SUB.includes(S.route)) S.prev = S.route;
    S.route = route;
    if (location.hash.slice(1) !== route) history.replaceState(null, '', '#' + route);
    window.scrollTo(0, 0);
    render();
    if (opts.after) opts.after();
  }

  function renderTabbar() {
    tabbar.hidden = false;
    tabbar.innerHTML = `<div class="in">${TABS.map(([r, t, ic]) => `<button class="tab ${S.route === r ? 'on' : ''}" data-act="go" data-r="${r}">${icon(ic)}<span>${t}</span></button>`).join('')}</div>`;
    if (tg && tg.BackButton) {
      if (SUB.includes(S.route)) tg.BackButton.show();
      else tg.BackButton.hide();
    }
  }

  function render() {
    renderTabbar();
    const r = S.route;
    const fn = { home: vHome, chat: vChat, services: vServices, plans: vPlans, profile: vProfile, image: vImage, support: vSupport, admin: vAdmin, history: vHistory }[r] || vHome;
    app.innerHTML = `<div class="screen">${fn()}</div>`;
    if (r === 'chat') afterChat();
    if (r === 'admin') loadAdmin();
    if (r === 'history') loadHistory();
  }

  // ---------- экраны ----------
  const SERVICES = [
    { id: 'chat', mode: 'assistant', icon: 'chat', name: 'AI-чат', desc: 'Вопросы, идеи, учёба, советы', cost: () => `${C().credit_costs.fast} кр.` },
    { id: 'image', icon: 'image', name: 'Изображения', desc: 'Картинка по описанию (FLUX)', cost: () => `${C().credit_costs.image} кр.`, route: 'image' },
    { id: 'translate', mode: 'translate', icon: 'globe', name: 'Переводчик', desc: 'RU ⇄ EN и другие языки', cost: () => `${C().credit_costs.fast} кр.` },
    { id: 'copywriter', mode: 'copywriter', icon: 'pen', name: 'Копирайтер', desc: 'Посты, описания, объявления', cost: () => `${C().credit_costs.fast} кр.` },
    { id: 'content_plan', mode: 'content_plan', icon: 'cal', name: 'Контент-план', desc: 'План постов для вашей ниши', cost: () => `${C().credit_costs.fast} кр.` },
    { id: 'business', mode: 'business', icon: 'brief', name: 'Бизнес-помощник', desc: 'КП, расчёты, ответы клиентам', cost: () => `${C().credit_costs.fast} кр.` },
    { id: 'coder', mode: 'coder', icon: 'code', name: 'Программист', desc: 'Код, ошибки, SQL, объяснения', cost: () => `${C().credit_costs.fast} кр.` },
    { id: 'voice', icon: 'mic', name: 'Голос → текст', desc: 'Перешлите голосовое боту в чат', cost: () => `${C().credit_costs.voice_min} кр./мин`, voice: true },
  ];
  const enabledServices = () => SERVICES.filter((x) => C().services[x.id] !== false);

  function toolCard(x) {
    return `<button class="tool" data-act="tool" data-id="${x.id}"><span class="cost">${esc(x.cost())}</span><span class="ic">${icon(x.icon)}</span><span class="nm">${esc(x.name)}</span><span class="ds">${esc(x.desc)}</span></button>`;
  }

  function balanceCard() {
    const u = S.me.user, b = u.balance;
    const cap = u.plan === 'free' ? C().free_daily_credits : (C().plans.find((p) => p.id === u.plan) || {}).credits || b.sub || 1;
    const cur = u.plan === 'free' ? b.daily : b.sub;
    const pct = Math.max(3, Math.min(100, Math.round((cur / cap) * 100)));
    return `<div class="hero">
      <div class="row between"><div class="row"><img class="logo" src="logo.svg" alt=""><div><div class="title">Pulsar <span class="gradtext">AI</span></div><div class="sub">${esc(C().brand.slogan)}</div></div></div>
      <span class="pill ${u.plan === 'free' ? '' : 'grad'}">${esc(u.plan_title)}</span></div>
      <div class="mt2 row between"><div><div class="sub">Доступно кредитов</div><div class="big">${b.total}</div></div>
      <div style="text-align:right" class="sub">${u.plan === 'free' ? `Бесплатно: ${b.daily} из ${C().free_daily_credits} сегодня` : `По тарифу: ${b.sub} · до ${fmtDate(u.plan_until)}`}<br>Бонусные: ${b.bonus}</div></div>
      <div class="meter"><i style="width:${pct}%"></i></div>
    </div>`;
  }

  function vHome() {
    const u = S.me.user;
    const popular = enabledServices().slice(0, 4);
    let h = balanceCard();
    if (C().order && C().order.enabled) h += orderCard();
    if (S.me.is_admin) h += `<button class="btn ghost block mt" data-act="go" data-r="admin">${icon('shield')} Админ-панель</button>`;
    h += `<h2>Популярное</h2><div class="grid">${popular.map(toolCard).join('')}</div>`;
    if (u.plan === 'free') {
      const p = C().plans[0];
      if (p) h += `<div class="card mt2 plan best"><div class="row between"><div><h3>Больше возможностей с ${esc(p.title)}</h3><div class="sub">${p.credits} кредитов на 30 дней, умная модель, длинные сообщения</div></div><span class="pill grad">${p.stars} ⭐</span></div><button class="btn block mt" data-act="go" data-r="plans">${icon('gem')} Смотреть тарифы</button></div>`;
    }
    h += `<div class="card mt">${C().services.voice !== false ? `<div class="li" data-act="tool" data-id="voice"><span class="ic">${icon('mic')}</span><div class="grow"><b>Голосовые → текст</b><div class="sub">Перешлите голосовое боту — получите расшифровку и краткое содержание</div></div><span class="chev">${icon('chev')}</span></div>` : ''}
      <div class="li" data-act="go" data-r="profile"><span class="ic">${icon('gift')}</span><div class="grow"><b>Пригласите друга</b><div class="sub">+${C().referral.inviter_bonus} кредитов вам и +${C().referral.invitee_bonus} другу</div></div><span class="chev">${icon('chev')}</span></div>
      <div class="li" data-act="go" data-r="support"><span class="ic">${icon('help')}</span><div class="grow"><b>Поддержка</b><div class="sub">AI-помощник отвечает сразу</div></div><span class="chev">${icon('chev')}</span></div></div>`;
    h += `<p class="sub center mt2">Работает на моделях Cloudflare Workers AI (Qwen, Llama, FLUX, Whisper). Pulsar AI — нейросеть, а не человек.</p>`;
    return h;
  }

  function orderCard() {
    return `<div class="card mt plan best"><div class="row between"><div class="row"><span class="ic" style="width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:var(--grad);color:#fff">${icon('bot')}</span><div><h3 style="margin:0">Telegram-бот для бизнеса</h3><div class="sub">Готов ${esc(C().order.eta_text)}</div></div></div><span class="pill grad">${C().order.price_rub} ₽</span></div>
      <ul class="sub" style="margin:10px 0 12px;padding-left:18px"><li>Приём заявок и записи — сразу вам в Telegram</li><li>Каталог услуг с ценами</li><li>AI-ответы на вопросы клиентов 24/7</li><li>Работает на нашем сервере — хостинг не нужен</li></ul>
      <button class="btn block" data-act="order">${icon('bot')} Заказать бота</button></div>`;
  }

  function vServices() {
    return `<div class="top"><h1>Сервисы</h1><span class="pill">${enabledServices().length} работают</span></div>
      ${C().order && C().order.enabled ? orderCard() : ''}
      <h2>AI-инструменты</h2><div class="grid g3">${enabledServices().map(toolCard).join('')}</div>
      <div class="card mt2 flat"><h3>Как считаются кредиты</h3><div class="kv"><span>Сообщение (быстрая модель)</span><b>${C().credit_costs.fast}</b></div><div class="kv"><span>Сообщение (умная модель)</span><b>${C().credit_costs.smart}</b></div><div class="kv"><span>Изображение</span><b>${C().credit_costs.image}</b></div><div class="kv"><span>Минута голоса</span><b>${C().credit_costs.voice_min}</b></div></div>`;
  }

  // ---------- чат ----------
  function vChat() {
    const ch = S.chat;
    const modes = C().modes;
    const smartLocked = isFree();
    const limit = isFree() ? C().limits.free : C().limits.paid;
    let msgs = '';
    if (!ch.messages.length) {
      const m = modes[ch.mode] || modes.assistant;
      const ex = {
        assistant: ['Объясни простыми словами, как работает инфляция', 'Составь план подготовки к собеседованию', 'Придумай 5 идей подарка коллеге до 2000 ₽'],
        translate: ['Translate: «Мы рады видеть вас снова»', 'Переведи на английский: «Доставка в течение 2 дней»'],
        copywriter: ['Напиши пост о запуске кофейни у метро', 'Описание товара: термокружка 450 мл'],
        content_plan: ['Контент-план на 14 дней для салона маникюра в Telegram'],
        business: ['Посчитай юнит-экономику доставки домашней еды', 'Напиши вежливый ответ клиенту на жалобу о задержке'],
        coder: ['Напиши функцию на Python для проверки email', 'Почему в JS 0.1 + 0.2 !== 0.3?'],
      }[ch.mode] || [];
      msgs = `<div class="empty"><img class="logo" src="logo.svg" alt=""><div><b>${esc(m.icon)} ${esc(m.title)}</b></div><div class="sub">${esc(m.hint)}</div>
        <div class="suggest">${ex.map((e) => `<button data-act="suggest" data-t="${esc(e)}">${esc(e)}</button>`).join('')}</div></div>`;
    } else {
      msgs = ch.messages.map(msgHtml).join('');
    }
    return `<div class="chat-screen">
      <div class="top"><h1>AI-чат</h1><div class="row">
        <button class="iconbtn" data-act="dialogs" aria-label="Диалоги">${icon('list')}</button>
        <button class="iconbtn" data-act="newchat" aria-label="Новый диалог">${icon('plus')}</button></div></div>
      <div class="chips">${Object.entries(modes).map(([k, m]) => `<button class="chip ${ch.mode === k ? 'on' : ''}" data-act="mode" data-k="${k}">${m.icon} ${esc(m.title)}</button>`).join('')}</div>
      <div class="row mt between"><div class="chips">
        <button class="chip ${ch.model === 'fast' ? 'on' : ''}" data-act="model" data-k="fast">${icon('bolt')} Быстрая · ${C().credit_costs.fast} кр.</button>
        <button class="chip ${ch.model === 'smart' ? 'on' : ''}" data-act="model" data-k="smart">${smartLocked ? icon('lock') : icon('brain')} Умная · ${C().credit_costs.smart} кр.</button>
      </div><span class="sub" id="bal">💎 ${B().total}</span></div>
      <div class="msgs" id="msgs">${msgs}${ch.sending ? '<div class="typing"><i></i><i></i><i></i></div>' : ''}</div>
      <div class="composer"><textarea id="inp" rows="1" maxlength="${limit}" placeholder="Сообщение…">${esc(ch.draft || '')}</textarea>
      <button class="send" id="sendbtn" data-act="send" ${ch.sending ? 'disabled' : ''} aria-label="Отправить">${ch.sending ? '<span class="spin"></span>' : icon('send')}</button></div>
    </div>`;
  }
  function msgHtml(m, i) {
    if (m.role === 'user') return `<div class="msg user">${esc(m.content)}</div>`;
    return `<div class="msg assistant">${md(m.content)}<div class="tools"><button data-act="copymsg" data-i="${i}">${'Копировать'}</button></div></div>`;
  }
  function afterChat() {
    const inp = document.getElementById('inp');
    if (!inp) return;
    const grow = () => { inp.style.height = 'auto'; inp.style.height = Math.min(160, inp.scrollHeight) + 'px'; S.chat.draft = inp.value; };
    inp.addEventListener('input', grow);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); sendChat(); } });
    grow();
    const on = document.querySelector('.chip.on[data-act="mode"]');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' });
    if (S.chat.messages.length) window.scrollTo(0, document.body.scrollHeight);
  }
  async function sendChat(textOverride) {
    const ch = S.chat;
    if (ch.sending) return;
    const inp = document.getElementById('inp');
    const text = (textOverride || (inp ? inp.value : '')).trim();
    if (!text) return;
    haptic();
    ch.messages.push({ role: 'user', content: text });
    ch.draft = '';
    ch.sending = true;
    render();
    try {
      const r = await api('chat', { dialog_id: ch.dialogId, text, mode: ch.mode, model: ch.model });
      ch.dialogId = r.dialogId;
      ch.messages.push({ role: 'assistant', content: r.reply });
      S.me.user.balance = r.balance;
      notifyH('success');
    } catch (e) {
      ch.messages.pop();
      ch.draft = text;
      notifyH('error');
      if (['credits', 'plan', 'budget'].includes(e.code)) confirmPlans(e.message);
      else toast(e.message);
    }
    ch.sending = false;
    if (S.route === 'chat') render();
  }
  function confirmPlans(msg) {
    openSheet(`<h3>Нужно больше кредитов</h3><p class="sub">${esc(msg)}</p><button class="btn block mt" data-act="sheetgo" data-r="plans">${icon('gem')} Тарифы</button><button class="btn ghost block mt" data-act="closesheet">Позже</button>`);
  }
  async function openDialogs() {
    try {
      const r = await api('dialogs');
      const list = r.dialogs.length
        ? r.dialogs.map((d) => `<div class="li" data-act="opendialog" data-id="${d.id}"><span class="ic">${esc((C().modes[d.mode] || {}).icon || '💬')}</span><div class="grow"><b>${esc(d.title || 'Диалог')}</b><div class="sub">${fmtDT(d.updated_at)}</div></div><button class="iconbtn" data-act="deldialog" data-id="${d.id}" aria-label="Удалить">${icon('trash')}</button></div>`).join('')
        : '<p class="sub center">Диалогов пока нет</p>';
      openSheet(`<h3>Диалоги</h3><p class="sub">Хранятся 30 дней</p><div class="list mt">${list}</div>`);
    } catch (e) { toast(e.message); }
  }

  // ---------- изображения ----------
  function vImage() {
    const im = S.image;
    const ex = ['Уютная кофейня в стиле киберпанк, неон, дождь', 'Логотип-маскот для пекарни: улыбающийся круассан', 'Акварельный пейзаж: Байкал на рассвете', 'Фотореалистичный рыжий кот-космонавт'];
    return `<div class="top"><h1>Изображения</h1><span class="pill">${C().credit_costs.image} кр. · 💎 ${B().total}</span></div>
      <div class="card"><label class="field" style="margin:0"><span>Опишите картинку (можно по-русски)</span><textarea class="input" id="iprompt" maxlength="800" placeholder="Например: маяк на скале во время шторма, масло">${esc(im.prompt)}</textarea></label>
      <div class="chips mt">${ex.map((e) => `<button class="chip" data-act="iex" data-t="${esc(e)}">${esc(e)}</button>`).join('')}</div>
      <button class="btn block mt" data-act="gen" ${im.busy ? 'disabled' : ''}>${im.busy ? '<span class="spin"></span> Рисую…' : icon('spark') + ' Создать'}</button></div>
      <div class="imgbox">${im.src ? `<img src="${im.src}" alt="Сгенерированное изображение">` : im.busy ? '<div class="shimmer"></div><span class="sub">Генерация 5–15 секунд…</span>' : `<span class="sub">${icon('image')}</span>`}</div>
      ${im.src ? '<p class="sub center">Изображение также отправлено вам в чат с ботом — оттуда его удобно сохранить или переслать.</p>' : ''}
      <p class="sub">Запрещены откровенные, жестокие и незаконные изображения, а также фейки с реальными людьми.</p>`;
  }
  async function genImage() {
    const el = document.getElementById('iprompt');
    const prompt = (el ? el.value : '').trim();
    S.image.prompt = prompt;
    if (prompt.length < 3) return toast('Опишите картинку подробнее');
    S.image.busy = true;
    S.image.src = null;
    render();
    try {
      const r = await api('image', { prompt });
      S.image.src = r.image;
      S.me.user.balance = r.balance;
      notifyH('success');
    } catch (e) {
      notifyH('error');
      if (['credits', 'budget'].includes(e.code)) confirmPlans(e.message);
      else toast(e.message);
    }
    S.image.busy = false;
    if (S.route === 'image') render();
  }

  // ---------- тарифы ----------
  function vPlans() {
    const u = S.me.user;
    const c = C();
    let h = `<div class="top"><h1>Тарифы</h1><span class="pill">Оплата ⭐ Stars</span></div>`;
    if (c.payments_mode !== 'live') h += `<div class="banner">⚙️ Приём оплаты включается — пока пользуйтесь бесплатными кредитами.${S.me.is_admin ? ' Вы администратор: покупка проведёт тестовую оплату (не считается выручкой).' : ''}</div>`;
    h += `<div class="card plan mt"><div class="row between"><h3>FREE</h3><span class="price">0 ⭐</span></div><ul><li>${c.free_daily_credits} кредитов каждые сутки</li><li>Все сервисы, быстрая модель</li><li>Сообщения до ${c.limits.free} символов</li></ul>${u.plan === 'free' ? '<span class="pill ok">Текущий тариф</span>' : ''}</div>`;
    c.plans.forEach((p, i) => {
      const cur = u.plan === p.id;
      h += `<div class="card plan ${i === 1 ? 'best' : ''}"><div class="row between"><div class="row"><h3>${esc(p.title)}</h3>${i === 1 ? '<span class="pill grad">Популярный</span>' : ''}</div><div><span class="price">${p.stars} ⭐</span><span class="sub"> / 30 дн.</span></div></div>
        <ul><li>${p.credits} кредитов на 30 дней (≈ ${Math.floor(p.credits / c.credit_costs.fast)} сообщений или ${Math.floor(p.credits / c.credit_costs.image)} картинок)</li><li>Умная модель Llama 3.3 70B</li><li>Сообщения до ${c.limits.paid} символов, длинная память диалога</li><li>Голосовые до 15 минут, приоритет при нагрузке</li><li>Автопродление, отмена в любой момент</li></ul>
        ${cur ? `<span class="pill ok">Активен до ${fmtDate(u.plan_until)}</span>` : `<button class="btn block" data-act="buy" data-k="${p.key}">Оформить за ${p.stars} ⭐</button>`}</div>`;
    });
    if (c.packs.length) {
      h += `<h2>Пакеты кредитов</h2><p class="sub">Не сгорают, тратятся после дневного лимита и кредитов подписки.</p><div class="grid">`;
      h += c.packs.map((p) => `<div class="card plan"><h3>${esc(p.title)}</h3><div class="price">${p.stars} ⭐</div><button class="btn block sm mt" data-act="buy" data-k="${p.key}">Купить</button></div>`).join('');
      h += `</div>`;
    }
    h += `<div class="card mt2 flat"><h3>Важно</h3><p class="sub">Оплата проходит в Telegram звёздами ⭐ — их можно купить прямо в Telegram. Покупая, вы принимаете <a href="#" data-act="legal" data-k="terms">условия</a>. Вопросы по оплате — /paysupport в боте.</p></div>`;
    return h;
  }
  async function buy(key) {
    haptic('medium');
    try {
      const r = await api('invoice', { product: key });
      if (r.test) { toast('🧪 Тестовая оплата проведена'); await refreshMe(); return render(); }
      if (tg && tg.openInvoice) {
        tg.openInvoice(r.link, async (status) => {
          if (status === 'paid') { notifyH('success'); toast('✅ Оплата прошла!'); setTimeout(async () => { await refreshMe(); render(); }, 1500); }
          else if (status === 'failed') toast('Оплата не прошла');
        });
      } else location.href = r.link;
    } catch (e) { toast(e.message); }
  }

  // ---------- профиль ----------
  function vProfile() {
    const u = S.me.user, b = u.balance, ref = S.me.referral;
    const name = u.first_name || u.username || 'Пользователь';
    let h = `<div class="top"><h1>Профиль</h1>${S.me.is_admin ? `<button class="btn ghost sm" data-act="go" data-r="admin">${icon('shield')} Админ</button>` : ''}</div>
      <div class="card"><div class="row"><div class="ic" style="width:52px;height:52px;border-radius:16px;display:grid;place-items:center;background:var(--grad);color:#fff;font-weight:800;font-size:22px">${esc(name.slice(0, 1).toUpperCase())}</div>
      <div class="grow"><b>${esc(name)}</b><div class="sub">${u.username ? '@' + esc(u.username) + ' · ' : ''}с нами с ${fmtDate(u.created_at)}</div></div><span class="pill ${u.plan === 'free' ? '' : 'grad'}">${esc(u.plan_title)}</span></div>
      <div class="mt"><div class="kv"><span>Доступно кредитов</span><b>${b.total}</b></div>
      ${u.plan === 'free' ? `<div class="kv"><span>Бесплатные сегодня</span><b>${b.daily}</b></div>` : `<div class="kv"><span>По тарифу</span><b>${b.sub}</b></div><div class="kv"><span>Действует до</span><b>${fmtDate(u.plan_until)}</b></div><div class="kv"><span>Автопродление</span><b>${u.autorenew ? 'включено' : 'выключено'}</b></div>`}
      <div class="kv"><span>Бонусные</span><b>${b.bonus}</b></div><div class="kv"><span>Всего запросов</span><b>${u.total_requests}</b></div></div>
      ${u.plan !== 'free' ? (u.autorenew ? `<button class="btn ghost block mt" data-act="sub" data-k="cancel">Отменить автопродление</button>` : '') : `<button class="btn block mt" data-act="go" data-r="plans">${icon('gem')} Выбрать тариф</button>`}
      </div>`;
    h += `<h2>Пригласить друга</h2><div class="card"><p class="sub" style="margin-top:0">Друг получит +${C().referral.invitee_bonus} кредитов, вы — +${C().referral.inviter_bonus}, когда он сделает ${C().referral.activation_requests} запроса (до ${C().referral.monthly_cap} друзей в месяц). Бонусы — кредиты, не деньги.</p>
      ${ref.link ? `<div class="input" style="font-size:13px;word-break:break-all">${esc(ref.link)}</div><div class="row mt"><button class="btn grow" data-act="share">${icon('share')} Поделиться</button><button class="btn ghost" data-act="copyref">${icon('copy')}</button></div>` : ''}
      <div class="row mt between sub"><span>Приглашено: <b>${ref.invited}</b></span><span>Засчитано: <b>${ref.rewarded}</b></span><span>Получено: <b>${ref.credits}</b></span></div></div>`;
    h += `<h2>Настройки</h2><div class="card"><div class="row between"><div><b>Уведомления</b><div class="sub">Об оплатах, окончании тарифа, бонусах</div></div><label class="switch"><input type="checkbox" data-act="notify" ${u.notify ? 'checked' : ''}><i></i></label></div>
      <div class="row between mt"><div><b>Модель в боте</b><div class="sub">Для сообщений в чате с ботом</div></div><div class="chips"><button class="chip ${u.model !== 'smart' ? 'on' : ''}" data-act="botmodel" data-k="fast">Быстрая</button><button class="chip ${u.model === 'smart' ? 'on' : ''}" data-act="botmodel" data-k="smart">Умная</button></div></div>
      <div class="row mt"><input class="input grow" id="promo" placeholder="Промокод" maxlength="32" autocapitalize="characters"><button class="btn" data-act="promo">OK</button></div></div>`;
    h += `<div class="card mt flat list">
      <div class="li" data-act="go" data-r="history"><span class="ic">${icon('hist')}</span><div class="grow"><b>История</b><div class="sub">Запросы и покупки</div></div><span class="chev">${icon('chev')}</span></div>
      <div class="li" data-act="go" data-r="support"><span class="ic">${icon('help')}</span><div class="grow"><b>Поддержка</b></div><span class="chev">${icon('chev')}</span></div>
      <div class="li" data-act="legal" data-k="terms"><span class="ic">${icon('doc')}</span><div class="grow"><b>Условия использования</b></div><span class="chev">${icon('chev')}</span></div>
      <div class="li" data-act="legal" data-k="privacy"><span class="ic">${icon('shield')}</span><div class="grow"><b>Конфиденциальность</b></div><span class="chev">${icon('chev')}</span></div>
      <div class="li" data-act="deldata"><span class="ic">${icon('trash')}</span><div class="grow"><b>Удалить мою переписку</b><div class="sub">Диалоги и расшифровки</div></div></div></div>`;
    return h;
  }

  function vHistory() {
    return `<div class="top"><h1>История</h1></div><div id="hist" class="card"><p class="sub center">Загрузка…</p></div>`;
  }
  async function loadHistory() {
    try {
      const r = await api('history');
      const names = { chat: '💬 Чат', image: '🎨 Картинка', voice: '🎙 Голос', support_ai: '🆘 Поддержка' };
      const el = document.getElementById('hist');
      if (!el) return;
      el.innerHTML = `<h3>Покупки</h3>${r.payments.length ? r.payments.map((p) => `<div class="kv"><span>${fmtDT(p.created_at)} · ${esc(p.product)}${p.is_test ? ' [тест]' : ''}</span><b>${p.stars} ⭐${p.status === 'refunded' ? ' ↩️' : ''}</b></div>`).join('') : '<p class="sub">Покупок пока нет</p>'}
        <h3 class="mt2">Запросы</h3>${r.usage.length ? r.usage.map((x) => `<div class="kv"><span>${fmtDT(x.created_at)} · ${names[x.kind] || esc(x.kind)} · ${x.via === 'bot' ? 'бот' : 'приложение'}</span><b>${x.ok ? '−' + x.credits : 'ошибка, 0'}</b></div>`).join('') : '<p class="sub">Запросов пока нет</p>'}`;
    } catch (e) { toast(e.message); }
  }

  // ---------- поддержка ----------
  function vSupport() {
    const log = S.support.log;
    const faq = ['Как отменить подписку?', 'Чем отличаются модели?', 'Как купить звёзды?', 'Когда обновляются бесплатные кредиты?'];
    return `<div class="top"><h1>Поддержка</h1><span class="pill">🤖 AI-помощник</span></div>
      <div class="card"><p class="sub" style="margin-top:0">Отвечает нейросеть по базе знаний сервиса. Для споров, возвратов и сложных вопросов — «Написать человеку».</p>
      <div class="chips">${faq.map((q) => `<button class="chip" data-act="faq" data-t="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div class="msgs">${log.map((m) => (m.role === 'user' ? `<div class="msg user">${esc(m.content)}</div>` : `<div class="msg assistant">${md(m.content)}</div>`)).join('')}${S.support.busy ? '<div class="typing"><i></i><i></i><i></i></div>' : ''}</div>
      <div class="row"><input class="input grow" id="sq" placeholder="Ваш вопрос…" maxlength="1000"><button class="btn" data-act="ask" ${S.support.busy ? 'disabled' : ''}>${icon('send')}</button></div></div>
      <h2>Написать человеку</h2><div class="card"><textarea class="input" id="ticket" maxlength="3000" placeholder="Опишите проблему: что произошло, когда, что ожидали"></textarea><button class="btn block mt" data-act="ticket">Отправить обращение</button><p class="sub">Ответ придёт в чат с ботом. Вопросы по оплате и возвратам — тоже сюда или /paysupport.</p></div>`;
  }
  async function ask(q) {
    const el = document.getElementById('sq');
    q = (q || (el ? el.value : '')).trim();
    if (!q || S.support.busy) return;
    S.support.log.push({ role: 'user', content: q });
    S.support.busy = true;
    render();
    try {
      const r = await api('support/ask', { question: q });
      S.support.log.push({ role: 'assistant', content: r.answer });
    } catch (e) { S.support.log.push({ role: 'assistant', content: e.message }); }
    S.support.busy = false;
    if (S.route === 'support') render();
  }

  // ---------- админ ----------
  const ATABS = [['overview', 'Обзор'], ['orders', 'Заказы'], ['settings', 'Настройки'], ['plans', 'Тарифы'], ['marketing', 'Реклама'], ['promos', 'Промокоды'], ['users', 'Пользователи'], ['payments', 'Платежи'], ['tickets', 'Обращения'], ['errors', 'Ошибки']];
  function vAdmin() {
    if (!S.me.is_admin) return '<p class="sub">Нет доступа</p>';
    return `<div class="top"><h1>Админ-панель</h1><button class="iconbtn" data-act="arefresh" aria-label="Обновить">${icon('hist')}</button></div>
      <div class="seg">${ATABS.map(([k, t]) => `<button class="${S.admin.tab === k ? 'on' : ''}" data-act="atab" data-k="${k}">${t}</button>`).join('')}</div><div id="admin"><p class="sub center">Загрузка…</p></div>`;
  }
  async function loadAdmin() {
    const el = () => document.getElementById('admin');
    const t = S.admin.tab;
    try {
      let html = '';
      if (t === 'overview') html = aOverview(await api('admin/stats'));
      if (t === 'settings' || t === 'plans') { const r = await api('admin/settings'); S.admin.settings = r.settings; html = t === 'settings' ? aSettings(r.settings) : aPlans(r.settings); }
      if (t === 'marketing') { const [st, posts, set] = await Promise.all([api('admin/stats'), api('admin/posts'), api('admin/settings')]); S.admin.settings = set.settings; html = aMarketing(st, posts.posts, set.settings); }
      if (t === 'orders') { const [set, ord] = await Promise.all([api('admin/settings'), api('admin/orders')]); S.admin.settings = set.settings; html = aOrders(set.settings, ord.orders); }
      if (t === 'promos') html = aPromos((await api('admin/promos')).promos);
      if (t === 'users') html = aUsers((await api('admin/users' + (S.admin.q ? '?q=' + encodeURIComponent(S.admin.q) : ''))).users);
      if (t === 'payments') html = aPayments((await api('admin/payments')).payments);
      if (t === 'tickets') html = aTickets((await api('admin/tickets')).tickets);
      if (t === 'errors') html = aErrors((await api('admin/errors')).errors);
      if (el() && S.admin.tab === t) el().innerHTML = html;
    } catch (e) { if (el()) el().innerHTML = `<p class="sub">${esc(e.message)}</p>`; }
  }
  const kpi = (l, v, h = '') => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div>${h ? `<div class="h">${h}</div>` : ''}</div>`;
  const usd = (x) => { const n = Number(x || 0); return (n < 0 ? '−$' : '$') + Math.abs(n).toFixed(Math.abs(n) < 1 ? 3 : 2); };
  function aOverview(st) {
    const u = st.users, r = st.revenue, c = st.costs;
    let h = `${st.payments_mode !== 'live' ? '<div class="banner">Оплата в тестовом режиме. Включите боевой режим во вкладке «Настройки».</div>' : '<div class="banner info">💳 Оплата в боевом режиме (Telegram Stars)</div>'}
      <div class="kpis mt">${kpi('Пользователи', u.total, `+${u.new_today || 0} сегодня · +${u.new_7d || 0} за 7 дн.`)}${kpi('Активные', u.active_today || 0, `за 7 дн.: ${u.active_7d || 0}`)}${kpi('Платные подписки', u.paid_active || 0, `плательщиков: ${r.payers}`)}
      ${kpi('Выручка 30 дн.', r.stars_30d + ' ⭐', '≈ ' + usd(r.usd_30d) + ` · сегодня ${r.stars_today} ⭐`)}${kpi('Выручка всего', r.stars_total + ' ⭐', `возвраты: ${r.stars_refunded} ⭐ · тест: ${r.test_payments}`)}${kpi('Прибыль 30 дн.', usd(st.profit_30d_usd), 'выручка − AI − серверы')}
      ${kpi('Расход AI сегодня', usd(c.api_today_usd), `лимит ${usd(c.budget_today_usd)} · free ${usd(c.api_today_free_usd)}`)}${kpi('Расход AI 30 дн.', usd(c.api_30d_usd), `серверы: ${usd(c.server_month_usd)}/мес`)}${kpi('Запросы', st.requests.today, `за 30 дн.: ${st.requests.d30}`)}
      ${kpi('Конверсия', (st.conversion * 100).toFixed(1) + '%', 'в оплату')}${kpi('Ошибки 24ч', st.errors_24h)}${kpi('Обращения', st.open_tickets, 'открытые')}</div>`;
    h += `<h2>Сервисы (30 дней)</h2><div class="card scroll-x"><table class="tbl"><tr><th>Сервис</th><th>Запросы</th><th>Успешно</th></tr>${st.requests.by_kind.map((k) => `<tr><td>${esc(k.kind)}</td><td>${k.n}</td><td>${k.ok}</td></tr>`).join('') || '<tr><td colspan=3 class="sub">Нет данных</td></tr>'}</table></div>`;
    h += `<h2>Популярные товары</h2><div class="card scroll-x"><table class="tbl"><tr><th>Товар</th><th>Продаж</th><th>⭐</th></tr>${st.products.map((p) => `<tr><td>${esc(p.product)}</td><td>${p.n}</td><td>${p.stars}</td></tr>`).join('') || '<tr><td colspan=3 class="sub">Продаж пока нет</td></tr>'}</table></div>`;
    h += `<h2>Источники пользователей</h2>${sourcesTable(st)}`;
    h += `<button class="btn ghost block mt2" data-act="backup">Отправить резервную копию в Telegram</button>`;
    return h;
  }
  function sourcesTable(st) {
    return `<div class="card scroll-x"><table class="tbl"><tr><th>Источник</th><th>Польз.</th><th>Активир.</th><th>Оплат.</th><th>⭐</th></tr>${st.sources.map((s) => `<tr><td>${esc(s.source)}</td><td>${s.users}</td><td>${s.activated}</td><td>${s.payers}</td><td>${s.stars}</td></tr>`).join('')}</table></div>`;
  }
  const sw = (key, path, on, label, hint = '') => `<div class="row between mt"><div><b>${label}</b>${hint ? `<div class="sub">${hint}</div>` : ''}</div><label class="switch"><input type="checkbox" data-act="aswitch" data-key="${key}" data-path="${path}" ${on ? 'checked' : ''}><i></i></label></div>`;
  const nf = (key, path, val, label, step = 1) => `<label class="field"><span>${label}</span><input class="input" type="number" step="${step}" data-key="${key}" data-path="${path}" value="${val}"></label>`;
  function aSettings(s) {
    const svcNames = { chat: 'AI-чат', image: 'Изображения', voice: 'Голос → текст', translate: 'Переводчик', copywriter: 'Копирайтер', content_plan: 'Контент-план', business: 'Бизнес-помощник', coder: 'Программист' };
    return `<div class="card"><h3>Приём оплаты</h3><p class="sub">Боевой режим: пользователи платят звёздами Telegram. Включайте после того, как совершеннолетний владелец (или законный представитель) принял условия Telegram Stars.</p>
      <div class="row between"><b>${s.payments_mode === 'live' ? '🟢 Боевой' : '🧪 Тестовый'}</b><button class="btn sm ${s.payments_mode === 'live' ? 'ghost' : ''}" data-act="paymode">${s.payments_mode === 'live' ? 'Вернуть тестовый' : 'Включить боевой'}</button></div></div>
      <div class="card"><h3>Бюджет и лимиты</h3>
      ${nf('daily_budget_usd', '', s.daily_budget_usd, 'Суточный бюджет AI, $ (бесплатно ≈ 0.10; при достижении платные функции останавливаются)', 0.01)}
      ${nf('free_share', '', s.free_share, 'Доля бюджета для бесплатных пользователей (0–1)', 0.05)}
      ${nf('free_daily_credits', '', s.free_daily_credits, 'Бесплатных кредитов в сутки')}
      ${nf('welcome_bonus', '', s.welcome_bonus, 'Приветственный бонус')}
      ${nf('support_ai_daily', '', s.support_ai_daily, 'Вопросов AI-поддержке в сутки на пользователя')}
      ${nf('server_cost_usd_month', '', s.server_cost_usd_month, 'Расходы на серверы, $/мес (для расчёта прибыли)', 0.5)}
      ${nf('usd_per_star', '', s.usd_per_star, 'Выплата за 1 ⭐, $ (для отчёта)', 0.001)}
      <button class="btn block mt" data-act="savenums" data-keys="daily_budget_usd,free_share,free_daily_credits,welcome_bonus,support_ai_daily,server_cost_usd_month,usd_per_star">Сохранить</button></div>
      <div class="card"><h3>Стоимость в кредитах</h3>${['fast', 'smart', 'image', 'voice_min'].map((k) => nf('credit_costs', k, s.credit_costs[k], { fast: 'Сообщение (быстрая)', smart: 'Сообщение (умная)', image: 'Изображение', voice_min: 'Минута голоса' }[k])).join('')}
      <button class="btn block mt" data-act="saveobj" data-key="credit_costs">Сохранить</button></div>
      <div class="card"><h3>Сервисы</h3>${Object.keys(s.services).map((k) => sw('services', k, s.services[k], svcNames[k] || k)).join('')}</div>
      <div class="card"><h3>Реферальная программа</h3>${sw('referral', 'enabled', s.referral.enabled, 'Включена')}
      ${nf('referral', 'inviter_bonus', s.referral.inviter_bonus, 'Бонус пригласившему')}${nf('referral', 'invitee_bonus', s.referral.invitee_bonus, 'Бонус приглашённому')}${nf('referral', 'monthly_cap', s.referral.monthly_cap, 'Лимит наград в месяц')}${nf('referral', 'activation_requests', s.referral.activation_requests, 'Запросов для засчитывания друга')}
      <button class="btn block mt" data-act="saveobj" data-key="referral">Сохранить</button></div>
      <div class="card"><h3>Модели</h3><p class="sub">ID моделей Cloudflare Workers AI</p>${['fast', 'smart', 'image', 'stt'].map((k) => `<label class="field"><span>${k}</span><input class="input" data-key="models" data-path="${k}.id" value="${esc(s.models[k].id)}"></label>`).join('')}
      <button class="btn block mt" data-act="saveobj" data-key="models">Сохранить</button></div>
      <div class="card"><h3>Защита от злоупотреблений</h3>${nf('rate', 'min_interval_ms', s.rate.min_interval_ms, 'Мин. интервал между запросами, мс')}${nf('rate', 'per_minute', s.rate.per_minute, 'Запросов в минуту')}<button class="btn block mt" data-act="saveobj" data-key="rate">Сохранить</button></div>`;
  }
  function aPlans(s) {
    const block = (key, id, p) => `<div class="card"><div class="row between"><h3>${esc(p.title)} <span class="sub">(${key}:${id})</span></h3>${sw(key, id + '.enabled', p.enabled, '')}</div>
      <label class="field"><span>Название</span><input class="input" data-key="${key}" data-path="${id}.title" value="${esc(p.title)}"></label>
      ${nf(key, id + '.stars', p.stars, 'Цена, ⭐')}${nf(key, id + '.credits', p.credits, key === 'plans' ? 'Кредитов на 30 дней' : 'Кредитов')}
      <div class="sub">Макс. себестоимость при полном расходе ≈ ${usd(p.credits * 0.0003)} · выручка ≈ ${usd(p.stars * s.usd_per_star)}</div></div>`;
    return `<p class="sub">Изменение цены подписки применяется к новым покупкам. Действующие Star-подписки продлеваются по прежней цене.</p>
      ${Object.entries(s.plans).map(([id, p]) => block('plans', id, p)).join('')}<button class="btn block mt" data-act="saveobj" data-key="plans">Сохранить тарифы</button>
      <h2>Пакеты</h2>${Object.entries(s.packs).map(([id, p]) => block('packs', id, p)).join('')}<button class="btn block mt" data-act="saveobj" data-key="packs">Сохранить пакеты</button>`;
  }
  function aMarketing(st, posts, s) {
    const bot = C().bot_username;
    const a = s.autopost;
    let h = `<div class="card"><h3>Рекламные ссылки</h3><p class="sub">Создайте ссылку для каждой площадки — переходы, регистрации и оплаты считаются отдельно.</p>
      <div class="row"><input class="input grow" id="ccode" placeholder="код, напр. vk_group" maxlength="30"><input class="input grow" id="cname" placeholder="название"><button class="btn" data-act="newcamp">${icon('plus')}</button></div>
      <div class="scroll-x mt"><table class="tbl"><tr><th>Код</th><th>Переходы</th><th>Ссылки</th></tr>${st.campaigns.map((c) => `<tr><td>${esc(c.code)}<div class="sub">${esc(c.name || '')}</div></td><td>${c.clicks}</td><td class="sub" style="word-break:break-all">${esc(location.origin)}/go/${esc(c.code)}<br>t.me/${esc(bot)}?start=s_${esc(c.code)}</td></tr>`).join('') || '<tr><td colspan=3 class="sub">Ссылок пока нет</td></tr>'}</table></div></div>
      <h2>Результаты по источникам</h2>${sourcesTable(st)}
      <h2>Автопостинг в ваш канал</h2><div class="card"><p class="sub">Добавьте бота администратором своего канала и укажите @username канала. Публикуются только одобренные вами посты, не чаще лимита.</p>
      ${sw('autopost', 'enabled', a.enabled, 'Автопостинг включён')}
      <label class="field"><span>Канал (@username или ID)</span><input class="input" data-key="autopost" data-path="channel" value="${esc(a.channel)}"></label>
      ${nf('autopost', 'max_per_day', a.max_per_day, 'Не больше постов в день')}
      <label class="field"><span>Часы публикации, UTC (МСК = UTC+3), через запятую</span><input class="input" id="ahours" value="${esc(a.hours_utc.join(', '))}"></label>
      <button class="btn block mt" data-act="saveautopost">Сохранить</button></div>
      <h2>Очередь постов</h2><div class="row wrap"><button class="btn ghost sm" data-act="seedposts">Загрузить контент-план (30)</button><input class="input grow" id="ptopic" placeholder="тема для AI-поста"><button class="btn sm" data-act="genpost">${icon('spark')} AI-пост</button></div>
      <div class="card mt"><textarea class="input" id="ptext" placeholder="Свой пост…"></textarea><button class="btn ghost block mt" data-act="addpost">Добавить черновик</button></div>`;
    const st2 = { draft: 'Черновик', approved: 'Одобрен', posted: 'Опубликован', rejected: 'Отклонён' };
    h += posts.map((p) => `<div class="card"><div class="row between"><span class="pill ${p.status === 'approved' ? 'ok' : p.status === 'posted' ? 'grad' : ''}">${st2[p.status]}</span><span class="sub">#${p.id} · ${esc(p.origin)}${p.posted_at ? ' · ' + fmtDT(p.posted_at) : ''}</span></div><div class="post mt">${esc(p.text)}</div>
      ${p.status !== 'posted' ? `<div class="row wrap mt">${p.status !== 'approved' ? `<button class="btn sm" data-act="pstatus" data-id="${p.id}" data-k="approved">Одобрить</button>` : `<button class="btn ghost sm" data-act="pstatus" data-id="${p.id}" data-k="draft">В черновики</button>`}<button class="btn ghost sm" data-act="ppublish" data-id="${p.id}">Опубликовать сейчас</button>${p.status !== 'rejected' ? `<button class="btn danger sm" data-act="pstatus" data-id="${p.id}" data-k="rejected">Отклонить</button>` : ''}</div>` : ''}</div>`).join('');
    return h;
  }
  function aOrders(s, orders) {
    const st = { awaiting_payment: ['ждёт оплату', ''], payment_claimed: ['проверить оплату', 'warn'], paid: ['оплачен, собирается', 'warn'], generating: ['собирается', 'warn'], ready: ['готов, не отправлен', 'ok'], sent: ['отправлен, ждём токен', 'ok'], live: ['бот запущен', 'grad'], canceled: ['отменён', ''] };
    const x = s.order;
    let h = `<div class="card"><h3>Бот под ключ</h3>${x.pay_instructions ? '' : '<div class="banner mt">Укажите реквизиты — без них клиенты не увидят способ оплаты переводом.</div>'}
      ${sw('order', 'enabled', x.enabled, 'Приём заказов включён')}
      ${nf('order', 'price_rub', x.price_rub, 'Цена, ₽')}
      <label class="field"><span>Реквизиты для перевода (видит клиент). Например: СБП +7 900 000-00-00, Т-Банк, Иван И.</span><textarea class="input" data-key="order" data-path="pay_instructions" maxlength="500" style="min-height:70px">${esc(x.pay_instructions)}</textarea></label>
      ${sw('order', 'card_enabled', x.card_enabled, 'Оплата переводом на карту/СБП', 'Подтверждаете вручную кнопкой «Оплата получена»')}
      ${sw('order', 'stars_enabled', x.stars_enabled, 'Оплата звёздами Telegram', 'Работает в боевом режиме оплаты')}
      ${nf('order', 'stars', x.stars, 'Цена в звёздах, ⭐')}
      <label class="field"><span>Срок (в тексте клиенту)</span><input class="input" data-key="order" data-path="eta_text" value="${esc(x.eta_text)}"></label>
      ${nf('order', 'ai_daily_per_bot', x.ai_daily_per_bot, 'AI-ответов в сутки на одного бота клиента')}
      <button class="btn block mt" data-act="saveobj" data-key="order">Сохранить</button></div><h2>Заказы</h2>`;
    h += orders.length ? orders.map((o) => {
      let b = {}; try { b = JSON.parse(o.brief); } catch (e) {}
      const [label, cls] = st[o.status] || [o.status, ''];
      const who = o.username ? '@' + esc(o.username) : esc(o.first_name || '') + ' (id ' + o.user_id + ')';
      const btns = [];
      if (o.status === 'payment_claimed' || o.status === 'awaiting_payment') btns.push(`<button class="btn sm" data-act="ordact" data-id="${o.id}" data-k="confirm">✅ Оплата получена</button>`);
      if (o.status === 'payment_claimed') btns.push(`<button class="btn ghost sm" data-act="ordact" data-id="${o.id}" data-k="reject">Оплаты нет</button>`);
      if (o.slug) btns.push(`<button class="btn ghost sm" data-act="orddemo" data-k="${esc(o.slug)}">Открыть демо</button>`);
      if (['ready', 'sent'].includes(o.status)) btns.push(`<button class="btn sm" data-act="ordact" data-id="${o.id}" data-k="send">📤 Клиенту</button>`);
      if (['paid', 'ready', 'sent', 'live'].includes(o.status)) btns.push(`<button class="btn ghost sm" data-act="ordact" data-id="${o.id}" data-k="regen">🔄 Собрать заново</button>`);
      if (o.bot_status === 'live') btns.push(`<button class="btn danger sm" data-act="ordact" data-id="${o.id}" data-k="disable_bot">Отключить бота</button>`);
      if (o.status === 'awaiting_payment' || o.status === 'payment_claimed') btns.push(`<button class="btn danger sm" data-act="ordact" data-id="${o.id}" data-k="cancel">Отменить</button>`);
      return `<div class="card"><div class="row between"><b>№${o.id} · ${esc(b.name || '')}</b><span class="pill ${cls}">${label}</span></div>
        <div class="sub">${who} · ${o.price_rub} ₽${o.pay_method ? ' · ' + (o.pay_method === 'stars' ? '⭐' : 'перевод') : ''} · ${fmtDT(o.created_at)}${o.bot_username ? ' · @' + esc(o.bot_username) : ''}${o.bot_id ? ' · заявок: ' + o.requests : ''}</div>
        <div class="sub mt">${esc(b.about || '')}</div>${o.username ? `<a class="btn ghost sm mt" href="https://t.me/${esc(o.username)}" data-act="tglink">Написать клиенту</a>` : ''}
        <div class="row wrap mt">${btns.join('')}</div></div>`;
    }).join('') : '<p class="sub center">Заказов пока нет</p>';
    return h;
  }
  function aPromos(list) {
    const plans = Object.keys(S.me.config.plans.reduce((a, p) => ((a[p.id] = 1), a), {}));
    return `<div class="card"><h3>Новый промокод</h3><label class="field"><span>Код</span><input class="input" id="pcode" placeholder="START50" maxlength="32"></label>
      <label class="field"><span>Тип</span><select class="input" id="pkind"><option value="credits">Кредиты</option><option value="plan">Тариф на N дней</option></select></label>
      <label class="field"><span>Кредиты (для типа «кредиты»)</span><input class="input" id="pcredits" type="number" value="50"></label>
      <label class="field"><span>Тариф и дни (для типа «тариф»)</span><div class="row"><select class="input" id="pplan">${plans.map((p) => `<option>${p}</option>`).join('')}</select><input class="input" id="pdays" type="number" value="7"></div></label>
      <label class="field"><span>Макс. активаций</span><input class="input" id="puses" type="number" value="100"></label>
      <label class="field"><span>Срок действия, дней (0 — бессрочно)</span><input class="input" id="pexp" type="number" value="30"></label>
      <button class="btn block mt" data-act="newpromo">Создать</button><p class="sub">Себестоимость кредита ≈ $0.0003. 50 кредитов ≈ $0.015.</p></div>
      ${list.map((p) => `<div class="card"><div class="row between"><b>${esc(p.code)}</b><button class="btn ${p.active ? 'ghost' : ''} sm" data-act="togglepromo" data-k="${esc(p.code)}">${p.active ? 'Выключить' : 'Включить'}</button></div><div class="sub">${p.kind === 'credits' ? p.credits + ' кредитов' : esc(p.plan) + ' на ' + p.days + ' дн.'} · ${p.used}/${p.max_uses} · ${p.expires_at ? 'до ' + fmtDate(p.expires_at) : 'бессрочно'}</div></div>`).join('')}`;
  }
  function aUsers(list) {
    return `<div class="row"><input class="input grow" id="uq" placeholder="ID, @username или имя" value="${esc(S.admin.q || '')}"><button class="btn" data-act="usearch">Найти</button></div>
      ${list.map((u) => `<div class="card"><div class="row between"><b>${esc(u.first_name || '')} ${u.username ? '@' + esc(u.username) : ''}</b><span class="pill">${esc(u.plan)}</span></div>
      <div class="sub">id ${u.id} · запросов ${u.total_requests} · бонус ${u.bonus_credits} · тариф ${u.sub_credits} · источник ${esc(u.source || '—')} · был ${fmtDT(u.last_seen)}</div>
      <div class="row mt"><input class="input grow" type="number" placeholder="+/− кредиты" id="g${u.id}"><button class="btn sm" data-act="grant" data-id="${u.id}">Начислить</button><button class="btn ${u.banned ? '' : 'danger'} sm" data-act="ban" data-id="${u.id}" data-k="${u.banned ? 0 : 1}">${u.banned ? 'Разбанить' : 'Бан'}</button></div></div>`).join('')}`;
  }
  function aPayments(list) {
    return list.length ? list.map((p) => `<div class="card"><div class="row between"><b>${esc(p.product)} — ${p.stars} ⭐</b><span class="pill ${p.status === 'paid' ? 'ok' : 'warn'}">${p.status === 'paid' ? 'оплачен' : 'возврат'}${p.is_test ? ' · тест' : ''}</span></div>
      <div class="sub">${fmtDT(p.created_at)} · user ${p.user_id}${p.is_recurring ? ' · подписка' : ''}<br><span style="word-break:break-all">${esc(p.charge_id)}</span></div>
      ${p.status === 'paid' ? `<button class="btn danger sm mt" data-act="refund" data-k="${esc(p.charge_id)}">Вернуть звёзды</button>` : ''}</div>`).join('') : '<p class="sub center">Платежей пока нет</p>';
  }
  function aTickets(list) {
    return list.length ? list.map((t) => `<div class="card"><div class="row between"><b>#${t.id} ${esc(t.first_name || '')} ${t.username ? '@' + esc(t.username) : ''}</b><span class="pill ${t.status === 'open' ? 'warn' : 'ok'}">${t.status === 'open' ? 'открыто' : 'отвечено'}</span></div>
      <div class="post mt">${esc(t.text)}</div>${t.answer ? `<div class="sub mt">Ответ: ${esc(t.answer)}</div>` : ''}
      <div class="row mt"><input class="input grow" id="tr${t.id}" placeholder="Ответ пользователю"><button class="btn sm" data-act="treply" data-id="${t.id}">${icon('send')}</button></div></div>`).join('') : '<p class="sub center">Обращений нет</p>';
  }
  function aErrors(list) {
    return list.length ? list.map((e) => `<div class="card"><div class="row between"><b>${esc(e.place)}</b><span class="sub">${fmtDT(e.created_at)}</span></div><div class="post sub mt">${esc(e.message.slice(0, 600))}</div></div>`).join('') : '<p class="sub center">Ошибок нет 🎉</p>';
  }
  function setPath(obj, path, val) {
    const ks = path.split('.');
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
    o[ks[ks.length - 1]] = val;
  }
  async function saveSetting(key, value) {
    try {
      const r = await api('admin/settings', { key, value });
      S.admin.settings = r.settings;
      notifyH('success');
      toast('Сохранено');
      await refreshMe();
    } catch (e) { notifyH('error'); toast(e.message); }
  }
  function collectObj(key) {
    const obj = JSON.parse(JSON.stringify(S.admin.settings[key]));
    document.querySelectorAll(`[data-key="${key}"][data-path]`).forEach((el) => {
      if (el.dataset.act === 'aswitch') setPath(obj, el.dataset.path, el.checked);
      else setPath(obj, el.dataset.path, el.type === 'number' ? Number(el.value) : el.value.trim());
    });
    return obj;
  }

  // ---------- sheet ----------
  function openSheet(html) {
    const sh = document.getElementById('sheet'), bd = document.getElementById('sheet-backdrop');
    sh.innerHTML = `<div class="grab"></div>${html}`;
    sh.hidden = false; bd.hidden = false;
  }
  function closeSheet() { document.getElementById('sheet').hidden = true; document.getElementById('sheet-backdrop').hidden = true; }
  document.getElementById('sheet-backdrop').addEventListener('click', closeSheet);

  async function refreshMe() { S.me = await api('me'); S.chat.model = S.chat.model === 'smart' && S.me.user.plan === 'free' ? 'fast' : S.chat.model; }
  function copy(text) {
    const done = () => toast('Скопировано');
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (e) {} t.remove(); }
  function openBot() { const u = 'https://t.me/' + C().bot_username; if (tg && tg.openTelegramLink) tg.openTelegramLink(u); else location.href = u; }

  // ---------- действия ----------
  const A = {
    go: (el) => { haptic(); go(el.dataset.r); },
    sheetgo: (el) => { closeSheet(); go(el.dataset.r); },
    closesheet: closeSheet,
    tool: (el) => {
      haptic();
      const x = SERVICES.find((s) => s.id === el.dataset.id);
      if (!x) return;
      if (x.route) return go(x.route);
      if (x.voice) return openSheet(`<h3>🎙 Голос → текст</h3><p class="sub">Запишите или перешлите голосовое сообщение, аудио или «кружок» в чат с ботом — он пришлёт расшифровку и предложит ответить на неё или сделать краткое содержание.</p><p class="sub">Стоимость: ${C().credit_costs.voice_min} кр. за минуту. Бесплатно — до 3 минут, на тарифах — до 15.</p><button class="btn block mt" data-act="openbot">Открыть чат с ботом</button>`);
      if (S.chat.mode !== x.mode) { S.chat.mode = x.mode; S.chat.dialogId = null; S.chat.messages = []; }
      go('chat');
    },
    openbot: () => { closeSheet(); openBot(); },
    order: () => {
      haptic('medium');
      const u = 'https://t.me/' + C().bot_username + '?start=order';
      if (tg && tg.openTelegramLink) { tg.openTelegramLink(u); try { tg.close(); } catch (e) {} } else location.href = u;
    },
    mode: (el) => { haptic(); const k = el.dataset.k; if (k !== S.chat.mode) { S.chat.mode = k; S.chat.dialogId = null; S.chat.messages = []; } render(); },
    model: (el) => {
      const k = el.dataset.k;
      if (k === 'smart' && isFree()) return confirmPlans('Умная модель (Llama 3.3 70B) доступна на тарифах BASIC и выше.');
      S.chat.model = k; haptic(); render();
    },
    newchat: () => { S.chat.dialogId = null; S.chat.messages = []; haptic(); render(); },
    send: () => sendChat(),
    suggest: (el) => sendChat(el.dataset.t),
    copymsg: (el) => copy(S.chat.messages[Number(el.dataset.i)].content),
    dialogs: openDialogs,
    opendialog: async (el, ev) => {
      if (ev.target.closest('[data-act="deldialog"]')) return;
      try {
        const r = await api('dialogs/' + el.dataset.id);
        S.chat.dialogId = r.dialog.id; S.chat.mode = C().modes[r.dialog.mode] ? r.dialog.mode : 'assistant';
        S.chat.messages = r.messages.map((m) => ({ role: m.role, content: m.content }));
        closeSheet(); render();
      } catch (e) { toast(e.message); }
    },
    deldialog: async (el) => {
      try { await api('dialogs/' + el.dataset.id, null, 'DELETE'); if (S.chat.dialogId === Number(el.dataset.id)) { S.chat.dialogId = null; S.chat.messages = []; } closeSheet(); toast('Диалог удалён'); render(); openDialogs(); } catch (e) { toast(e.message); }
    },
    iex: (el) => { const t = document.getElementById('iprompt'); if (t) t.value = el.dataset.t; S.image.prompt = el.dataset.t; },
    gen: genImage,
    buy: (el) => buy(el.dataset.k),
    sub: async (el) => {
      if (!confirm('Отменить автопродление? Доступ сохранится до конца оплаченного периода.')) return;
      try { const r = await api('subscription', { action: el.dataset.k }); S.me.user = r.user; toast('Автопродление отменено'); render(); } catch (e) { toast(e.message); }
    },
    share: () => {
      const link = S.me.referral.link;
      const text = 'Пользуюсь Pulsar AI — нейросети прямо в Telegram: чат, картинки, расшифровка голосовых. Держи бонусные кредиты 👇';
      const u = 'https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(text);
      if (tg && tg.openTelegramLink) tg.openTelegramLink(u); else window.open(u);
    },
    copyref: () => copy(S.me.referral.link),
    notify: async (el) => { try { const r = await api('settings', { notify: el.checked }); S.me.user = r.user; toast(el.checked ? 'Уведомления включены' : 'Уведомления выключены'); } catch (e) { toast(e.message); } },
    botmodel: async (el) => { try { const r = await api('settings', { model: el.dataset.k }); S.me.user = r.user; render(); } catch (e) { confirmPlans(e.message); } },
    promo: async () => {
      const v = (document.getElementById('promo') || {}).value || '';
      try { const r = await api('promo', { code: v }); S.me.user = r.user; notifyH('success'); toast('✅ ' + r.message); render(); } catch (e) { notifyH('error'); toast(e.message); }
    },
    legal: async (el, ev) => {
      ev.preventDefault();
      try { const r = await api('legal'); openSheet(`<div class="legal">${r[el.dataset.k]}</div>`); } catch (e) { toast(e.message); }
    },
    deldata: async () => {
      if (!confirm('Удалить все ваши диалоги и расшифровки? Это действие необратимо.')) return;
      try { await api('data/delete', {}); S.chat.dialogId = null; S.chat.messages = []; toast('Переписка удалена'); } catch (e) { toast(e.message); }
    },
    faq: (el) => ask(el.dataset.t),
    ask: () => ask(),
    ticket: async () => {
      const el = document.getElementById('ticket');
      try { const r = await api('support/ticket', { text: el.value }); el.value = ''; notifyH('success'); toast(`Обращение #${r.id} отправлено`); } catch (e) { toast(e.message); }
    },
    // админ
    atab: (el) => { S.admin.tab = el.dataset.k; render(); },
    arefresh: () => render(),
    paymode: async () => {
      const live = S.admin.settings && S.admin.settings.payments_mode === 'live';
      if (!live && !confirm('Включить приём реальной оплаты звёздами? Убедитесь, что владелец аккаунта — совершеннолетний (или есть согласие законного представителя) и приняты условия Telegram для разработчиков.')) return;
      await saveSetting('payments_mode', live ? 'test' : 'live');
      render();
    },
    savenums: async (el) => {
      for (const k of el.dataset.keys.split(',')) {
        const inp = document.querySelector(`[data-key="${k}"]`);
        if (inp && Number(inp.value) !== S.admin.settings[k]) await saveSetting(k, Number(inp.value));
      }
    },
    saveobj: (el) => saveSetting(el.dataset.key, collectObj(el.dataset.key)),
    aswitch: (el) => { const key = el.dataset.key; if (key === 'services' || key === 'referral') saveSetting(key, collectObj(key)); },
    saveautopost: () => {
      const obj = collectObj('autopost');
      obj.hours_utc = (document.getElementById('ahours').value || '').split(/[,\s]+/).filter(Boolean).map(Number).filter((h) => h >= 0 && h <= 23);
      saveSetting('autopost', obj);
    },
    newcamp: async () => {
      try { await api('admin/campaigns', { code: document.getElementById('ccode').value, name: document.getElementById('cname').value }); toast('Ссылка создана'); loadAdmin(); } catch (e) { toast(e.message); }
    },
    seedposts: async () => { try { const r = await api('admin/posts/seed', {}); toast(`Добавлено черновиков: ${r.added}`); loadAdmin(); } catch (e) { toast(e.message); } },
    genpost: async (el) => {
      el.disabled = true;
      try { await api('admin/posts/generate', { topic: document.getElementById('ptopic').value }); toast('Черновик создан'); loadAdmin(); } catch (e) { toast(e.message); el.disabled = false; }
    },
    addpost: async () => { try { await api('admin/posts', { text: document.getElementById('ptext').value }); toast('Добавлено'); loadAdmin(); } catch (e) { toast(e.message); } },
    pstatus: async (el) => { try { await api('admin/posts/' + el.dataset.id, { status: el.dataset.k }); loadAdmin(); } catch (e) { toast(e.message); } },
    ppublish: async (el) => { if (!confirm('Опубликовать пост в канал сейчас?')) return; try { await api('admin/posts/' + el.dataset.id, { action: 'publish' }); toast('Опубликовано'); loadAdmin(); } catch (e) { toast(e.message); } },
    newpromo: async () => {
      const g = (id) => document.getElementById(id).value;
      try {
        await api('admin/promos', { code: g('pcode'), kind: g('pkind'), credits: Number(g('pcredits')), plan: g('pplan'), days: Number(g('pdays')), max_uses: Number(g('puses')), expires_days: Number(g('pexp')) });
        toast('Промокод создан'); loadAdmin();
      } catch (e) { toast(e.message); }
    },
    togglepromo: async (el) => { try { await api(`admin/promos/${encodeURIComponent(el.dataset.k)}/toggle`, {}); loadAdmin(); } catch (e) { toast(e.message); } },
    ordact: async (el) => {
      const k = el.dataset.k;
      if (k === 'confirm' && !confirm('Деньги поступили на счёт? Проверьте в банковском приложении — скриншот не подтверждение.')) return;
      if (k === 'cancel' && !confirm('Отменить заказ?')) return;
      el.disabled = true;
      if (k === 'disable_bot' && !confirm('Отключить бота клиента? Он перестанет отвечать.')) return;
      if (k === 'confirm' || k === 'regen') toast('Собираю бота — 20–40 секунд…');
      try { await api('admin/orders/' + el.dataset.id, { action: k }); toast('Готово'); } catch (e) { toast(e.message); }
      loadAdmin();
    },
    orddemo: (el) => { const u = 'https://t.me/' + C().bot_username + '?start=demo_' + el.dataset.k; if (tg && tg.openTelegramLink) { tg.openTelegramLink(u); try { tg.close(); } catch (e) {} } else window.open(u); },
    tglink: (el, ev) => { ev.preventDefault(); if (tg && tg.openTelegramLink) tg.openTelegramLink(el.href); else location.href = el.href; },
    usearch: () => { S.admin.q = document.getElementById('uq').value.trim(); loadAdmin(); },
    grant: async (el) => { const n = Number(document.getElementById('g' + el.dataset.id).value); if (!n) return; try { await api('admin/users/' + el.dataset.id, { grant: n }); toast('Готово'); loadAdmin(); } catch (e) { toast(e.message); } },
    ban: async (el) => { try { await api('admin/users/' + el.dataset.id, { banned: el.dataset.k === '1' }); loadAdmin(); } catch (e) { toast(e.message); } },
    refund: async (el) => { if (!confirm('Вернуть звёзды пользователю? Доступ по этому платежу будет отозван.')) return; try { await api('admin/refund', { charge_id: el.dataset.k }); toast('Возврат выполнен'); loadAdmin(); } catch (e) { toast(e.message); } },
    treply: async (el) => { const t = document.getElementById('tr' + el.dataset.id); try { await api(`admin/tickets/${el.dataset.id}/reply`, { text: t.value }); toast('Ответ отправлен'); loadAdmin(); } catch (e) { toast(e.message); } },
    backup: async () => { try { await api('admin/backup', {}); toast('Резервная копия отправлена в чат'); } catch (e) { toast(e.message); } },
  };
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el || el.tagName === 'INPUT') return;
    const fn = A[el.dataset.act];
    if (fn) fn(el, ev);
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target.closest('input[data-act]');
    if (el && A[el.dataset.act]) A[el.dataset.act](el, ev);
  });

  // ---------- старт ----------
  function applyTheme() {
    const dark = tg ? tg.colorScheme !== 'light' : !window.matchMedia('(prefers-color-scheme: light)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const bg = dark ? '#0b0f1a' : '#f4f6fb';
    try { tg.setHeaderColor(bg); tg.setBackgroundColor(bg); tg.setBottomBarColor && tg.setBottomBarColor(bg); } catch (e) {}
  }
  async function boot() {
    applyTheme();
    if (!tg || !tg.initData) {
      app.innerHTML = `<div class="boot"><img src="logo.svg" class="boot-logo" alt=""><div class="boot-text">Откройте Pulsar AI в Telegram</div><p class="sub center">Это приложение работает внутри Telegram-бота.</p></div>`;
      return;
    }
    tg.ready();
    tg.expand();
    try { tg.disableVerticalSwipes && tg.disableVerticalSwipes(); } catch (e) {}
    tg.onEvent('themeChanged', () => { applyTheme(); });
    tg.BackButton.onClick(() => go(S.route === 'history' ? 'profile' : S.prev || 'home'));
    try {
      await refreshMe();
    } catch (e) {
      app.innerHTML = `<div class="boot"><div class="boot-text">Не удалось загрузить</div><p class="sub center">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Повторить</button></div>`;
      return;
    }
    const h = location.hash.slice(1);
    const start = (tg.initDataUnsafe && tg.initDataUnsafe.start_param) || '';
    S.route = ['home', 'chat', 'services', 'plans', 'profile', 'image', 'support', 'history'].includes(h) || (h === 'admin' && S.me.is_admin) ? h : start === 'plans' ? 'plans' : 'home';
    render();
  }
  boot();
})();
