import { describe, test, expect } from "vitest";
import { groupByMonth } from "./expenseMonths";

const on = (id, ...date) => ({ id, date: new Date(...date).toISOString() });

describe("groupByMonth", () => {
  test("splits by month, keeping the order it was given", () => {
    const months = groupByMonth([on(3, 2026, 11, 24), on(2, 2026, 11, 1), on(1, 2025, 11, 30)]);
    expect(months.map((m) => [m.key, m.expenses.map((e) => e.id)])).toEqual([
      ["2026-12", [3, 2]],
      ["2025-12", [1]],
    ]);
    expect(months[0].label).toMatch(/2026/);
  });

  // Late on the 31st is already next month in UTC for anyone west of it.
  test("uses the viewer's month, not UTC's", () => {
    expect(groupByMonth([on(1, 2026, 9, 31, 23, 30)])[0].key).toBe("2026-10");
    expect(groupByMonth([on(1, 2026, 10, 1, 0, 30)])[0].key).toBe("2026-11");
  });

  test("an unreadable date is kept, under its own heading", () => {
    expect(groupByMonth([{ id: 1 }])[0]).toMatchObject({ label: "Undated", expenses: [{ id: 1 }] });
  });
});
