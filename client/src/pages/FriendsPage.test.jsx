import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import FriendsPage from "./FriendsPage";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";

vi.mock("../api/client", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));

const person = (id, name) => ({ id, name, username: name.toLowerCase() });

function mockFriends(data) {
  api.get.mockResolvedValue({ data: { friends: [], incoming: [], outgoing: [], ...data } });
}

function renderPage() {
  return render(
    <MemoryRouter>
      <FriendsPage />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.mockReturnValue({ user: { id: 1, name: "Alice" } });
  api.post.mockResolvedValue({ data: {} });
  api.delete.mockResolvedValue({});
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

describe("FriendsPage", () => {
  test("a request waiting on you can be accepted", async () => {
    const user = userEvent.setup();
    mockFriends({ incoming: [{ friendshipId: 4, user: person(2, "Bob") }] });
    renderPage();

    expect(await screen.findByRole("heading", { name: "Friend requests" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Accept" }));

    expect(api.post).toHaveBeenCalledWith("/friends/requests/4/accept");
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2)); // refreshed after
  });

  test("declining, cancelling and removing all go through the same delete", async () => {
    const user = userEvent.setup();
    mockFriends({
      incoming: [{ friendshipId: 4, user: person(2, "Bob") }],
      friends: [{ friendshipId: 5, user: person(3, "Cat") }],
      outgoing: [{ friendshipId: 6, user: person(4, "Dan") }],
    });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Decline" }));
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Cancel request" }));

    expect(api.delete.mock.calls.map(([url]) => url)).toEqual(["/friends/4", "/friends/5", "/friends/6"]);
  });

  test("removing a friend asks first", async () => {
    const user = userEvent.setup();
    window.confirm.mockReturnValue(false);
    mockFriends({ friends: [{ friendshipId: 5, user: person(3, "Cat") }] });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Remove" }));

    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/Remove Cat/));
    expect(api.delete).not.toHaveBeenCalled();
  });

  test("with nobody yet, it says how to add people", async () => {
    mockFriends({});
    renderPage();
    expect(await screen.findByText(/No friends yet/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Friend requests" })).not.toBeInTheDocument();
  });

  test("shows the server's reason when an action fails", async () => {
    const user = userEvent.setup();
    mockFriends({ incoming: [{ friendshipId: 4, user: person(2, "Bob") }] });
    api.post.mockRejectedValue({ response: { data: { error: "Friend request not found" } } });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Accept" }));

    expect(await screen.findByText("Friend request not found")).toBeInTheDocument();
  });

  test("a demo account is told friends aren't available, and nothing is fetched", () => {
    useAuth.mockReturnValue({ user: { id: 1, name: "Demo User", isDemo: true } });
    renderPage();

    expect(screen.getByText(/Demo accounts can't add friends/)).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });

  test("your friend link can be created there", async () => {
    const user = userEvent.setup();
    mockFriends({});
    api.post.mockResolvedValue({ data: { url: "https://splitfinance.org/friend/abc", expiresAt: "2027-01-01" } });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Create link" }));

    expect(api.post).toHaveBeenCalledWith("/friends/links");
    expect(await screen.findByLabelText("Friend link")).toHaveValue("https://splitfinance.org/friend/abc");
  });

  test("turning friend links off asks first", async () => {
    const user = userEvent.setup();
    mockFriends({});
    api.delete.mockResolvedValue({ data: { revoked: 1 } });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Turn off my friend links" }));

    expect(window.confirm).toHaveBeenCalled();
    expect(api.delete).toHaveBeenCalledWith("/friends/links");
    expect(await screen.findByText("Your friend links are turned off.")).toBeInTheDocument();
  });
});
