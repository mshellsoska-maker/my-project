import { expect, test, type Page } from "@playwright/test";

/** Local-only E2E: dev sign-in (disabled in production), character creation, core screens, language switch. */
async function enter(page: Page, name: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.removeItem("parallel.devId"));
  await page.goto("/");
  await page.getByRole("button", { name: /dev/i }).click();
  await expect(page.getByText("Create your character")).toBeVisible();
  await page.locator("input").first().fill(name);
  await page.getByRole("button", { name: /enter the world/i }).click();
  await expect(page.locator("nav")).toBeVisible({ timeout: 20_000 });
  // first entry shows the short guide: walk through it to the end
  await expect(page.getByRole("dialog", { name: "How to play" })).toBeVisible();
  for (let i = 0; i < 5; i++)
    await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Start playing" }).click();
  await expect(page.getByRole("dialog", { name: "How to play" })).toHaveCount(
    0,
  );
  return errors;
}

// tests with two players open their own browser contexts: close them so their 3D pages stop rendering
// (in software GL a leftover page slows every later test)
test.afterEach(async ({ browser, context }) => {
  await Promise.all(browser.contexts().filter((c) => c !== context).map((c) => c.close()));
});

const nav = (page: Page, label: string) =>
  page.locator("nav").getByText(label, { exact: true }).click();

test("new player enters the world and sees a rendered city", async ({
  page,
}) => {
  const errors = await enter(page, `E2E${Date.now() % 100000}`);
  const canvas = page.locator("canvas").first();
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(3000);
  // The scene must have drawn a detailed city: a flat or empty frame compresses to a tiny PNG.
  const png = await canvas.screenshot();
  expect(png.length).toBeGreaterThan(40_000);
  await expect(page.getByText("5,000")).toBeVisible();
  expect(errors).toEqual([]);
});

