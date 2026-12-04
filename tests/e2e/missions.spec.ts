import { expect, test, type Page } from "@playwright/test";
import {
  DISPLAYS,
  RETAIL_PRODUCTS,
  generateMission,
  solveStep,
  type ReceivePayload,
  type ScanPayload,
  type ShelvePayload,
  type TillPayload,
} from "@parallel/game-engine";

/** Seller missions (Mission Engine): walk to stations inside the shop, play the steps, get paid. Local stack only. */
async function enter(page: Page, name: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.removeItem("parallel.devId"));
  await page.goto("/");
  await page.getByRole("button", { name: /dev/i }).click();
  await page.locator("input").first().fill(name);
  await page.getByRole("button", { name: /enter the world/i }).click();
  await expect(page.locator("nav")).toBeVisible({ timeout: 20_000 });
  for (let i = 0; i < 5; i++)
    await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Start playing" }).click();
  return errors;
}
const nav = (page: Page, label: string) =>
  page.locator("nav").getByText(label, { exact: true }).click();

/** The local stack's database; waits while the server holds a write lock instead of failing with "database is locked". */
async function openDb() {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(".data/e2e.sqlite");
  db.exec("PRAGMA busy_timeout = 5000");
  return db;
}

async function shiftRow(name: string) {
  const db = await openDb();
  const r = db
    .prepare(
      "SELECT s.id, s.seed, s.difficulty, s.building_id, s.template FROM job_shifts s JOIN player_profiles p ON p.user_id = s.user_id WHERE p.name = ? AND s.status = 'active'",
    )
    .get(name) as {
    id: number;
    seed: number;
    difficulty: number;
    building_id: number;
    template: string;
  };
  return { db, r };
}

async function typeKeys(page: Page, value: number) {
  for (const ch of String(value))
    await page
      .getByTestId("mission-step")
      .getByRole("button", { name: ch, exact: true })
      .click();
}

test("a seller plays a rush-hour mission at the till inside the shop and is paid", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const name = `Sel${Date.now() % 100000}`;
  const errors = await enter(page, name);
  await nav(page, "Work");
  await page.getByText("Seller", { exact: true }).click();
  await expect(page.getByText("You are now a Seller!")).toBeVisible();
  // stand at a grocery (sellers also work in cafes, which keep the classic till task): it becomes the nearest workplace
  {
    const db = await openDb();
    const g = db
      .prepare(
        "SELECT x, y FROM buildings WHERE type = 'grocery' AND status = 'active' ORDER BY id LIMIT 1",
      )
      .get() as { x: number; y: number };
    db.prepare(
      "UPDATE player_profiles SET pos_x = ?, pos_y = ?, location_building_id = NULL WHERE name = ?",
    ).run(g.x, g.y, name);
    db.close();
  }
  await page.reload();
  await expect(page.locator("nav")).toBeVisible({ timeout: 20_000 });
  await nav(page, "Work");
  await page.getByRole("button", { name: "Work here" }).first().click();
  // a mission opens the shop interior with the mission HUD
  const hud = page.getByTestId("mission-hud");
  await expect(hud).toBeVisible({ timeout: 20_000 });
  // pin the template for a deterministic test (the server picks one; progress is still empty)
  const { db, r } = await shiftRow(name);
  db.prepare(
    "UPDATE job_shifts SET template = 'rush_hour', min_complete_at = 0 WHERE id = ?",
  ).run(r.id);
  db.close();
  await page.reload();
  // an unfinished mission waits in the Work tab: continue it in the building
  await expect(page.locator("nav")).toBeVisible({ timeout: 20_000 });
  await nav(page, "Work");
  await page.getByRole("button", { name: "Continue in the building" }).click();
  await expect(hud).toBeVisible({ timeout: 20_000 });
  await expect(hud).toContainText("Rush hour");
  const m = generateMission("rush_hour", r.seed, r.difficulty, r.building_id);
  expect(m.layout.length).toBe(DISPLAYS.length);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "test-results/mission-hud.png" });

  // step 1: walk to the till and scan the basket (damaged barcodes are typed in from the price book)
  await hud.getByRole("button", { name: "Go" }).click();
  const step = page.getByTestId("mission-step");
  await expect(step).toBeVisible({ timeout: 15_000 });
  const scan = m.steps[0]!.payload as ScanPayload;
  for (let i = 0; i < scan.items.length; i++) {
    await step
      .getByRole("button", { name: `item ${i + 1}`, exact: true })
      .click();
    if (scan.items[i]!.damaged) {
      await typeKeys(page, RETAIL_PRODUCTS[scan.items[i]!.product]!.code);
      await step.locator("button:has(svg.lucide-check)").click();
    }
  }
  await page.screenshot({ path: "test-results/mission-scan.png" });
  await step.getByRole("button", { name: "Done" }).click();
  await expect(step.getByText("100%")).toBeVisible();
  await step.getByRole("button", { name: "Continue" }).click();

  // step 2: the till — total on the keypad, then change in the fewest notes (or a card payment)
  await hud.getByRole("button", { name: "Go" }).click();
  await expect(step).toBeVisible({ timeout: 15_000 });
  const till = m.steps[1]!.payload as TillPayload;
  const sol = solveStep(m.steps[1]!);
  await typeKeys(page, sol[0]!);
  await page.screenshot({ path: "test-results/mission-till.png" });
  if (till.card)
    await step.getByRole("button", { name: "Charge the card" }).click();
  else {
    await step.getByRole("button", { name: "Next: change" }).click();
    const denoms = [500, 100, 50, 10, 5, 1];
    for (let k = 0; k < denoms.length; k++)
      for (let n = 0; n < sol[k + 1]!; n++)
        await step
          .getByRole("button", { name: new RegExp(`^${denoms[k]}( \\d+)?$`) })
          .click();
    await step.getByRole("button", { name: "Give change" }).click();
  }
  await expect(step.getByText("100%")).toBeVisible();
  await step.getByRole("button", { name: "Continue" }).click();

  // finish: paid once, HUD goes away
  await hud.getByRole("button", { name: "Finish shift" }).click();
  await expect(page.getByText(/Shift complete: \+\d+ PC/)).toBeVisible();
  await expect(hud).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** Signs up as a seller, starts a mission at a grocery and pins its template; returns the generated mission. */
