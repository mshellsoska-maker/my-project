import { expect, test, type Browser, type Page } from '@playwright/test';

/** Live streets: two players near each other see one another walk and talk in real time. Local stack only. */
async function enter(browser: Browser, name: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?hour=13');
  await page.getByRole('button', { name: /dev/i }).click();
  await page.locator('input').first().fill(name);
  await page.getByRole('button', { name: /enter the world/i }).click();
  await expect(page.locator('nav')).toBeVisible({ timeout: 20_000 });
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.getByText('● Live')).toBeVisible({ timeout: 20_000 });
  return { page, errors };
}

type View = { you?: string; me: { x: number; y: number } | null; players: { id: string; live: number; x: number; y: number }[] };
const view = (p: Page) =>
  p.evaluate(() => {
    // dev builds expose the world for tests (window.__world)
    const w = (window as unknown as { __world: { street: { you: string } | null; me: { x: number; y: number } | null; players: Map<string, { x: number; y: number; live?: { path: unknown[] } }> } }).__world;
    return { you: w.street?.you, me: w.me && { x: w.me.x, y: w.me.y }, players: [...w.players.entries()].map(([id, pv]) => ({ id, live: pv.live?.path.length ?? 0, x: pv.x, y: pv.y })) } as View;
  });

/** Screen point of a world tile (centre), from the page's own camera. */
const screenOf = (p: Page, x: number, y: number) =>
  p.evaluate(
    ([tx, ty]) => {
      const w = (window as unknown as { __world: { camera: { position: unknown }; me: { ch: { root: { position: { clone(): { set(a: number, b: number, c: number): { project(c: unknown): { x: number; y: number } } } } } } } } }).__world;
      const v = w.me.ch.root.position.clone().set(tx + 0.5, 0.05, ty + 0.5).project(w.camera);
      return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    },
    [x, y] as const,
  );

// close the two players' contexts so their 3D pages stop rendering after the test
test.afterEach(async ({ browser, context }) => {
  await Promise.all(browser.contexts().filter((c) => c !== context).map((c) => c.close()));
});

test('two players on the same street see each other walk and react live', async ({ browser }) => {
  test.setTimeout(120_000);
  const n = Date.now() % 100000;
  const a = await enter(browser, `Ann${n}`);
  const b = await enter(browser, `Bob${n}`);
  // stand Bob two tiles from Ann (test-only shortcut on the local database), then reconnect him there
  const at = (await view(a.page)).me!;
  {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync('.data/e2e.sqlite');
    db.exec('PRAGMA busy_timeout = 5000');
    db.prepare('UPDATE player_profiles SET pos_x = ?, pos_y = ?, location_building_id = NULL WHERE name = ?').run(Math.floor(at.x) + 2, Math.floor(at.y), `Bob${n}`);
    db.close();
  }
  await b.page.reload();
  await expect(b.page.getByText('● Live')).toBeVisible({ timeout: 20_000 });

  // each sees the other, driven by the street server
  const annId = (await view(a.page)).you!;
  const bobId = (await view(b.page)).you!;
  await expect.poll(async () => (await view(a.page)).players.some((p) => p.id === bobId && p.live > 0), { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => (await view(b.page)).players.some((p) => p.id === annId && p.live > 0), { timeout: 15_000 }).toBe(true);

  // Ann taps the ground a few tiles away: she walks there and Bob sees her walk
  const start = (await view(b.page)).players.find((p) => p.id === annId)!;
  let walked = false;
  for (const [dx, dy] of [[0, 3], [3, 0], [0, -3], [-3, 0]] as const) {
    const s = await screenOf(a.page, Math.floor(at.x) + dx, Math.floor(at.y) + dy);
    await a.page.mouse.click(s.x, s.y);
    await a.page.waitForTimeout(1500);
    const now = (await view(b.page)).players.find((p) => p.id === annId)!;
    if (Math.hypot(now.x - start.x, now.y - start.y) > 0.9) {
      walked = true;
      break;
    }
    // a building card may have opened instead: close it and try another spot
    await a.page.keyboard.press('Escape');
  }
  expect(walked).toBe(true);
  await a.page.screenshot({ path: 'test-results/street-walk.png' });

  // Bob waves: Ann sees the emote above his head
  await b.page.getByRole('button', { name: 'Emotes' }).click();
  await b.page.getByRole('button', { name: /Wave/ }).click();
  await expect(a.page.locator('.world-bubble', { hasText: '👋' })).toBeVisible({ timeout: 5_000 });
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});
