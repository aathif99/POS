import { test, expect } from "vitest";
import { priceLines, scale, qty, metrics, sum } from "../packages/business.ts";
test("fractional stock and rounding conserve invoice totals", () => {
  const lines = priceLines(
    [1, 2, 3].map((n) => ({
      price: scale("2.00"),
      qty: qty("0.00" + n),
      discount: 0,
    })),
    1,
  );
  expect(sum(lines, "net")).toBe(0);
  expect(() => scale("0.001")).toThrow();
  expect(qty("1.005")).toBe(1005);
});
test("collections do not change sales and profit", () => {
  expect(
    metrics([
      {
        kind: "Sale",
        total: 10000000,
        cogs: 7000000,
        debt: 4000000,
        cash: 6000000,
      },
      { kind: "Collection", total: 1500000, cash: 1500000 },
      { kind: "Expense", total: 1000000 },
    ]),
  ).toMatchObject({
    revenue: 10000000,
    gross: 3000000,
    profit: 2000000,
    received: 7500000,
    credit: 4000000,
  });
});