async function startMission(page: Page, name: string, template: string) {
  await nav(page, "Work");
  await page.getByText("Seller", { exact: true }).click();
  await expect(page.getByText("You are now a Seller!")).toBeVisible();
  let db = await openDb();
  const g = db
    .prepare(
      "SELECT x, y FROM buildings WHERE type = 'grocery' AND status = 'active' ORDER BY id LIMIT 1",
    )
    .get() as { x: number; y: number };
  db.prepare(
    "UPDATE player_profiles SET pos_x = ?, pos_y = ?, location_building_id = NULL WHERE name = ?",
  ).run(g.x, g.y, name);
  db.close();
  await page.reload();
  await expect(page.locator("nav")).toBeVisible({ timeout: 20_000 });
  await nav(page, "Work");
  await page.getByRole("button", { name: "Work here" }).first().click();
  await expect(page.getByTestId("mission-hud")).toBeVisible({
    timeout: 20_000,
  });
  const { r } = await shiftRow(name);
  db = await openDb();
  db.prepare(
    "UPDATE job_shifts SET template = ?, min_complete_at = 0 WHERE id = ?",
  ).run(template, r.id);
  db.close();
  await page.reload();
  await expect(page.locator("nav")).toBeVisible({ timeout: 20_000 });
  await nav(page, "Work");
  await page.getByRole("button", { name: "Continue in the building" }).click();
  await expect(page.getByTestId("mission-hud")).toBeVisible({
    timeout: 20_000,
  });
  return generateMission(template, r.seed, r.difficulty, r.building_id);
}

test("delivery day: check the delivery in storage, carry a box from the rack and restock its display", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const name = `Dlv${Date.now() % 100000}`;
  const errors = await enter(page, name);
  const m = await startMission(page, name, "delivery");
  const hud = page.getByTestId("mission-hud");
  const step = page.getByTestId("mission-step");
  await expect(hud).toContainText("Delivery day");

  // 1. storage desk (another room: "Go" walks through the door, then to the desk)
  await hud.getByRole("button", { name: "Go" }).click();
  await expect(step).toBeVisible({ timeout: 20_000 });
  const recv = m.steps[0]!.payload as ReceivePayload;
  const labels = ["OK", "Short", "Extra"];
  const sol0 = solveStep(m.steps[0]!);
  for (let i = 0; i < recv.lines.length; i++)
    await step
      .getByRole("button", { name: labels[sol0[i]!], exact: true })
      .nth(i)
      .click();
  await page.screenshot({ path: "test-results/mission-receive.png" });
  await step.getByRole("button", { name: "Sign the delivery note" }).click();
  await expect(step.getByText("100%")).toBeVisible();
  await step.getByRole("button", { name: "Continue" }).click();

  // 2. storage rack: boxes that add up to the request
  await hud.getByRole("button", { name: "Go" }).click();
  await expect(step).toBeVisible({ timeout: 20_000 });
  for (const i of solveStep(m.steps[1]!))
    await step
      .getByRole("button", { name: `box ${i + 1}`, exact: true })
      .click();
  await step.getByRole("button", { name: /^Take \d+ boxes$/ }).click();
  await expect(step.getByText("100%")).toBeVisible();
  await step.getByRole("button", { name: "Continue" }).click();

  // 3. carry the box to the right display on the sales floor (through the storage door) and rotate the stock
  await page.waitForTimeout(800);
  await page.screenshot({ path: "test-results/mission-carry.png" });
  await hud.getByRole("button", { name: "Go" }).click();
  await expect(step).toBeVisible({ timeout: 25_000 });
  const sh = m.steps[2]!.payload as ShelvePayload;
  const order = solveStep(m.steps[2]!);
  const gone = new Set<number>();
  // the cards re-render as goods leave the crate: find each one's position among those still left
  const nth = (i: number) =>
    sh.items
      .map((_, k) => k)
      .filter((k) => !gone.has(k))
      .indexOf(i);
  for (const i of order) {
    await step
      .getByRole("button", { name: "Place", exact: true })
      .nth(nth(i))
      .click();
    gone.add(i);
  }
  for (let i = 0; i < sh.items.length; i++)
    if (!order.includes(i)) {
      await step
        .getByRole("button", { name: "Waste", exact: true })
        .nth(nth(i))
        .click();
      gone.add(i);
    }
  await page.screenshot({ path: "test-results/mission-shelve.png" });
  await step.getByRole("button", { name: "Done" }).click();
  await expect(step.getByText("100%")).toBeVisible();
  await step.getByRole("button", { name: "Continue" }).click();
  await hud.getByRole("button", { name: "Finish shift" }).click();
  await expect(page.getByText(/Shift complete: \+\d+ PC/)).toBeVisible();
  expect(errors).toEqual([]);
});
