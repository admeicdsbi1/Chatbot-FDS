import { test, expect } from "@playwright/test";

// The front coupler demonstration (public/viewer/coach/coupler.js), 2027-01-01.
test("the front coupler demonstration couples, uncouples and leaves the model as it was", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/viewer/coach.html");
  await page.waitForFunction(() => (window as any).__cbc && (window as any).__vb, null, { timeout: 60_000 });
  const cone = () => page.evaluate(() => !!(window as any).__coach.state.noCone);
  const before = await cone();
  await page.locator("#btnCbc").click();
  const panel = page.locator("#cbcPanel"), step = panel.locator("[data-a=step]");
  await expect(panel).toBeVisible();
  expect(await cone()).toBe(true);                        // the cone is off, so the coupler shows

  await panel.getByRole("button", { name: "Play coupling", exact: true }).click();
  await expect(step).toContainText("Coupled. Check the telltale", { timeout: 90_000 });
  await expect.poll(() => page.evaluate(() => { const S = (window as any).__cbc.S; return [S.d, S.a, S.la]; }), { timeout: 20_000 }).toEqual([0, 0, 0]);

  await panel.getByRole("button", { name: "Play uncoupling" }).click();
  await expect(step).toContainText("The handle goes back down", { timeout: 90_000 });
  // what we could not find in our own manuals is not claimed
  await expect(panel).not.toContainText(/\d+\s*(mm|km|Nm|kN|°)/);

  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await expect(panel).toBeHidden();
  expect(await cone()).toBe(before);
  expect(errors).toEqual([]);

  // it belongs to the driving coach only: changing coach puts it away
  await page.locator("#btnCbc").click();
  await expect(panel).toBeVisible();
  await page.evaluate(() => (window as any).__coach.setCoach("MC"));
  await expect(panel).toBeHidden({ timeout: 20_000 });
  await expect(page.locator("#btnCbc")).toBeHidden();
});
