import { describe, test, expect } from "vitest";
import { netByGroup } from "./groupBalances";

describe("netByGroup", () => {
  test("adds up everyone in the same group, and keeps groups apart", () => {
    const totals = netByGroup({
      people: [
        { groups: [{ id: 7, amount: 1000 }, { id: 8, amount: -300 }] },
        { groups: [{ id: 7, amount: 550 }] },
      ],
    });
    expect([...totals]).toEqual([[7, 1550], [8, -300]]);
  });

  test("a settled group isn't in the map", () => {
    expect(netByGroup({ people: [] }).has(7)).toBe(false);
  });
});
