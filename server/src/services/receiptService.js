const { CohereClientV2 } = require("cohere-ai");
const { numberToCents } = require("../utils/money");
const { normalizeCurrency } = require("../utils/currencies");
const { ApiError } = require("../middleware/errorHandler");

// Reads a photographed receipt and returns the merchant, the total and the
// individual line items, for the add-expense form to pre-fill and for the
// per-item splitter. It never invents anything: a receipt the model can't
// read a total from returns null and the caller asks the user to type it in.
// The items are best-effort on top of that - a receipt with unreadable lines
// still yields a usable total and an empty item list.
//
// The image is passed straight through as a data URI and is never written
// anywhere - not to disk, not to the database. A receipt photo can carry a
// card's last digits, a name and a location, and the feature's whole output
// is a few fields, so keeping the image would only create something to leak
// (backups, snapshots) for no benefit. If a future change wants to retain
// receipts "for reference", that is the argument it has to answer.

// Vision-capable Cohere model. Kept as one constant so it is a one-line
// change if the id needs to move.
const MODEL = "command-a-vision-07-2025";

const PROMPT =
  "You read a photographed receipt for a bill-splitting app. Reply with ONLY a single JSON object, " +
  "no markdown and no explanation.\n\n" +
  'JSON shape: {"merchant": string|null, "total": number|null, "currency": string|null, "lines": [{"description": string, "amount": number}]}\n\n' +
  "Rules:\n" +
  '- "merchant" is the store or restaurant name as printed, null if unreadable\n' +
  '- "total" is the final amount charged including tax and tip, as a plain number with no currency ' +
  "symbol - NOT the subtotal, the cash given, the change or the amount saved. null if you cannot read it.\n" +
  '- "currency" is the 3-letter code of the currency the receipt is in, like "EUR", from its symbols, ' +
  "wording, taxes or address. A plain $ with nothing pointing to another country is \"CAD\". null if you cannot tell. Never convert any amount.\n" +
  '- "lines" copies every line that has a price, top to bottom, from the first item down to the total, ' +
  "including discounts, the subtotal and tax. The amount is a plain number, the line total if there is a quantity. " +
  'Money off has a NEGATIVE amount: "-3.00", "3.00-" and "(3.00)" all mean -3.00. Copy what is printed, never ' +
  "add or subtract anything yourself. Use an empty list if you cannot read individual lines.\n" +
  "- The photo may be rotated, tilted, creased or taken at an angle - read it as best you can in " +
  "whatever orientation it appears, but never guess a number you cannot actually see.\n" +
  "- If the image is not a receipt, return null for both.";

function getClient() {
  if (!process.env.COHERE_API_KEY) return null;
  return new CohereClientV2({ token: process.env.COHERE_API_KEY });
}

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

function textFromContent(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((c) => c.type === "text")
      .map((c) => c.text)
      .join("");
  }
  return "";
}

// The model answers in dollars because that is how the receipt is printed;
// convert to cents right here at the boundary, like expenseParsingService.
function sanitizeResult(parsed) {
  if (!parsed || typeof parsed !== "object") return null;

  const total = numberToCents(Number(parsed.total));
  if (total === null || total <= 0) return null;

  const merchant = typeof parsed.merchant === "string" && parsed.merchant.trim() ? parsed.merchant.trim().slice(0, 100) : null;
  return { merchant, total, currency: normalizeCurrency(parsed.currency), items: itemsFromLines(parsed.lines, total) };
}

// Bounds how many line items one response can hand the client to render.
const MAX_ITEMS = 60;

// A line that is only about money off, like "SAVINGS", "Member discount" or
// "2nd 50% off". Receipts often print these as "4.00-", and the minus gets
// missed. It has to end that way: "Coupon book" is something you can buy.
const DISCOUNT_LINE = /(?:^|\s)(?:discount|coupon|savings?|saved|rebate|markdown|\d+\s*%(?:\s*off)?)\W*$/i;
// Money back for something else, so not to be taken off the item above it.
const RETURN_LINE = /\b(?:return(?:ed)?|refund(?:ed)?|void(?:ed)?)\b/i;