test("core screens open and talk to the server", async ({ page }) => {
  const errors = await enter(page, `Scr${Date.now() % 100000}`);
  await nav(page, "Character");
  await expect(page.getByText(/^ID [A-Z0-9]{6,10}$/)).toBeVisible();
  await nav(page, "Work");
  await expect(
    page.getByText("Choose a profession below to start working."),
  ).toBeVisible();
  await expect(page.getByText("Courier")).toBeVisible();
  await nav(page, "Market");
  await expect(page.getByRole("button", { name: "My listings" })).toBeVisible();
  await nav(page, "More");
  await page.getByText("Bank", { exact: true }).click();
  await expect(page.getByText("Starting grant")).toBeVisible();
  await page.locator("nav").getByText("More", { exact: true }).click();
  await page.getByText("Rankings", { exact: true }).click();
  await expect(page.getByText("Not ranked yet")).toBeVisible();
  await page.locator("nav").getByText("More", { exact: true }).click();
  await page.getByText("Season", { exact: true }).click();
  await expect(page.getByText("Season points")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a new player picks a profession and works a shift from the Work tab", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = await enter(page, `Wrk${Date.now() % 100000}`);
  await nav(page, "Work");
  // tapping a profession takes the player to the Job Center and signs them up
  await page.getByText("Courier", { exact: true }).click();
  await expect(page.getByText("You are now a Courier!")).toBeVisible();
  // "Go there" teleports to a workplace and opens its card
  await page.getByRole("button", { name: "Go there" }).first().click();
  await expect(page.getByText("You are here")).toBeVisible();
  await nav(page, "Work");
  // the nearest workplace is listed: teleport there and start at once
  await page.getByRole("button", { name: "Work here" }).first().click();
  await expect(page.getByText("Deliver the parcels across town")).toBeVisible();
  // courier: drive the van to every stop, reloading at the depot when it is full
  const left = page.locator('button[aria-label^="stop "]:not([disabled])');
  for (let guard = 0; guard < 30 && (await left.count()) > 0; guard++) {
    const before = await left.count();
    await left.first().click();
    if ((await left.count()) === before)
      await page.getByRole("button", { name: "Depot" }).click();
  }
  const finish = page.getByRole("button", { name: "Finish task" });
  await expect(finish).toBeEnabled({ timeout: 30_000 });
  await finish.click();
  await expect(page.getByText(/Shift complete: \+\d+ PC/)).toBeVisible();
  // back to the list of workplaces, ready for the next shift
  await expect(
    page.getByRole("button", { name: "Work here" }).first(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("businesses for sale are listed and open their card with the money split", async ({
  page,
}) => {
  const errors = await enter(page, `Biz${Date.now() % 100000}`);
  await nav(page, "More");
  await page.getByText("Businesses", { exact: true }).click();
  await expect(
    page.getByText(/You can own up to \d+ businesses/),
  ).toBeVisible();
  await page.getByText("Cafe").first().click();
  await expect(page.getByText("Owner’s profit")).toBeVisible();
  await expect(page.getByText("Sold by the city")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Buy business" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("a player looks inside an apartment block, buys a flat and walks its rooms", async ({
  page,
}) => {
  const errors = await enter(page, `Home${Date.now() % 100000}`);
  await nav(page, "More");
  await page.getByText("Homes", { exact: true }).click();
  await expect(
    page.getByText("You have no home of your own yet", { exact: false }),
  ).toBeVisible();
  await page
    .getByText(/\d+ apartments free/)
    .first()
    .click();
  // the 3D interior opens full screen, with its own controls instead of the tab bar
  await expect(page.getByLabel("Interior")).toBeVisible();
  await expect(page.locator("nav")).toHaveCount(0);
  await page.getByRole("button", { name: /Buy for/ }).click();
  await expect(page.getByText("Apartments for sale")).toBeVisible();
  await page
    .getByRole("button", { name: /Buy for/ })
    .last()
    .click();
  await expect(page.getByRole("button", { name: "My home" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Furnish" })).toBeVisible();
  // every room of the flat is open to its owner
  const rooms = page.locator("button.rounded-full:not([disabled])");
  expect(await rooms.count()).toBeGreaterThan(1);
  await rooms.nth(1).click();
  await page.getByRole("button", { name: "My home" }).click();
  await expect(page.getByText("Who can visit")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the minimap opens the city map and a tap there moves the camera", async ({
  page,
}) => {
  const errors = await enter(page, `Map${Date.now() % 100000}`);
  await page.getByLabel("Open the city map").click();
  const map = page.getByRole("dialog", { name: "City map" });
  await expect(map).toBeVisible();
  await expect(map.getByText("Plots for sale")).toBeVisible();
  const box = (await map.locator("canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(map).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("language switches to Russian and persists on the server", async ({
  page,
}) => {
  await enter(page, `Lang${Date.now() % 100000}`);
  await nav(page, "More");
  await page.getByText("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "RU", exact: true }).click();
  await expect(
    page.locator("nav").getByText("Мир", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.locator("nav").getByText("Мир", { exact: true }),
  ).toBeVisible({ timeout: 20_000 });
});

test("store stays closed while monetization is off (default)", async ({
  page,
}) => {
  await enter(page, `Pay${Date.now() % 100000}`);
  await nav(page, "More");
  await page.getByText("Premium store", { exact: true }).click();
  await expect(
    page.getByText("Purchases are switched off for now"),
  ).toBeVisible();
  // the catalog is shown for information only: prices, no buy buttons
  await expect(page.getByText("VIP · 30 days")).toBeVisible();
  await expect(page.getByRole("button", { name: /Buy for/ })).toHaveCount(0);
  const r = await page.request.post("/api/v1/premium/orders", {
    data: { productId: "starter_pack" },
  });
  expect(r.status()).toBeGreaterThanOrEqual(400);
});

test("two players inside the same building see each other and talk with quick messages", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const errA = await enter(a, `Ana${Date.now() % 100000}`);
  const errB = await enter(b, `Ben${Date.now() % 100000}`);
  for (const p of [a, b]) {
    await nav(p, "More");
    await p.getByText("Homes", { exact: true }).click();
    await p
      .getByText(/\d+ apartments free/)
      .first()
      .click();
    await expect(p.getByLabel("Live: you see everyone inside")).toBeVisible({
      timeout: 15_000,
    });
  }
  // both are in the room server: each sees two people (themselves and the other)
  await expect(a.getByLabel("Interior")).toHaveAttribute("data-people", "2");
  await expect(b.getByLabel("Interior")).toHaveAttribute("data-people", "2");
  // Ana says hello; Ben gets it in real time
  await a.getByRole("button", { name: "Quick messages" }).click();
  await a.getByRole("button", { name: "Hello!" }).click();
  await expect(b.getByText("Hello!")).toBeVisible();
  // Ben leaves: Ana sees one person again
  await b.getByRole("button", { name: "Back" }).click();
  await expect(a.getByLabel("Interior")).toHaveAttribute("data-people", "1");
  expect([...errA, ...errB]).toEqual([]);
});

test("founding an organization puts up its headquarters, which members can enter", async ({
  page,
}) => {
  const name = `Boss${Date.now() % 100000}`;
  const errors = await enter(page, name);
  // test-only shortcut on the local E2E database: level 5 and some savings (the API enforces both)
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(".data/e2e.sqlite");
  db.exec("PRAGMA busy_timeout = 5000");
  const u = db
    .prepare("SELECT user_id FROM player_profiles WHERE name = ?")
    .get(name) as { user_id: number };
  db.prepare(
    "UPDATE player_profiles SET level = 5, xp = 2000 WHERE user_id = ?",
  ).run(u.user_id);
  db.prepare(
    "UPDATE wallets SET balance = balance - 10000 WHERE owner_type = 'system' AND kind = 'mint'",
  ).run();
  db.prepare(
    "UPDATE wallets SET balance = balance + 10000 WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'",
  ).run(u.user_id);
  db.close();
  await page.reload();
  await expect(page.locator("nav")).toBeVisible({ timeout: 20_000 });
  await nav(page, "More");
  await page.getByText("Organization", { exact: true }).click();
  await page.getByPlaceholder(/name/i).fill(`Corp ${Date.now() % 100000}`);
  await expect(page.getByText("New building")).toBeVisible();
  await page.getByRole("button", { name: /Found organization ·/ }).click();
  // the organization page shows its building; going in opens the interior
  await expect(page.getByText("Headquarters", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Go in" }).click();
  await expect(page.getByLabel("Interior")).toBeVisible();
  await expect(page.getByLabel("Live: you see everyone inside")).toBeVisible({
    timeout: 15_000,
  });
  expect(errors).toEqual([]);
});

test("two 16+ players chat privately and a phone number is refused", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const nameA = `Cha${Date.now() % 100000}`;
  const nameB = `Chb${Date.now() % 100000}`;
  const errA = await enter(a, nameA);
  const errB = await enter(b, nameB);
  // both declare 16+ in Settings (a self-declaration, explained next to the switch)
  for (const p of [a, b]) {
    await nav(p, "More");
    await p.getByText("Settings", { exact: true }).click();
    await expect(
      p.getByText("the game cannot verify age", { exact: false }),
    ).toBeVisible();
    const saved = p.waitForResponse(
      (r) => r.url().endsWith("/me/settings") && r.request().method() === "PUT",
    );
    await p.getByRole("button", { name: "I am 16 or older" }).click();
    expect((await saved).status()).toBe(200);
  }
  // they become friends by player ID
  await nav(a, "Character");
  const idA = (
    (await a.getByText(/^ID [A-Z0-9]{6,10}$/).textContent()) ?? ""
  ).slice(3);
  await nav(b, "More");
  await b.getByText("Friends", { exact: true }).click();
  await b.getByPlaceholder("ABC123").fill(idA);
  await b.getByRole("button", { name: "Add friend" }).click();
  await nav(a, "More");
  await a.getByText("Friends", { exact: true }).click();
  await a.getByRole("button", { name: "Accept" }).click();
  // Ana opens Ben's profile from her friends and writes to him
  await a.locator("div.font-semibold", { hasText: nameB }).click();
  await a.getByRole("button", { name: "💬 Chat" }).click();
  await expect(
    a.getByText("Do not share personal data", { exact: false }),
  ).toBeVisible();
  await a.getByLabel("Message…").fill("Hi Ben! Want to build together?");
  await expect(a.getByText("31/500")).toBeVisible();
  await a.getByRole("button", { name: "Send" }).click();
  await expect(a.getByText("Hi Ben! Want to build together?")).toBeVisible();
  // a phone number is refused with the reason
  await a.getByLabel("Message…").fill("call me +7 999 123 45 67");
  await a.getByRole("button", { name: "Send" }).click();
  await expect(a.getByRole("alert")).toContainText("Contacts are not allowed");
  // Ben sees the conversation in More → Chats (with an unread badge) and reads it
  await b.reload();
  await expect(b.locator("nav")).toBeVisible({ timeout: 20_000 });
  await nav(b, "More");
  await b.getByText("Chats", { exact: true }).click();
  await b.locator("span.font-semibold", { hasText: nameA }).click();
  await expect(b.getByText("Hi Ben! Want to build together?")).toBeVisible();
  await expect(b.getByText("call me", { exact: false })).toHaveCount(0);
  expect([...errA, ...errB]).toEqual([]);
});
