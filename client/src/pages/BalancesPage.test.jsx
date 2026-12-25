import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BalancesPage from "./BalancesPage";
import api from "../api/client";

vi.mock("../api/client", () => ({
  default: { get: vi.fn(), post: vi.fn() },
}));

function renderPage() {
  return render(
    <MemoryRouter>
      <BalancesPage />
    </MemoryRouter>
  );
}

// `balances` may be an Error to simulate that request failing.
function mockApiGet({ balances, insightItems = [] }) {
  api.get.mockImplementation((url) => {
    if (url === "/insights") return Promise.resolve({ data: { items: insightItems } });
    if (url === "/users/me/balances") {
      return balances instanceof Error ? Promise.reject(balances) : Promise.resolve({ data: balances });
    }
    return Promise.reject(new Error(`unexpected ${url}`));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("BalancesPage", () => {
  test("shows the totals and each person, with the group to settle in", async () => {
    mockApiGet({
      balances: {
        totalOwedToYou: 2500,
        totalYouOwe: 0,
        people: [{ user: { id: 2, name: "Bob", username: "bob" }, net: 2500, groups: [{ id: 7, name: "Trip", amount: 2500 }] }],
      },
    });

    renderPage();

    expect(await screen.findByText("Bob")).toBeInTheDocument();
    expect(screen.getByText(/owes you \$25\.00/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Trip" })).toHaveAttribute("href", "/groups/7");
  });

  test("shows the spending breakdown fetched from /insights", async () => {
    mockApiGet({
      balances: { totalOwedToYou: 0, totalYouOwe: 0, people: [] },
      insightItems: [
        { amount: 12, category: "Food & Drink", date: "2026-01-05", groupId: 1, groupName: "Roommates" },
      ],
    });

    renderPage();

    expect(await screen.findByText("Roommates")).toBeInTheDocument();
    expect(screen.getByText("Food & Drink")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your spending" })).toBeInTheDocument();
  });

  test("has the assistant alongside", async () => {
    mockApiGet({ balances: { totalOwedToYou: 0, totalYouOwe: 0, people: [] } });

    renderPage();

    expect(await screen.findByText(/all settled up/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Ask the assistant")).toBeInTheDocument();
  });

  // A failed request must not read as "all settled up" - a confident, wrong
  // answer to the one question this page exists for.
  test("says it couldn't load, rather than a false all-clear, when the request fails", async () => {
    mockApiGet({ balances: new Error("network down") });

    renderPage();

    expect(await screen.findByText(/couldn't load your balances/i)).toBeInTheDocument();
    expect(screen.queryByText(/settled up/i)).not.toBeInTheDocument();
  });
});