// Where the items end. A discount below this is off the whole bill.
const SUBTOTAL_LINE = /^\W*(?:(?:sub|sous)\W*total\b|total(?:\s+(?:due|cad|usd))?[^a-z]*$)/i;
// Lines that aren't something anyone had, for receipts with no subtotal.
const CHARGE_LINE =
  /^\W*(?:(?:sales )?tax(?:es)?|[hgpq]st|tps|tvq|tvh|vat|tip|gratuity|service charge|net|balance(?: due)?|amount due|cash|change)\b[^a-z]*$/i;

// The model copies the receipt's lines and this decides which are items.
// Asking the model to leave lines out, or to work out discounted prices, went
// wrong in ways that varied with the receipt; copying is what it's good at.
//
// Line items are best-effort: a bad one is dropped rather than failing the
// whole scan, since the total alone is still useful.
//
// Money off comes as its own line under the item it's for, and is taken off
// that item here, so whoever had it gets the benefit. `discount` says how much
// that was, because the price then no longer matches the paper. One that can't
// belong to the item above (a return, or more than the item cost) is left out,
// which spreads it over everyone: the splitter works out the rest of the bill
// as the total minus the items.
//
// An item can't cost more than the bill did before discounts, which catches
// the model reading a phone number or a date as a price.
function itemsFromLines(rawLines, totalCents) {
  if (!Array.isArray(rawLines)) return [];

  const lines = rawLines
    .filter((raw) => raw && typeof raw === "object")
    .map((raw) => ({
      description: typeof raw.description === "string" ? raw.description.trim().slice(0, 100) : "",
      amount: numberToCents(Number(raw.amount)) || 0,
    }))
    .map((line) => (DISCOUNT_LINE.test(line.description) ? { ...line, amount: -Math.abs(line.amount) } : line));
  const taken = lines.reduce((sum, line) => sum + Math.max(0, -line.amount), 0);

  const items = [];
  const end = lines.findIndex((line) => SUBTOTAL_LINE.test(line.description));
  // The item a discount line would be about: the last real line, if it was kept.
  let above = null;
  for (const { description, amount } of end === -1 ? lines : lines.slice(0, end)) {
    if (CHARGE_LINE.test(description)) continue;
    if (amount < 0) {
      if (above && !RETURN_LINE.test(description) && -amount <= above.amount) {
        above.amount += amount;
        above.discount = (above.discount || 0) - amount;
      }
      continue;
    }
    // A free or unreadable line still ends the one before it.
    above = amount > 0 && amount <= totalCents + taken ? { description: description || "Item", amount } : null;
    if (above) items.push(above);
  }
  // Something discounted to nothing isn't anyone's to pay for.
  return items.filter((item) => item.amount > 0).slice(0, MAX_ITEMS);
}

/**
 * @param {Buffer} imageBuffer
 * @param {string} mimeType - already verified from the bytes, not the client
 * @param {{ client?: import("cohere-ai").CohereClientV2 }} [options]
 * @returns {Promise<{merchant: string|null, total: number, currency: string|null, items: {description: string, amount: number, discount?: number}[]} | null>}
 *   every amount is integer cents. null means nothing usable could be read.
 */
async function extractReceipt(imageBuffer, mimeType, options = {}) {
  const client = options.client || getClient();
  // Absent, not broken: no key means no receipt scanning, and the form still
  // works by hand.
  if (!client) throw new ApiError(503, "Receipt scanning isn't available right now");

  const dataUri = `data:${mimeType};base64,${imageBuffer.toString("base64")}`;

  try {
    const response = await client.chat({
      model: MODEL,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: PROMPT },
            // "high" rather than the default "auto": a tilted or crumpled receipt is
            // where small print gets lost when the image is downscaled.
            { type: "image_url", imageUrl: { url: dataUri, detail: "high" } },
          ],
        },
      ],
    });
    return sanitizeResult(extractJson(textFromContent(response.message?.content)));
  } catch (err) {
    console.error("Cohere receipt extraction failed:", err.message);
    return null;
  }
}

module.exports = { extractReceipt };
