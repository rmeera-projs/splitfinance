const { getRates } = require("../services/exchangeRateService");
const { BASE_CURRENCY } = require("../utils/currencies");

async function listRates(req, res, next) {
  try {
    res.json({ base: BASE_CURRENCY, rates: await getRates() });
  } catch (err) {
    next(err);
  }
}

module.exports = { listRates };
