jest.mock("../config/prisma", () => ({
  exchangeRate: { findMany: jest.fn(), upsert: jest.fn((args) => args) },
  $transaction: jest.fn(async (ops) => ops),
}));

const prisma = require("../config/prisma");
const { getRates, parseRates, resetBackoff } = require("./exchangeRateService");

const HOUR = 60 * 60 * 1000;
const savedRate = (ageMs) => ({
  currency: "EUR",
  rateMicros: 1050000,
  rateDate: "2026-12-01",
  fetchedAt: new Date(Date.now() - ageMs),
});
const ROWS = [{ date: "2026-12-28", base: "USD", quote: "EUR", rate: 0.93543 }];
const respond = (body, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => body });

let fetchMock;
beforeEach(() => {
  jest.clearAllMocks();
  resetBackoff();
  fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(respond(ROWS));
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("parseRates", () => {
  test("turns units per dollar into millionths of a dollar per unit", () => {
    expect(parseRates(ROWS)).toEqual([{ currency: "EUR", rateMicros: 1069027, rateDate: "2026-12-28" }]);
  });

  test("drops anything malformed, unlisted or in the wrong base", () => {
    const good = ROWS[0];
    expect(
      parseRates([
        null,
        { ...good, rate: 0 },
        { ...good, rate: -1 },
        { ...good, rate: "0.9" },
        { ...good, date: "soon" },
        { ...good, base: "EUR" },
        { ...good, quote: "JPY" },
      ])
    ).toEqual([]);
    expect(parseRates({ message: "down" })).toEqual([]);
  });
});

describe("getRates", () => {
  test("uses saved rates without a request while they're fresh", async () => {
    prisma.exchangeRate.findMany.mockResolvedValue([savedRate(HOUR)]);

    expect(await getRates()).toEqual([{ currency: "EUR", rateMicros: 1050000, date: "2026-12-01" }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("fetches and saves new ones once they're stale, sending only currency codes", async () => {
    prisma.exchangeRate.findMany.mockResolvedValue([savedRate(13 * HOUR)]);

    await getRates();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.frankfurter.dev/v2/rates?base=USD&quotes=EUR,GBP,CAD,AUD,CHF,MXN,INR"
    );
    expect(prisma.exchangeRate.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { currency: "EUR" },
        update: expect.objectContaining({ rateMicros: 1069027, rateDate: "2026-12-28" }),
      })
    );
  });

  test.each([
    ["is unreachable", () => fetchMock.mockRejectedValue(new Error("timeout"))],
    ["returns an error", () => fetchMock.mockResolvedValue(respond({}, false))],
    ["returns nonsense", () => fetchMock.mockResolvedValue(respond([]))],
  ])("falls back to the last saved rates when the service %s", async (_, breakIt) => {
    breakIt();
    prisma.exchangeRate.findMany.mockResolvedValue([savedRate(72 * HOUR)]);

    expect(await getRates()).toEqual([{ currency: "EUR", rateMicros: 1050000, date: "2026-12-01" }]);
    expect(prisma.exchangeRate.upsert).not.toHaveBeenCalled();
  });

  test("waits before trying a failing service again", async () => {
    fetchMock.mockRejectedValue(new Error("down"));
    prisma.exchangeRate.findMany.mockResolvedValue([]);

    expect(await getRates()).toEqual([]);
    expect(await getRates()).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("people asking at the same moment share one request", async () => {
    prisma.exchangeRate.findMany.mockResolvedValue([]);
    await Promise.all([getRates(), getRates(), getRates()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
