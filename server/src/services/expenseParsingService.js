const { CohereClient } = require("cohere-ai");
const { parseAmountToCents, numberToCents } = require("../utils/money");
const { CURRENCY_WORDS, currencyFromWord, normalizeCurrency } = require("../utils/currencies");

function getClient() {
  if (!process.env.COHERE_API_KEY) return null;
  return new CohereClient({ token: process.env.COHERE_API_KEY });
}

// "$45", "45.50", "45 dollars", "€45", "45 euros" - captures the number and
// whatever currency sits right next to it, on either side. Used by the
// fallback parse below, and to catch a currency the model left out.
const AMOUNT_RE = new RegExp(
  `(?:(${CURRENCY_WORDS})\\s*)?(\\d+(?:\\.\\d{1,2})?)(?:\\s*(${CURRENCY_WORDS})(?![a-z]))?`,
  "i"
);

// In "$45 USD" the word after the number is the one that says which dollar.
function currencyOfMatch(match) {
  return currencyFromWord(match[1] === "$" && match[3] ? match[3] : match[1] || match[3]);
}

function currencyInText(text) {
  const match = text.match(AMOUNT_RE);
  return match ? currencyOfMatch(match) : null;
}

// Models tend to call any "$" USD. Only believed when the sentence says so:
// otherwise a plain "$60" would be converted and come out as about $86.
const SAYS_US = /\b(?:usd|us ?\$|us dollars?|u\.s\.|american)/i;

function resolveCurrency(fromModel, text) {
  const code = normalizeCurrency(fromModel);
  if (code === "USD" && !SAYS_US.test(text)) {
    return currencyInText(text);
  }
  return code || currencyInText(text);
}

function buildPrompt(text, members, currentUserId) {
  const memberList = members
    .map((m) => `- id ${m.id}: ${m.name}${m.id === currentUserId ? ' (this is the current user - "I"/"me"/"my" means them)' : ""}`)
    .join("\n");

  return (
    "You extract structured expense data from one sentence for a bill-splitting app. " +
    "Reply with ONLY a single JSON object, no markdown formatting and no explanation.\n\n" +
    "Group members:\n" +
    `${memberList}\n\n` +
    "JSON shape:\n" +
    '{"description": string, "amount": number, "currency": string|null, "payerId": number|null, "splitWithIds": number[]|null}\n\n' +
    "Rules:\n" +
    '- "description" is a short label for what the expense was for, with the amount/payer/split details removed\n' +
    '- "amount" is the total cost as a plain number, no currency symbol - never convert it\n' +
    '- "currency" is the 3-letter code of the currency the sentence names or shows a symbol for, like "EUR" ' +
    'for €; a plain $ is "CAD", and "USD" only if it says US. null if it gives no currency\n' +
    '- "payerId" is one of the member ids above, matched by name - null if the sentence doesn\'t say who paid\n' +
    '- "splitWithIds" is the list of member ids to split the cost between, matched by name - null if the ' +
    "sentence doesn't specify, or says everyone (which includes whoever paid)\n\n" +
    `Sentence: "${text}"\nJSON:`
  );
}

