const { parseExpenseText } = require("./expenseParsingService");

// A minimal stand-in for CohereClient - only the `chat` method is used by
// the service, so that's all we need to mock.
function mockClient(chatImpl) {
  return { chat: jest.fn(chatImpl) };
}

const MEMBERS = [
  { id: 1, name: "Alice" },
  { id: 2, name: "Bob" },
  { id: 3, name: "Charlie" },
];
const ALICE_ID = 1;

describe("parseExpenseText", () => {
  test("returns the parsed fields from a clean JSON response", async () => {
    const client = mockClient(async () => ({
      text: '{"description": "Dinner", "amount": 60, "payerId": 2, "splitWithIds": [1, 2, 3]}',
    }));

    const result = await parseExpenseText("Dinner $60, Bob paid, split with everyone", MEMBERS, ALICE_ID, { client });

    expect(result).toEqual({ description: "Dinner", amount: 6000, currency: "CAD", payerId: 2, splitWithIds: null });
  });

  test("includes the member list and marks the current user in the prompt", async () => {
    const client = mockClient(async () => ({ text: '{"description": "Coffee", "amount": 5}' }));

    await parseExpenseText("Coffee $5", MEMBERS, ALICE_ID, { client });

    const [callArgs] = client.chat.mock.calls[0];
    expect(callArgs.message).toContain("id 1: Alice");
    expect(callArgs.message).toContain("current user");
    expect(callArgs.message).toContain("id 2: Bob");
    expect(callArgs.message).toContain("Coffee $5");
  });

  test("strips a markdown code fence around the JSON", async () => {
    const client = mockClient(async () => ({
      text: '```json\n{"description": "Groceries", "amount": 32.5}\n```',
    }));

    const result = await parseExpenseText("Groceries, $32.50", MEMBERS, ALICE_ID, { client });

    expect(result).toEqual({ description: "Groceries", amount: 3250, currency: "CAD", payerId: null, splitWithIds: null });
  });

  test("drops a hallucinated payerId that isn't an actual group member", async () => {
    const client = mockClient(async () => ({
      text: '{"description": "Rent", "amount": 900, "payerId": 999}',
    }));

    const result = await parseExpenseText("Rent $900", MEMBERS, ALICE_ID, { client });

    expect(result.payerId).toBeNull();
  });

  test("filters out hallucinated ids from splitWithIds but keeps the valid ones", async () => {
    const client = mockClient(async () => ({
      text: '{"description": "Pizza", "amount": 20, "splitWithIds": [1, 999, 2]}',
    }));

    const result = await parseExpenseText("Pizza $20 split between me and Bob", MEMBERS, ALICE_ID, { client });

    expect(result.splitWithIds).toEqual([1, 2]);
  });

  // The model lists everyone but Alice, who paid. null means the whole group.
  test.each([
    ["Alice paid $60 for the uber and was split by everyone equally", null],
    ["Uber $60, Alice paid, split equally between everyone", null],
    ["Uber $60, Alice paid, split with everybody", null],
    ["Uber $60, Alice paid, split with everyone except Alice", [2, 3]],
    ["Uber $60, Alice paid, split with everyone else", [2, 3]],
    ["Uber $60, Alice paid, split between Bob and Charlie", [2, 3]],
  ])("who splits it: %s", async (text, expected) => {
    const client = mockClient(async () => ({ text: '{"description": "Uber", "amount": 60, "payerId": 1, "splitWithIds": [2, 3]}' }));
    expect((await parseExpenseText(text, MEMBERS, ALICE_ID, { client })).splitWithIds).toEqual(expected);
  });

  test("falls back to a plain-text guess when the model's amount is missing/invalid", async () => {
    const client = mockClient(async () => ({ text: '{"description": "Something"}' }));

    const result = await parseExpenseText("Something for $25", MEMBERS, ALICE_ID, { client });

    expect(result.amount).toBe(2500);
  });

  test("falls back to a plain-text guess when the response isn't valid JSON", async () => {
    const client = mockClient(async () => ({ text: "Sorry, I can't help with that." }));

    const result = await parseExpenseText("Movie tickets $30", MEMBERS, ALICE_ID, { client });

    expect(result.amount).toBe(3000);
  });

  test("falls back to a plain-text guess when the Cohere call throws", async () => {
    const client = mockClient(async () => {
      throw new Error("Cohere API is down");
    });

    const result = await parseExpenseText("Taxi $18", MEMBERS, ALICE_ID, { client });

    expect(result.amount).toBe(1800);
  });

  test("returns null when there's no amount to find anywhere, even in the fallback", async () => {
    const client = mockClient(async () => ({ text: "not json" }));

    const result = await parseExpenseText("Dinner with friends", MEMBERS, ALICE_ID, { client });

    expect(result).toBeNull();
  });

  test("returns null for empty text without calling the client", async () => {
    const client = mockClient(async () => ({ text: '{"amount": 10}' }));

    const result = await parseExpenseText("   ", MEMBERS, ALICE_ID, { client });

    expect(result).toBeNull();
    expect(client.chat).not.toHaveBeenCalled();
  });

  test("falls back to a heuristic regex parse when no client is available (e.g. missing API key)", async () => {
    const originalKey = process.env.COHERE_API_KEY;
    delete process.env.COHERE_API_KEY;

    try {
      const result = await parseExpenseText("Dinner at Olive Garden $45.50", MEMBERS, ALICE_ID);
      expect(result.amount).toBe(4550);
      expect(result.payerId).toBeNull();
      expect(result.splitWithIds).toBeNull();
    } finally {
      if (originalKey === undefined) delete process.env.COHERE_API_KEY;
      else process.env.COHERE_API_KEY = originalKey;
    }
  });
});

