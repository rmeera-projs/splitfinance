import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import FriendLinkPage from "./FriendLinkPage";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";

vi.mock("../api/client", () => ({ default: { post: vi.fn() } }));
vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));

const TOKEN = "k3Fq9xZ0aBcDeFgHiJkLmNoPqRsTuVwXyZ012345678";

function renderPage() {
  return render(
    <MemoryRouter initialEntries={[`/friend/${TOKEN}`]}>
      <Routes>
        <Route path="/friend/:token" element={<FriendLinkPage />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockImplementation((url) =>
    url === "/friends/links/preview"
      ? Promise.resolve({ data: { name: "Priya", username: "priya" } })
      : Promise.resolve({ data: { status: "requested" } })
  );
});

describe("FriendLinkPage", () => {
  test("shows whose link it is", async () => {
    useAuth.mockReturnValue({ user: null, loading: false });
    renderPage();

    expect(await screen.findByRole("heading", { name: "Add Priya as a friend" })).toBeInTheDocument();
    expect(screen.getByText("@priya")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/friends/links/preview", { token: TOKEN });
  });

  test("signed out: sign up or log in, each coming back to this link", async () => {
    useAuth.mockReturnValue({ user: null, loading: false });
    renderPage();

    const back = `?next=${encodeURIComponent(`/friend/${TOKEN}`)}`;
    expect(await screen.findByRole("link", { name: "Sign up to add Priya" })).toHaveAttribute("href", `/signup${back}`);
    expect(screen.getByRole("link", { name: "I already have an account" })).toHaveAttribute("href", `/login${back}`);
  });

  test("signed in: sends a request, and says they still have to accept", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ user: { id: 2, name: "Bob" }, loading: false });
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Send friend request" }));

    expect(api.post).toHaveBeenCalledWith("/friends/links/request", { token: TOKEN }, { skipAuthRedirect: true });
    expect(await screen.findByText(/once Priya accepts/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send friend request" })).not.toBeInTheDocument();
  });

  test("if they'd already asked you, you're friends straight away", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ user: { id: 2, name: "Bob" }, loading: false });
    api.post.mockImplementation((url) =>
      url === "/friends/links/preview"
        ? Promise.resolve({ data: { name: "Priya", username: "priya" } })
        : Promise.resolve({ data: { status: "friends" } })
    );
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Send friend request" }));

    expect(await screen.findByText("You and Priya are friends.")).toBeInTheDocument();
  });

  test("a link that no longer works says why", async () => {
    useAuth.mockReturnValue({ user: null, loading: false });
    api.post.mockRejectedValue({ response: { data: { error: "This friend link has expired. Ask for a new one." } } });
    renderPage();

    expect(await screen.findByText(/has expired/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to SplitFinance" })).toBeInTheDocument();
  });

  test("a refused request shows the reason", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ user: { id: 2, name: "Bob" }, loading: false });
    api.post.mockImplementation((url) =>
      url === "/friends/links/preview"
        ? Promise.resolve({ data: { name: "Priya", username: "priya" } })
        : Promise.reject({ response: { data: { error: "This is your own friend link" } } })
    );
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Send friend request" }));

    expect(await screen.findByText("This is your own friend link")).toBeInTheDocument();
  });
});
