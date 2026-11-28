// Настройки по умолчанию. Всё, что здесь есть, владелец может переопределить
// из админ-панели (таблица settings) без редактирования кода.

export const BRAND = {
  name: 'Pulsar AI',
  nameRu: 'Пульсар',
  slogan: 'Нейросети в одно касание',
  description:
    'Pulsar AI — нейросети прямо в Telegram: AI-чат, генерация изображений, расшифровка голосовых, переводчик, копирайтер и бизнес-помощник. Бесплатный старт без VPN и иностранных карт — оплата звёздами Telegram.',
  shortDescription: 'AI-чат, картинки, голос → текст, переводы и тексты. Бесплатный старт, оплата ⭐ Stars.',
};

// Цены моделей Cloudflare Workers AI, USD за 1 млн токенов (по данным страницы цен Cloudflare, ноябрь 2026).
// Используются для учёта себестоимости и контроля бюджета. Можно поменять в админке.
export const DEFAULTS = {
  payments_mode: 'test', // test | live — переключается владельцем в админ-панели
  daily_budget_usd: 0.1, // ≈ бесплатные 10 000 нейронов Workers AI в сутки
  free_share: 0.6, // какую долю суточного бюджета могут потратить бесплатные пользователи
  usd_per_star: 0.013, // ориентировочная выплата за 1 ⭐ (для расчёта прибыли)
  server_cost_usd_month: 0, // расходы на серверы (Workers Free = 0; Workers Paid = 5)
  free_daily_credits: 15,
  welcome_bonus: 10,
  max_input_chars: { free: 2000, paid: 6000 },
  history_messages: { free: 6, paid: 16 },
  max_output_tokens: { free: 700, paid: 1500 },
  rate: { min_interval_ms: 1500, per_minute: 15 },
  support_ai_daily: 10,
  referral: { enabled: true, inviter_bonus: 50, invitee_bonus: 20, monthly_cap: 20, activation_requests: 3 },
  credit_costs: { fast: 1, smart: 5, image: 4, voice_min: 2 },
  models: {
    fast: {
      title: 'Быстрая',
      id: '@cf/qwen/qwen3-30b-a3b-fp8',
      fallbacks: ['@cf/meta/llama-3.1-8b-instruct-fp8-fast'],
    },
    smart: {
      title: 'Умная',
      id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      fallbacks: ['@cf/mistralai/mistral-small-3.1-24b-instruct'],
    },
    image: { id: '@cf/black-forest-labs/flux-1-schnell', steps: 4 },
    stt: { id: '@cf/openai/whisper-large-v3-turbo', fallbacks: ['@cf/openai/whisper'] },
  },
  pricing: {
    '@cf/qwen/qwen3-30b-a3b-fp8': { in: 0.051, out: 0.335 },
    '@cf/meta/llama-3.1-8b-instruct-fp8-fast': { in: 0.045, out: 0.384 },
    '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { in: 0.293, out: 2.253 },
    '@cf/mistralai/mistral-small-3.1-24b-instruct': { in: 0.351, out: 0.555 },
    image_tile_512: 0.0000528,
    image_step: 0.0001056,
    stt_minute: 0.0005,
  },
  // Подписки — нативные Star-подписки Telegram (продление каждые 30 дней).
  plans: {
    basic: { title: 'BASIC', stars: 129, credits: 1200, smart: true, enabled: true },
    pro: { title: 'PRO', stars: 299, credits: 3500, smart: true, enabled: true },
    ultimate: { title: 'ULTIMATE', stars: 499, credits: 7000, smart: true, enabled: true },
  },
  // Разовые пакеты кредитов (pay as you go), кредиты не сгорают.
  packs: {
    p300: { title: '300 кредитов', stars: 49, credits: 300, enabled: true },
    p1000: { title: '1000 кредитов', stars: 139, credits: 1000, enabled: true },
  },
  services: {
    chat: true,
    image: true,
    voice: true,
    translate: true,
    copywriter: true,
    content_plan: true,
    business: true,
    coder: true,
  },
  // «Бот под ключ»: клиент платит на карту/СБП владельцу (подтверждение вручную) или звёздами.
  order: {
    enabled: true,
    price_rub: 2990,
    stars: 1990,
    stars_enabled: true,
    card_enabled: true,
    pay_instructions: '', // заполняет владелец в админ-панели, например: «СБП: +7 900 000-00-00, Т-Банк, Иван И.»
    eta_text: 'в течение пары часов',
    ai_daily_per_bot: 100, // AI-ответов в сутки на одного бота клиента (контроль расходов)
  },
  autopost: { enabled: false, channel: '', max_per_day: 2, hours_utc: [7, 15] },
  admins: [],
};

// Режимы (пресеты) AI-чата — это реальные функции: специализированные системные промпты.
export const MODES = {
  assistant: {
    title: 'Универсальный ассистент',
    icon: '💬',
    service: 'chat',
    hint: 'Спросите что угодно',
    prompt:
      'Ты — Pulsar AI, полезный и точный ассистент. Отвечай на языке пользователя (по умолчанию — по-русски), структурированно и по делу. Если не уверен в фактах — честно скажи об этом.',
  },
  translate: {
    title: 'Переводчик',
    icon: '🌍',
    service: 'translate',
    hint: 'Пришлите текст — переведу (RU⇄EN и другие языки)',
    prompt:
      'Ты — профессиональный переводчик. Если текст на русском — переведи на английский, иначе — на русский, если пользователь не указал другой язык. Сохраняй смысл, стиль и форматирование. Выводи только перевод, без пояснений, если их не просили.',
  },
  copywriter: {
    title: 'Копирайтер',
    icon: '✍️',
    service: 'copywriter',
    hint: 'Посты, описания товаров, объявления, письма',
    prompt:
      'Ты — опытный русскоязычный копирайтер. Пишешь продающие и живые тексты: посты, описания товаров, объявления, письма. Уточняй цель и аудиторию, если их нет — предложи вариант и коротко спроси, что улучшить. Не выдумывай факты о продукте.',
  },
  content_plan: {
    title: 'Контент-план',
    icon: '📅',
    service: 'content_plan',
    hint: 'Ниша и площадка → готовый контент-план',
    prompt:
      'Ты — SMM-стратег. По описанию ниши, аудитории и площадки составляешь контент-план таблицей или списком: дата/день, рубрика, тема, формат, крючок-заголовок, призыв к действию. По умолчанию — 14 дней.',
  },
  business: {
    title: 'Бизнес-помощник',
    icon: '💼',
    service: 'business',
    hint: 'Идеи, расчёты, письма клиентам, коммерческие предложения',
    prompt:
      'Ты — практичный бизнес-консультант для малого бизнеса в русскоязычных странах. Помогаешь с идеями, расчётами юнит-экономики, коммерческими предложениями, ответами клиентам, скриптами продаж. Давай конкретные шаги. По юридическим и налоговым вопросам давай общую информацию и советуй сверяться с официальными источниками.',
  },
  coder: {
    title: 'Помощник программиста',
    icon: '👨‍💻',
    service: 'coder',
    hint: 'Код, ошибки, объяснения, SQL, регулярки',
    prompt:
      'Ты — senior-разработчик. Пишешь рабочий, понятный код с короткими пояснениями на русском. Код оформляй в блоках ```язык. Объясняй причины ошибок и как их исправить.',
  },
};

export const SAFETY_PROMPT =
  ' Не помогай с незаконными действиями, вредоносным ПО, оружием, наркотиками, мошенничеством и самоповреждением; в таких случаях вежливо откажи. Ты — нейросеть, не выдавай себя за человека.';
