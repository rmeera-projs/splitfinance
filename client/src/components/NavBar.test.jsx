import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import NavBar from "./NavBar";
import { useAuth } from "../context/AuthContext";
import api from "../api/client";

vi.mock("../context/AuthContext", () => ({
  useAuth: vi.fn(),
}));
vi.mock("../api/client", () => ({ default: { get: vi.fn() } }));

function renderNavBar() {
  return render(
    <MemoryRouter>
      <NavBar />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: { friends: [], incoming: [], outgoing: [] } });
});

describe("NavBar", () => {
  test("shows the user's name, with the menu closed by default", () => {
    useAuth.mockReturnValue({ user: { name: "Alice" }, logout: vi.fn() });

    renderNavBar();

    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Account" })).not.toBeInTheDocument();
  });

  test("opens the menu to reveal Account and Log out", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ user: { name: "Alice" }, logout: vi.fn() });

    renderNavBar();
    await user.click(screen.getByText("Alice"));

    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/account");
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
  });

  test("calls logout when clicked", async () => {
    const user = userEvent.setup();
    const logout = vi.fn();
    useAuth.mockReturnValue({ user: { name: "Alice" }, logout });

    renderNavBar();
    await user.click(screen.getByText("Alice"));
    await user.click(screen.getByRole("button", { name: "Log out" }));

    expect(logout).toHaveBeenCalled();
  });

  test("closes the menu after choosing Account", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ user: { name: "Alice" }, logout: vi.fn() });

    renderNavBar();
    await user.click(screen.getByText("Alice"));
    await user.click(screen.getByRole("link", { name: "Account" }));

    expect(screen.queryByRole("link", { name: "Account" })).not.toBeInTheDocument();
  });

  test("hides the Admin link for a non-admin user", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ user: { name: "Alice", isAdmin: false }, logout: vi.fn() });

    renderNavBar();
    await user.click(screen.getByText("Alice"));

    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });

  test("shows the Admin link for an admin user", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ user: { name: "Alice", isAdmin: true }, logout: vi.fn() });

    renderNavBar();
    await user.click(screen.getByText("Alice"));

    expect(screen.getByRole("link", { name: "Admin" })).toHaveAttribute("href", "/admin");
  });
});

describe("NavBar - Friends link", () => {
  test("counts the friend requests waiting on you", async () => {
    useAuth.mockReturnValue({ user: { name: "Alice" }, logout: vi.fn() });
    api.get.mockResolvedValue({
      data: { friends: [], outgoing: [], incoming: [{ friendshipId: 1, user: { id: 2, name: "Bob", username: "b" } }] },
    });
    renderNavBar();

    expect(screen.getByRole("link", { name: /Friends/ })).toHaveAttribute("href", "/friends");
    expect(await screen.findByLabelText("1 friend request")).toHaveTextContent("1");
  });

  test("no badge when nothing is waiting", async () => {
    useAuth.mockReturnValue({ user: { name: "Alice" }, logout: vi.fn() });
    renderNavBar();
    await screen.findByRole("link", { name: "Friends" });
    expect(screen.queryByLabelText(/friend request/)).not.toBeInTheDocument();
  });

  test("a demo account has no Friends link, and nothing is fetched", () => {
    useAuth.mockReturnValue({ user: { name: "Demo User", isDemo: true }, logout: vi.fn() });
    renderNavBar();
    expect(screen.queryByRole("link", { name: /Friends/ })).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe("NavBar - main links", () => {
  test("links to groups and balances, for demo accounts too", () => {
    useAuth.mockReturnValue({ user: { name: "Demo User", isDemo: true }, logout: vi.fn() });
    renderNavBar();
    expect(screen.getByRole("link", { name: "Groups" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Balances" })).toHaveAttribute("href", "/balances");
  });
});
