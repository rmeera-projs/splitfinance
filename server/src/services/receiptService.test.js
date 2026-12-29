delete process.env.COHERE_API_KEY;

const { extractReceipt } = require("./receiptService");

const IMAGE = Buffer.from("fake-image-bytes");

function clientReturning(text) {
  return { chat: jest.fn().mockResolvedValue({ message: { content: [{ type: "text", text }] } }) };
}

describe("extractReceipt", () => {
  test("converts the model's dollar total to integer cents", async () => {
    const client = clientReturning('{"merchant": "Olive Garden", "total": 60.5}');

    expect(await extractReceipt(IMAGE, "image/jpeg", { client })).toEqual({ merchant: "Olive Garden", total: 6050, currency: null, items: [] });
  });

  test("sends the image as a data URI with the mime type detected from its bytes", async () => {
    const client = clientReturning('{"merchant": null, "total": 10}');

    await extractReceipt(IMAGE, "image/png", { client });

    const content = client.chat.mock.calls[0][0].messages[0].content;
    expect(content[1]).toEqual({
      type: "image_url",
      imageUrl: { url: `data:image/png;base64,${IMAGE.toString("base64")}`, detail: "high" },
    });
  });

  test("passes on the receipt's currency, ignoring anything that isn't a code", async () => {
    const read = async (currency) =>
      (await extractReceipt(IMAGE, "image/jpeg", { client: clientReturning(JSON.stringify({ total: 10, currency })) })).currency;

    expect(await read("eur")).toBe("EUR");
    expect(await read("€")).toBeNull();
    expect(await read(5)).toBeNull();
  });

  test("tolerates a markdown fence around the JSON", async () => {
    const client = clientReturning('```json\n{"merchant": "Cafe", "total": 4}\n```');
    expect(await extractReceipt(IMAGE, "image/jpeg", { client })).toEqual({ merchant: "Cafe", total: 400, currency: null, items: [] });
  });

  test.each([
    ["a null total", '{"merchant": "X", "total": null}'],
    ["a zero total", '{"merchant": "X", "total": 0}'],
    ["a negative total", '{"merchant": "X", "total": -5}'],
    ["a non-numeric total", '{"merchant": "X", "total": "lots"}'],
    ["no JSON at all", "I cannot read this image"],
  ])("returns null for %s", async (_label, reply) => {
    expect(await extractReceipt(IMAGE, "image/jpeg", { client: clientReturning(reply) })).toBeNull();
  });

  test("keeps the total when the merchant is unreadable", async () => {
    const client = clientReturning('{"merchant": "  ", "total": 12}');
    expect(await extractReceipt(IMAGE, "image/jpeg", { client })).toEqual({ merchant: null, total: 1200, currency: null, items: [] });
  });

  test("returns null rather than throwing when the API call fails", async () => {
    const client = { chat: jest.fn().mockRejectedValue(new Error("boom")) };
    jest.spyOn(console, "error").mockImplementation(() => {});

    expect(await extractReceipt(IMAGE, "image/jpeg", { client })).toBeNull();
  });

  test("throws a 503 when no Cohere client is configured", async () => {
    await expect(extractReceipt(IMAGE, "image/jpeg")).rejects.toMatchObject({ status: 503 });
  });
});

