import { describe, test, expect } from "vitest";
import { allocate, convertToDollars, formatMoney, formatRate, resolveTotal } from "./currencies";

const EUR = 1069000;

describe("formatting", () => {
  test("puts the right symbol on an amount", () => {
    expect(formatMoney(6414)).toBe("$64.14");
    expect(formatMoney(6000, "USD")).toBe("US$60.00");
    expect(formatMoney(6000, "EUR")).toBe("€60.00");
    expect(formatMoney(6000, "CHF")).toBe("CHF 60.00");
  });

  test("shows a small rate with useful digits", () => {
    expect(formatRate(EUR)).toBe("$1.069");
    expect(formatRate(10753)).toBe("$0.01075");
  });
});

describe("allocate", () => {
  test("always adds up to the total, whatever the weights", () => {
    for (const total of [1, 7, 6414, 123457, 2147483647]) {
      for (const weights of [[1], [1, 1, 1], [3333, 3333, 3334], [1, 999999], [2147483000, 647]]) {
        const parts = allocate(total, weights);
        expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
        expect(parts.every((p) => Number.isSafeInteger(p) && p >= 0)).toBe(true);
      }
    }
  });

  test("keeps the proportions", () => {
    expect(allocate(6414, [4000, 2000])).toEqual([4276, 2138]);
  });

  test("gives nothing for no weight", () => {
    expect(allocate(100, [0, 0])).toEqual([0, 0]);
  });
});

describe("resolveTotal", () => {
  const eur = { amount: "60", currency: "EUR", dollars: null, rateMicros: EUR };

  test("Canadian dollars pass straight through with nothing extra recorded", () => {
    expect(resolveTotal({ ...eur, currency: "CAD" })).toEqual({ total: 6000, original: null });
  });

  test("converts at the rate and records it", () => {
    expect(resolveTotal(eur)).toEqual({ total: 6414, original: { amount: 6000, currency: "EUR", rateMicros: EUR } });
  });

  test("a typed dollar figure is used exactly, and gives the rate", () => {
    expect(resolveTotal({ ...eur, dollars: "66.12" })).toEqual({
      total: 6612,
      original: { amount: 6000, currency: "EUR", rateMicros: 1102000 },
    });
  });

  test.each([
    ["a bad amount", { ...eur, amount: "1.234" }, /valid amount/],
    ["a bad dollar figure", { ...eur, dollars: "" }, /in Canadian dollars/],
    ["no rate and no dollar figure", { ...eur, rateMicros: undefined }, /in Canadian dollars/],
    ["less than a cent", { ...eur, amount: "0.01", currency: "INR", rateMicros: 10753 }, /less than one cent/],
  ])("explains %s", (_, input, message) => {
    expect(resolveTotal(input).error).toMatch(message);
  });

  test("rounds to the nearest cent", () => {
    expect(convertToDollars(1, EUR)).toBe(1);
    expect(convertToDollars(333, EUR)).toBe(356);
  });
});
