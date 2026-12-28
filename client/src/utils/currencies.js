import { formatCents, parseAmountToCents } from "./money";

// The currencies an expense can be entered in. Balances are always
// Canadian dollars; anything else is converted once, when the expense is saved, and
// never again - otherwise what people owe would change with the market.
//
// Mirrors server/src/utils/currencies.js, which also says why yen isn't here.
export const BASE_CURRENCY = "CAD";
export const CURRENCIES = [
  { code: "CAD", name: "Canadian dollar", symbol: "$" },
  { code: "USD", name: "US dollar", symbol: "US$" },
  { code: "EUR", name: "Euro", symbol: "€" },
  { code: "GBP", name: "British pound", symbol: "£" },
  { code: "AUD", name: "Australian dollar", symbol: "A$" },
  { code: "CHF", name: "Swiss franc", symbol: "CHF " },
  { code: "MXN", name: "Mexican peso", symbol: "MX$" },
  { code: "INR", name: "Indian rupee", symbol: "₹" },
];

export function isSupportedCurrency(code) {
  return CURRENCIES.some((c) => c.code === code);
}

export function currencySymbol(code) {
  return CURRENCIES.find((c) => c.code === code)?.symbol ?? `${code} `;
}

export function formatMoney(cents, code = BASE_CURRENCY) {
  return `${currencySymbol(code)}${formatCents(cents)}`;
}

// Rates are integer millionths of a dollar per unit: 1 EUR = $1.535 is
// 1535000. The largest product possible (both at the Int limit) is still well
// inside what a JavaScript number holds exactly for any real rate.
export function convertToDollars(cents, rateMicros) {
  return Math.round((cents * rateMicros) / 1e6);
}

export function formatRate(rateMicros) {
  return `$${Number((rateMicros / 1e6).toPrecision(4))}`;
}

// Shares out a total in proportion to `weights`, in whole cents that sum to
// it exactly. Everyone gets their share rounded down, then the leftover cents
// go to whoever lost the most to rounding. BigInt because two large amounts
// multiplied together can pass what a number holds exactly.
export function allocate(total, weights) {
  const sum = weights.reduce((a, b) => a + BigInt(b), 0n);
  if (sum === 0n) return weights.map(() => 0);

  const parts = weights.map((weight, index) => {
    const product = BigInt(total) * BigInt(weight);
    return { index, share: Number(product / sum), remainder: product % sum };
  });
  let left = total - parts.reduce((a, p) => a + p.share, 0);
  const byRemainder = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1
  );
  for (const part of byRemainder) {
    if (left === 0) break;
    part.share += 1;
    left -= 1;
  }
  return parts.map((p) => p.share);
}

// Works out what an expense form comes to, in Canadian dollars.
//
// `dollars` is what the person typed as the dollar figure (what their bank
// charged, say), or null to use the rate. Returns { error } or
// { total, original }: `total` is dollar cents, and `original` is what to
// record about the currency - null for a Canadian one.
export function resolveTotal({ amount, currency, dollars, rateMicros }) {
  const cents = parseAmountToCents(amount);
  if (cents === null || cents <= 0) return { error: "Enter a valid amount, like 12.34" };
  if (currency === BASE_CURRENCY) return { total: cents, original: null };

  if (dollars !== null) {
    const total = parseAmountToCents(dollars);
    if (total === null || total <= 0) return { error: "Enter what it came to in Canadian dollars, like 12.34" };
    // The rate that figure implies, so a later edit to the amount can use it.
    const implied = Math.max(1, Math.round((total * 1e6) / cents));
    return { total, original: { amount: cents, currency, rateMicros: implied } };
  }

  if (!rateMicros) return { error: "Enter what it came to in Canadian dollars" };
  const total = convertToDollars(cents, rateMicros);
  if (total <= 0) return { error: "That comes to less than one cent" };
  return { total, original: { amount: cents, currency, rateMicros } };
}