describe("extractReceipt - line items", () => {
  test("converts each item's dollar price to cents", async () => {
    const client = clientReturning(
      '{"merchant": "Bistro", "total": 45, "lines": [{"description": "Burger", "amount": 12.5}, {"description": "Salad", "amount": 9}]}'
    );

    const result = await extractReceipt(IMAGE, "image/jpeg", { client });

    expect(result.items).toEqual([
      { description: "Burger", amount: 1250 },
      { description: "Salad", amount: 900 },
    ]);
  });

  test("drops unusable items but keeps the total and the good items", async () => {
    const client = clientReturning(
      JSON.stringify({
        merchant: "Bistro",
        total: 40,
        lines: [
          { description: "Good", amount: 10 },
          { description: "Free", amount: 0 },
          { description: "Negative", amount: -3 },
          { description: "Text price", amount: "lots" },
          { description: "Phone number", amount: 5551234 },
          null,
          "not an object",
        ],
      })
    );

    const result = await extractReceipt(IMAGE, "image/jpeg", { client });

    expect(result.total).toBe(4000);
    expect(result.items).toEqual([{ description: "Good", amount: 1000 }]);
  });

  test("labels an item with no description", async () => {
    const client = clientReturning('{"merchant": null, "total": 20, "lines": [{"amount": 5}]}');

    expect((await extractReceipt(IMAGE, "image/jpeg", { client })).items).toEqual([{ description: "Item", amount: 500 }]);
  });

  test("treats a missing or malformed lines field as an empty list", async () => {
    for (const items of ['"lines": "nope"', '"lines": {"a": 1}', '"other": 1']) {
      const client = clientReturning(`{"merchant": "X", "total": 10, ${items}}`);
      expect((await extractReceipt(IMAGE, "image/jpeg", { client })).items).toEqual([]);
    }
  });

  test("caps how many items one response can return", async () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ description: `Item ${i}`, amount: 1 }));
    const client = clientReturning(JSON.stringify({ merchant: "X", total: 500, lines: many }));

    expect((await extractReceipt(IMAGE, "image/jpeg", { client })).items).toHaveLength(60);
  });
});

// The replies here are what the real model gave for made-up receipts.
describe("extractReceipt - discounts and other minus lines", () => {
  async function itemsFrom(total, lines) {
    const reply = JSON.stringify({ total, lines: lines.map(([description, amount]) => ({ description, amount })) });
    return (await extractReceipt(IMAGE, "image/jpeg", { client: clientReturning(reply) })).items;
  }

  test("money off comes off the item printed above it", async () => {
    const items = await itemsFrom(27.66, [
      ["CHICKEN BREAST", 14.99],
      ["MEMBER PRICE", -3],
      ["OLIVE OIL 1L", 12.99],
      ["SAVINGS", 4], // printed "4.00-", and the minus was missed
      ["BREAD", 3.49],
      ["SUBTOTAL", 26.36],
      ["HST", 1.3],
      ["TOTAL", 27.66],
      ["YOU SAVED", 7],
    ]);

    expect(items).toEqual([
      { description: "CHICKEN BREAST", amount: 1199, discount: 300 },
      { description: "OLIVE OIL 1L", amount: 899, discount: 400 },
      { description: "BREAD", amount: 349 },
    ]);
  });

  test("an item that cost more than the discounted bill isn't lost", async () => {
    const items = await itemsFrom(40.68, [
      ["Ribeye Steak", 48],
      ["Lemonade", 24],
      ["Subtotal", 72],
      ["Promo 50% OFF", -36],
      ["TOTAL", 40.68],
    ]);
    expect(items).toEqual([
      { description: "Ribeye Steak", amount: 4800 },
      { description: "Lemonade", amount: 2400 },
    ]);
  });

  test("a return, or more off than the item cost, isn't taken off the item above", async () => {
    const items = await itemsFrom(50, [
      ["PAINT ROLLER", 15.99],
      ["RETURN - TAPE", -8.99],
      ["DRILL BITS", 39.99],
      ["COUPON", -60],
    ]);
    expect(items).toEqual([
      { description: "PAINT ROLLER", amount: 1599 },
      { description: "DRILL BITS", amount: 3999 },
    ]);
  });

  test("two discounts add up, and an item that ends up free is left out", async () => {
    const items = await itemsFrom(20, [
      ["SHAMPOO", 12],
      ["SALE", -2],
      ["2ND 50% OFF", -5],
      ["FREE SAMPLE", 3],
      ["COUPON", -3],
    ]);
    expect(items).toEqual([{ description: "SHAMPOO", amount: 500, discount: 700 }]);
  });

  test("tax and tip lines aren't items even with no subtotal, but similar names are", async () => {
    const items = await itemsFrom(60, [
      ["Total Cereal", 6],
      ["Coupon book", 20],
      ["Tax guide 2026", 15],
      ["HST 13%", 5.33],
      ["Tip", 8],
      ["TOTAL CAD", 60],
      ["CASH", 60],
    ]);
    expect(items.map((item) => item.description)).toEqual(["Total Cereal", "Coupon book", "Tax guide 2026"]);
  });
});
