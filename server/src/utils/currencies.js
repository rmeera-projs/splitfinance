// The currencies an expense can be entered in. Balances are always
// Canadian dollars; anything else is converted once, when the expense is saved.
//
// Every one of these has two decimal places, which the whole app assumes
// (an amount is "cents"). Yen has none and Kuwaiti dinar has three, so adding
// either means teaching money.js about decimals first.
//
// Mirrored by client/src/utils/currencies.js.
const BASE_CURRENCY = "CAD";
const FOREIGN_CURRENCIES = ["USD", "EUR", "GBP", "AUD", "CHF", "MXN", "INR"];

// How people write a currency next to a number. Yen is here although it isn't
// supported: recognising it is what stops "¥5000" being read as $5000.
// A bare "$" or "dollars" means Canadian, so the longer forms come first.
const WORDS = [
  ["US$", "USD"],
  ["CA$", "CAD"],
  ["C$", "CAD"],
  ["AU$", "AUD"],
  ["A$", "AUD"],
  ["MX$", "MXN"],
  ["$", "CAD"],
  ["€", "EUR"],
  ["£", "GBP"],
  ["₹", "INR"],
  ["¥", "JPY"],
  ["US dollars", "USD"],
  ["US dollar", "USD"],
  ["American dollars", "USD"],
  ["American dollar", "USD"],
  ["Australian dollars", "AUD"],
  ["Australian dollar", "AUD"],
  ["Canadian dollars", "CAD"],
  ["Canadian dollar", "CAD"],
  ["dollars", "CAD"],
  ["dollar", "CAD"],
  ["euros", "EUR"],
  ["euro", "EUR"],
  ["pounds", "GBP"],
  ["pound", "GBP"],
  ["rupees", "INR"],
  ["rupee", "INR"],
  ["francs", "CHF"],
  ["pesos", "MXN"],
  ["yen", "JPY"],
  ...[BASE_CURRENCY, ...FOREIGN_CURRENCIES, "JPY"].map((code) => [code, code]),
];
const BY_WORD = new Map(WORDS.map(([word, code]) => [word.toLowerCase(), code]));

// For building a regex: the alternatives, longest first where it matters.
const CURRENCY_WORDS = WORDS.map(([word]) => word.replace(/\$/g, "\\$")).join("|");

function currencyFromWord(word) {
  return (word && BY_WORD.get(word.toLowerCase())) || null;
}

// A code from a language model: trusted only as far as looking like one. An
// unsupported code is passed on rather than dropped, so the client can say
// so instead of treating the number as dollars.
function normalizeCurrency(value) {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

module.exports = { BASE_CURRENCY, FOREIGN_CURRENCIES, CURRENCY_WORDS, currencyFromWord, normalizeCurrency };
