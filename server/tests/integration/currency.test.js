const request = require("supertest");
const app = require("../../src/app");
const prisma = require("../../src/config/prisma");
const { resetBackoff } = require("../../src/services/exchangeRateService");
const { signUp, createGroup } = require("./helpers");

// Real columns, a real CHECK constraint and a real rates table. Only the
// outside rates service is faked.
describe("expenses in another currency, against a real database", () => {
  const original = { amount: 6000, currency: "EUR", rateMicros: 1069000 };

  async function groupWithEuroExpense() {
    const alice = await signUp({ name: "Alice" });
    const bob = await signUp({ name: "Bob" });
    const carol = await signUp({ name: "Carol" });
    const group = await createGroup(alice, { memberIdentifiers: [bob.username, carol.username] });
    const splits = [alice, bob, carol].map((u) => ({ userId: u.id, amountOwed: 2138 }));
    const body = { paidBy: alice.id, amount: 6414, description: "Tapas", splits };
    const res = await request(app).post("/api/expenses").set(alice.auth).send({ groupId: group.id, ...body, original });
    expect(res.status).toBe(201);
    return { alice, bob, group, body, expense: res.body };
  }

  test("everyone sees the original, and balances are in dollars", async () => {
    const { bob, group } = await groupWithEuroExpense();

    const { body } = await request(app).get(`/api/groups/${group.id}`).set(bob.auth);

    expect(body.expenses[0]).toMatchObject({
      amount: 6414,
      originalAmount: 6000,
      originalCurrency: "EUR",
      exchangeRateMicros: 1069000,
    });
    expect(body.balances.map((b) => b.amount)).toEqual([2138, 2138]);
  });

  test("saving an expense without an original clears the old one", async () => {
    const { alice, body, expense } = await groupWithEuroExpense();

    const res = await request(app).patch(`/api/expenses/${expense.id}`).set(alice.auth).send(body);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ originalAmount: null, originalCurrency: null, exchangeRateMicros: null });
  });

  test("the database refuses half an original", async () => {
    const { expense } = await groupWithEuroExpense();
    await expect(
      prisma.expense.update({ where: { id: expense.id }, data: { exchangeRateMicros: null } })
    ).rejects.toThrow(/expenses_original_all_or_none/);
  });

  test("rates are saved, and still served when the service is down", async () => {
    const alice = await signUp();
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: async () => [{ date: "2026-12-28", base: "CAD", quote: "EUR", rate: 0.93543 }],
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    resetBackoff();

    try {
      const eur = { currency: "EUR", rateMicros: 1069027, date: "2026-12-28" };
      const first = await request(app).get("/api/rates").set(alice.auth);
      expect(first.body).toEqual({ base: "CAD", rates: [eur] });

      await prisma.exchangeRate.updateMany({ data: { fetchedAt: new Date(0) } });
      fetchMock.mockRejectedValue(new Error("down"));
      const later = await request(app).get("/api/rates").set(alice.auth);
      expect(later.status).toBe(200);
      expect(later.body.rates).toEqual([eur]);
    } finally {
      jest.restoreAllMocks();
      resetBackoff();
    }
  });

  test("rates need a signed-in user", async () => {
    expect((await request(app).get("/api/rates")).status).toBe(401);
  });
});
