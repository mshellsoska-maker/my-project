/* Сквозной сценарий в мобильном браузере (390×844).
   Запуск: node e2e/smoke.cjs [BASE_URL]   (по умолчанию http://localhost:4173/)
   Нужен запущенный фронтенд (vite preview) и API, либо демо-сборка: node e2e/smoke.cjs file://$PWD/dist-demo/index.html
   Скриншоты: e2e/screens/*.png */
const path = require('node:path')
const fs = require('node:fs')
const { chromium } = require('playwright')

const BASE = (process.argv[2] || 'http://localhost:4173/').replace(/#.*$/, '')
const OUT = path.join(__dirname, 'screens')
fs.mkdirSync(OUT, { recursive: true })

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT: ' + msg)
  console.log('  ✓', msg)
}

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const go = async (h) => {
    await page.goto(BASE + '#' + h)
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(400)
  }
  const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') })

  console.log('Главная и каталог')
  await go('/')
  assert(await page.getByText('Ладушкоff').first().isVisible(), 'бренд на главной')
  assert(await page.getByText('Демонстрационный концепт.').isVisible(), 'дисклеймер демо')
  await shot('home')
  await go('/catalog')
  await page.getByLabel('Поиск по каталогу').fill('эклер')
  await page.waitForTimeout(700)
  assert((await page.locator('a[href^="#/product/"]').count()) === 2, 'поиск «эклер» → 2 товара')

  console.log('Корзина: торт на вес + пирожное')
  await go('/product/1')
  await page.getByRole('button', { name: '2', exact: true }).click()
  await page.getByRole('button', { name: /₽/ }).last().click()
  await go('/product/7')
  await page.getByRole('button', { name: 'Больше' }).click()
  await page.getByRole('button', { name: /₽/ }).last().click()

  console.log('Конструктор')
  await go('/constructor')
  await page.getByRole('button', { name: /^2 кг/ }).click()
  await page.getByRole('button', { name: /Карамельные подтёки/ }).click()
  await page.getByLabel('Надпись на торте').fill('Маме')
  await shot('constructor')
  await page.getByRole('button', { name: 'В корзину' }).click()
  await page.waitForURL(/#\/cart/)
  assert((await page.locator('li.card').count()) === 3, 'в корзине 3 позиции')
  await shot('cart')

  console.log('Оформление')
  await page.getByRole('button', { name: /Оформить/ }).click()
  await page.waitForURL(/#\/checkout/)
  await page.getByRole('button', { name: /Отправить/ }).click()
  assert(await page.getByText('Укажите имя').first().isVisible(), 'валидация пустой формы')
  await page.getByRole('button', { name: /^14:00/ }).click()
  await page.getByRole('textbox', { name: 'Имя', exact: true }).fill('Ирина')
  await page.getByRole('textbox', { name: 'Телефон' }).fill('+7 999 123-45-67')
  await page.getByRole('checkbox').check()
  await shot('checkout')
  await page.getByRole('button', { name: /Отправить/ }).click()
  await page.waitForURL(/#\/orders\/\d+\?new=1/)
  await page.getByText('Заявка отправлена!').waitFor()
  assert(true, 'экран успешной заявки')
  const number = (await page.locator('h1').first().innerText()).trim()
  assert(/^LD-\d+$/.test(number), `номер заявки ${number}`)
  await shot('order')

  console.log('Админ-панель')
  await go('/admin')
  if (await page.getByText('Нет доступа').isVisible()) {
    console.log('  (пропуск: у браузерного пользователя нет прав администратора — DEMO_BROWSER_IS_ADMIN=false)')
  } else {
    await page.getByText(number).first().click()
    await page.getByRole('button', { name: 'Подтвердить' }).click()
    await page.getByRole('button', { name: 'В работу' }).waitFor()
    assert(await page.getByText('Подтверждена').first().isVisible(), 'админ подтвердил заявку')
    await go('/orders')
    await page.getByText(number).waitFor()
    assert(await page.getByText('Подтверждена').first().isVisible(), 'клиент видит новый статус')
    await go('/admin/stats')
    await page.getByText('Заявки за 14 дней').waitFor()
    assert(await page.getByText('Заявки за 14 дней').isVisible(), 'статистика')
    await shot('admin-stats')
  }

  assert(errors.length === 0, 'нет JS-ошибок на странице' + (errors.length ? ': ' + errors.join('; ') : ''))
  await browser.close()
  console.log('\nE2E OK')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
