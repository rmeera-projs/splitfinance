const prisma = require("../config/prisma");
const { BASE_CURRENCY, FOREIGN_CURRENCIES } = require("../utils/currencies");

// Today's exchange rates, for turning what someone paid abroad into
// Canadian dollars.
//
// From Frankfurter (https://frankfurter.dev): free, no key, and all it is ever
// sent is this fixed list of currency codes - nothing about who is asking or
// what they spent. It promises no uptime, so each rate is saved, and the last
// saved ones are used when it can't be reached. The response carries the
// rate's date, so an old one is visibly old.
const RATES_URL = "https://api.frankfurter.dev/v2/rates";
const FRESH_FOR_MS = 12 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 5000;

let inFlight = null;
let lastFailureAt = 0;

// The service answers "units per Canadian dollar"; the app wants dollars per unit, as
// an integer number of millionths. Anything malformed is dropped.
function parseRates(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(
      (row) =>
        row &&
        row.base === BASE_CURRENCY &&
        FOREIGN_CURRENCIES.includes(row.quote) &&
        Number.isFinite(row.rate) &&
        row.rate > 0 &&
        /^\d{4}-\d{2}-\d{2}$/.test(row.date)
    )
    .map((row) => ({ currency: row.quote, rateMicros: Math.round(1e6 / row.rate), rateDate: row.date }))
    .filter((row) => row.rateMicros > 0 && row.rateMicros <= 2147483647);
}

async function refresh() {
  const url = `${RATES_URL}?base=${BASE_CURRENCY}&quotes=${FOREIGN_CURRENCIES.join(",")}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`exchange rates responded ${res.status}`);

  const rates = parseRates(await res.json());
  if (rates.length === 0) throw new Error("exchange rates response had no usable rates");

  const fetchedAt = new Date();
  await prisma.$transaction(
    rates.map(({ currency, ...rate }) =>
      prisma.exchangeRate.upsert({
        where: { currency },
        create: { currency, ...rate, fetchedAt },
        update: { ...rate, fetchedAt },
      })
    )
  );
}

/**
 * @returns {Promise<{currency: string, rateMicros: number, date: string}[]>}
 *   dollars per unit, in millionths. Empty (never an error) when there is
 *   nothing fetched and nothing saved: the person can still type the dollar
 *   amount themselves.
 */
async function getRates() {
  const saved = () => prisma.exchangeRate.findMany({ orderBy: { currency: "asc" } });

  let rates = await saved();
  const newest = Math.max(0, ...rates.map((r) => r.fetchedAt.getTime()));
  const stale = Date.now() - newest > FRESH_FOR_MS;

  if (stale && Date.now() - lastFailureAt > RETRY_AFTER_MS) {
    // Shared, so a burst of people opening the form makes one request.
    inFlight =
      inFlight ||
      refresh().finally(() => {
        inFlight = null;
      });
    try {
      await inFlight;
      rates = await saved();
    } catch (err) {
      lastFailureAt = Date.now();
      console.error("Couldn't refresh exchange rates, using the last saved ones:", err.message);
    }
  }

  return rates.map((r) => ({ currency: r.currency, rateMicros: r.rateMicros, date: r.rateDate }));
}

// For tests: forget that a fetch failed recently.
function resetBackoff() {
  lastFailureAt = 0;
}

module.exports = { getRates, parseRates, resetBackoff };