// Cohere sometimes wraps its answer in a ```json fence despite being told
// not to - strip that before parsing rather than failing on it.
function extractJson(rawText) {
  if (!rawText) return null;
  const match = rawText.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

// Keeps only ids that actually belong to this group - the model can
// hallucinate an id, or a caller could feed it a stale member list.
function sanitizeIds(ids, validIds) {
  if (!Array.isArray(ids)) return null;
  const filtered = ids.filter((id) => validIds.has(id));
  return filtered.length > 0 ? filtered : null;
}

// "Alice paid, split by everyone" includes Alice, but models tend to list only
// the others, which would have them pay for her share. So when the sentence
// says everyone and leaves nobody out, the model's list isn't used.
const SPLIT_WITH_EVERYONE = /\b(?:split|shared?|divided?)\s+(?:\w+\s+){0,3}(?:everyone|everybody|all of us|the whole group)\b/i;
const LEAVES_SOMEONE_OUT = /\b(?:except|excluding|exclude|but|without|not|minus|besides|other than|apart from|else)\b|n't\b/i;

function saysEveryone(text) {
  return SPLIT_WITH_EVERYONE.test(text) && !LEAVES_SOMEONE_OUT.test(text);
}

function sanitizeResult(parsed, members, text) {
  if (!parsed || typeof parsed !== "object") return null;

  // The model answers in dollars ("60.5"), because that's how the sentence
  // it read was phrased - this is one of the few places dollars legitimately
  // cross into the app, so convert to cents right here at the boundary
  // rather than letting a float travel any further (see utils/money.js).
  const amount = numberToCents(Number(parsed.amount));
  if (amount === null || amount <= 0) return null;

  const validIds = new Set(members.map((m) => m.id));
  const payerId = validIds.has(parsed.payerId) ? parsed.payerId : null;

  return {
    description: typeof parsed.description === "string" && parsed.description.trim() ? parsed.description.trim() : null,
    amount,
    currency: resolveCurrency(parsed.currency, text),
    payerId,
    splitWithIds: saysEveryone(text) ? null : sanitizeIds(parsed.splitWithIds, validIds),
  };
}

// No API key configured - a much cruder regex-only parse so the feature
// still does *something* locally without requiring a Cohere key, same
// "optional until you need it" spirit as categorizeExpense's fallback.
// Only ever fills in amount/description; payer/split are left for the
// user to pick, same as manually filling out the form.
function heuristicParse(text) {
  const match = text.match(AMOUNT_RE);
  if (!match) return null;

  // parseAmountToCents rather than numberToCents: this one starts from the
  // matched *string*, so it can convert exactly instead of going via a
  // float. Returns null for anything with more than two decimal places,
  // which is the right answer for a typed dollar amount.
  const amount = parseAmountToCents(match[2]);
  if (amount === null || amount <= 0) return null;

  const description = text.replace(match[0], "").replace(/\bpaid by\b|\bsplit with\b/gi, "").trim() || null;

  return { description, amount, currency: currencyOfMatch(match), payerId: null, splitWithIds: null };
}

/**
 * Parses a free-text sentence like "Dinner at Olive Garden $60, I paid,
 * split with Bob and Charlie" into a structured expense suggestion the
 * client can pre-fill its add-expense form with. Never invents a payer or
 * split the sentence didn't actually specify - `null` there means "the
 * user should pick," not "split with everyone," which is a decision this
 * service deliberately leaves to the caller.
 *
 * @param {string} text
 * @param {{id: number, name: string}[]} members - the group's current members
 * @param {number} currentUserId - resolves "I"/"me"/"my" in the sentence
 * @param {{ client?: import("cohere-ai").CohereClient }} [options] - inject
 *   a client (e.g. a mock in tests) instead of building one from env.
 * @returns {Promise<{description: string|null, amount: number, currency: string|null, payerId: number|null, splitWithIds: number[]|null} | null>}
 *   currency is null when the sentence didn't name one, and may be a code the
 *   app can't convert (the client checks). A null result means the sentence couldn't be understood at all - the caller
 *   should ask the user to rephrase or fill out the form manually.
 */
async function parseExpenseText(text, members, currentUserId, options = {}) {
  if (!text || !text.trim()) return null;

  const client = options.client || getClient();
  if (!client) return heuristicParse(text);

  try {
    const response = await client.chat({
      model: "command-r7b-12-2024",
      message: buildPrompt(text, members, currentUserId),
      temperature: 0,
    });

    const parsed = extractJson(response && response.text);
    return sanitizeResult(parsed, members, text) || heuristicParse(text);
  } catch (err) {
    console.error("Cohere expense parsing failed, falling back to a plain-text guess:", err.message);
    return heuristicParse(text);
  }
}

module.exports = { parseExpenseText };
