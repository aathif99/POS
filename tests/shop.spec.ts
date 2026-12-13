import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { temporary } from "./db";
import { create } from "../backend/server";
test("register, create stock, open till, scan and complete sale", async ({
  page,
}) => {
  const db = await temporary(),
    { app, db: orm } = create(db.pool, false, {});
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  page.setDefaultTimeout(10000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(
      "http://127.0.0.1:" + (server.address() as { port: number }).port,
    );
    await page.getByPlaceholder("Enter username").fill("owner");
    await page.getByPlaceholder("At least 12 characters").fill(randomUUID());
    await page.screenshot({ path: "test-results/setup.png" });
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await button("Create administrator");
    await expect(page.getByText("Business overview")).toBeVisible();
    await button("Add product");
    const field = (name: string) => page.getByLabel(name).first();
    await field("Name *").fill("Tea");
    await field("Barcode").fill("123456");
    await field("Retail price").fill("250");
    await field("Opening stock").fill("5");
    await button("Save product");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("link", { name: "Cash Register" }).click();
    await button("Open register");
    await field("Amount (Rs.)").fill("100");
    await button("Save open");
    await expect(
      page.getByText("Expected cash", { exact: false }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Point of Sale" }).click();
    await page.locator("#scan").fill("123456");
    await page.locator("#scan").press("Enter");
    await page.screenshot({ path: "test-results/billing.png" });
    await button("Payment · F8");
    await button("Complete · F10");
    await expect(page.getByText(/Saved · INV/)).toBeVisible();
    await button("Menu");
    await page.getByRole("link", { name: "Dashboard" }).click();
    await expect(page.getByText("Rs. 250.00").first()).toBeVisible();
    await page.screenshot({ path: "test-results/dashboard.png" });
    await button("Add customer");
    await field("Name *").fill("Test customer");
    await button("Save customer");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("link", { name: "Point of Sale" }).click();
    await page.locator("#customer").selectOption({ index: 1 });
    await page.locator("#scan").fill("123456");
    await page.locator("#scan").press("Enter");
    await button("Payment · F8");
    await button("Credit");
    await button("Complete · F10");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await button("Menu");
    await page.getByRole("link", { name: "Receive Payments" }).click();
    await button("New Collection");
    await page
      .getByRole("dialog")
      .locator("select")
      .first()
      .selectOption({ index: 1 });
    await expect(page.getByText(/Outstanding Rs. 250/)).toBeVisible();
    await field("Amount (Rs.)").fill("100");
    await button("Save collection");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("link", { name: "Credit Sales" }).click();
    await expect(page.getByText("Rs. 150.00")).toBeVisible();
    const links = await page.locator("nav a").allTextContents();
    for (const name of links) {
      if (!(await page.locator("nav").isVisible())) await button("Menu");
      await page.getByRole("link", { name, exact: true }).click();
      await expect(page.locator("header h3")).toHaveText(name);
    }
    expect(errors).toEqual([]);
  } finally {
    server.close();
    await orm?.$disconnect();
    await db.close();
  }
});