describe("parseExpenseText - currency", () => {
  const parse = (text, reply) => parseExpenseText(text, MEMBERS, ALICE_ID, { client: mockClient(async () => ({ text: reply })) });

  test("uses the currency the model names", async () => {
    expect(await parse("Dinner 60 euro", '{"amount": 60, "currency": "eur"}')).toMatchObject({ amount: 6000, currency: "EUR" });
  });

  test("reads it from the sentence when the model leaves it out", async () => {
    expect((await parse("Dinner €60", '{"amount": 60}')).currency).toBe("EUR");
  });

  test("is null when nobody said, rather than assuming dollars", async () => {
    expect((await parse("Dinner 60", '{"amount": 60, "currency": null}')).currency).toBeNull();
  });

  // Models call any "$" USD, which would convert a Canadian amount.
  test.each([
    ["Dinner $60 split between us", "CAD"],
    ["Dinner 60 split between us", null],
    ["Dinner $60 USD", "USD"],
    ["Dinner 60 american", "USD"],
    ["Dinner US $60", "USD"],
  ])("when the model says USD, %s is %s", async (text, currency) => {
    expect((await parse(text, '{"amount": 60, "currency": "USD"}')).currency).toBe(currency);
  });

  // The client has to be able to refuse it: dropping the code would turn 5000
  // yen into $5000.
  test("passes on a currency the app can't convert", async () => {
    expect((await parse("Ramen ¥5000", '{"amount": 5000, "currency": "JPY"}')).currency).toBe("JPY");
  });

  test.each([
    ["Dinner €60", 6000, "EUR"],
    ["Taxi 18.50 euros", 1850, "EUR"],
    ["Pub £24", 2400, "GBP"],
    ["Museum CHF 30", 3000, "CHF"],
    ["Museum 30 chf", 3000, "CHF"],
    ["Poutine CA$12.50", 1250, "CAD"],
    ["Lunch $45", 4500, "CAD"],
    ["Lunch 45 dollars", 4500, "CAD"],
    ["Lunch US$45", 4500, "USD"],
    ["Lunch $45 USD", 4500, "USD"],
    ["Lunch $45 cad", 4500, "CAD"],
    ["Lunch 45 US dollars", 4500, "USD"],
    ["Ramen ¥5000", 500000, "JPY"],
    ["Movie tickets 30", 3000, null],
    ["20 audiobooks", 2000, null],
  ])("the plain-text guess reads %s", async (text, amount, currency) => {
    expect(await parse(text, "not json")).toMatchObject({ amount, currency });
  });
});
