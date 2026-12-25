import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import DashboardPage from "./DashboardPage";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";

vi.mock("../api/client", () => ({
  default: { get: vi.fn(), post: vi.fn() },
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: vi.fn(),
}));

function renderDashboard() {
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>
  );
}

const member = (id, name) => ({ user: { id, name, username: name.toLowerCase() } });
const NO_BALANCES = { totalOwedToYou: 0, totalYouOwe: 0, people: [] };

// Dispatches api.get by URL - the dashboard fetches /groups, /insights and
// /users/me/balances on mount (and re-fetches /groups after creating a
// group), so a single mockResolvedValue would answer every endpoint with the
// same shape. `balances` may be an Error to simulate that request failing.
function mockApiGet({ groups, insightItems = [], balances = NO_BALANCES, friends = [] }) {
  api.get.mockImplementation((url) => {
    if (url === "/friends") {
      return Promise.resolve({ data: { friends, incoming: [], outgoing: [] } });
    }
    if (url === "/insights") {
      return Promise.resolve({ data: { items: insightItems } });
    }
    if (url === "/users/me/balances") {
      return balances instanceof Error ? Promise.reject(balances) : Promise.resolve({ data: balances });
    }
    return Promise.resolve({ data: groups });
  });
}

function callsTo(url) {
  return api.get.mock.calls.filter(([u]) => u === url).length;
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.mockReturnValue({ user: { id: 1, name: "Alice" }, logout: vi.fn() });
});

describe("DashboardPage", () => {
  test("lists the user's groups, with a Finalized badge on finalized ones", async () => {
    mockApiGet({
      groups: [
        { id: 1, name: "Roommates", isFinalized: false, members: [member(1, "Alice"), member(2, "Bob")] },
        { id: 2, name: "Ski Trip", isFinalized: true, members: [member(1, "Alice")] },
      ],
    });

    renderDashboard();

    expect(await screen.findByText("Roommates")).toBeInTheDocument();
    expect(screen.getByText("Ski Trip")).toBeInTheDocument();
    expect(screen.getByText("Finalized")).toBeInTheDocument();
    expect(screen.getByText("2 members")).toBeInTheDocument();
  });

  test("shows an empty state when there are no groups", async () => {
    mockApiGet({ groups: [] });

    renderDashboard();

    expect(await screen.findByText(/no groups yet/i)).toBeInTheDocument();
  });

  // Spending, the per-person breakdown and the assistant moved to the
  // Balances page; home stays a glance.
  test("leaves spending and the assistant to the Balances page", async () => {
    mockApiGet({ groups: [] });

    renderDashboard();
    await screen.findByText(/no groups yet/i);

    expect(api.get).not.toHaveBeenCalledWith("/insights");
    expect(screen.queryByLabelText("Ask the assistant")).not.toBeInTheDocument();
  });

  test("creates a group with invited emails/usernames and refreshes the list", async () => {
    const user = userEvent.setup();
    mockApiGet({ groups: [] });
    api.post.mockResolvedValue({ data: { id: 3, unmatchedIdentifiers: [] } });

    renderDashboard();
    await screen.findByText(/no groups yet/i);

    await user.type(screen.getByPlaceholderText("New group name"), "Cabin Weekend");
    await user.type(
      screen.getByPlaceholderText(/invite by email/i),
      "bob@example.com, carol123"
    );
    await user.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/groups", {
        name: "Cabin Weekend",
        memberIdentifiers: ["bob@example.com", "carol123"],
      })
    );
    // Once on mount, once more after creating.
    await waitFor(() => expect(callsTo("/groups")).toBe(2));
  });

  test("surfaces unmatched invite identifiers as an error instead of silently dropping them", async () => {
    const user = userEvent.setup();
    mockApiGet({ groups: [] });
    api.post.mockResolvedValue({ data: { id: 3, unmatchedIdentifiers: ["nobody@example.com"] } });

    renderDashboard();
    await screen.findByText(/no groups yet/i);

    await user.type(screen.getByPlaceholderText("New group name"), "Cabin Weekend");
    await user.click(screen.getByRole("button", { name: "Create" }));

    expect(await screen.findByText(/nobody@example.com/)).toBeInTheDocument();
  });
});

