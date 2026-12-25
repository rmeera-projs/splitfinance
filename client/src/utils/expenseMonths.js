import { localDateKey } from "./expenseFilters";

// Splits an already-sorted expense list into months, keeping its order, for
// the headings in a group's activity list. Months are the viewer's own, like
// the date filters: a 9pm expense on the 31st stays in that month even though
// it's already the 1st in UTC.
export function groupByMonth(expenses) {
  const months = new Map();
  for (const expense of expenses) {
    const date = new Date(expense.date);
    const valid = !Number.isNaN(date.getTime());
    const key = valid ? localDateKey(date).slice(0, 7) : "undated";
    if (!months.has(key)) {
      months.set(key, {
        key,
        label: valid ? date.toLocaleDateString(undefined, { month: "long", year: "numeric" }) : "Undated",
        expenses: [],
      });
    }
    months.get(key).expenses.push(expense);
  }
  return [...months.values()];
}