describe("DashboardPage - balances", () => {
  test("shows only the two totals, with a link to the detail", async () => {
    mockApiGet({
      groups: [],
      balances: {
        totalOwedToYou: 2500,
        totalYouOwe: 1050,
        people: [{ user: { id: 2, name: "Bob", username: "bob" }, net: 1450, groups: [{ id: 7, name: "Trip", amount: 1450 }] }],
      },
    });

    renderDashboard();

    expect(await screen.findByText("$25.00")).toBeInTheDocument();
    expect(screen.getByText("$10.50")).toBeInTheDocument();
    expect(screen.queryByText("Bob")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /See balances & spending/ })).toHaveAttribute("href", "/balances");
  });

  test("each group's card says where you stand in it", async () => {
    const group = (id, name) => ({ id, name, isFinalized: false, members: [member(1, "Alice"), member(2, "Bob")] });
    mockApiGet({
      groups: [group(7, "Trip"), group(8, "Flat"), group(9, "Lunch")],
      balances: {
        totalOwedToYou: 1450,
        totalYouOwe: 0,
        people: [
          {
            user: { id: 2, name: "Bob", username: "bob" },
            net: 1450,
            groups: [{ id: 7, name: "Trip", amount: 2500 }, { id: 8, name: "Flat", amount: -1050 }],
          },
        ],
      },
    });

    renderDashboard();

    expect(await screen.findByRole("link", { name: /Trip.*You're owed \$25\.00/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Flat.*You owe \$10\.50/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Lunch.*Settled up/ })).toBeInTheDocument();
  });

  test("says so when everything is settled", async () => {
    mockApiGet({ groups: [] });

    renderDashboard();

    expect(await screen.findByText(/all settled up/i)).toBeInTheDocument();
  });

  // A failed request must not render as "all settled up" - that would be a
  // confident, wrong answer to the one question this panel exists for.
  test("shows nothing, rather than a false all-clear, when the request fails", async () => {
    mockApiGet({
      groups: [{ id: 7, name: "Trip", isFinalized: false, members: [member(1, "Alice")] }],
      balances: new Error("network down"),
    });

    renderDashboard();
    await screen.findByText("Trip");

    expect(screen.queryByText("You owe")).not.toBeInTheDocument();
    expect(screen.queryByText(/settled up/i)).not.toBeInTheDocument();
  });
});

describe("DashboardPage - adding friends to a new group", () => {
  const FRIENDS = [
    { friendshipId: 1, user: { id: 2, name: "Bob", username: "bob2" } },
    { friendshipId: 2, user: { id: 3, name: "Cat", username: "cat3" } },
  ];

  test("picked friends are sent by username, alongside anything typed", async () => {
    const user = userEvent.setup();
    mockApiGet({ groups: [], friends: FRIENDS });
    api.post.mockResolvedValue({ data: { id: 3, unmatchedIdentifiers: [] } });
    renderDashboard();

    await user.type(screen.getByPlaceholderText("New group name"), "Cabin");
    await user.type(screen.getByPlaceholderText(/invite by email/i), "dee@example.com");
    await user.click(await screen.findByRole("button", { name: /Bob/ }));
    expect(screen.getByRole("button", { name: /Bob/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/groups", { name: "Cabin", memberIdentifiers: ["dee@example.com", "bob2"] })
    );
    // And the picks reset for the next group.
    await waitFor(() => expect(screen.getByRole("button", { name: /Bob/ })).toHaveAttribute("aria-pressed", "false"));
  });

  test("picking a friend twice un-picks them", async () => {
    const user = userEvent.setup();
    mockApiGet({ groups: [], friends: FRIENDS });
    renderDashboard();

    const cat = await screen.findByRole("button", { name: /Cat/ });
    await user.click(cat);
    await user.click(cat);

    expect(cat).toHaveAttribute("aria-pressed", "false");
  });

  test("with no friends, there's nothing extra on the form", async () => {
    mockApiGet({ groups: [] });
    renderDashboard();
    await screen.findByText(/no groups yet/i);
    expect(screen.queryByText("Add friends")).not.toBeInTheDocument();
  });
});

