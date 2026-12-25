import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import JoinPage from "./JoinPage";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";

vi.mock("../api/client", () => ({ default: { post: vi.fn() } }));
vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));

const TOKEN = "k3Fq9xZ0aBcDeFgHiJkLmNoPqRsTuVwXyZ012345678";
const PREVIEW = { groupName: "Ski Trip", invitedBy: "Alice", memberCount: 4, expiresAt: "2027-01-01T00:00:00Z" };

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderJoin() {
  return render(
    <MemoryRouter initialEntries={[`/join/${TOKEN}`]}>
      <Routes>
        <Route path="/join/:token" element={<JoinPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockImplementation((url) =>
    url === "/invites/preview" ? Promise.resolve({ data: PREVIEW }) : Promise.resolve({ data: { groupId: 12 } })
  );
});

describe("JoinPage", () => {
  test("shows which group, who invited, and how many are in it", async () => {
    useAuth.mockReturnValue({ user: null, loading: false });
    renderJoin();

    expect(await screen.findByRole("heading", { name: "Join Ski Trip" })).toBeInTheDocument();
    expect(screen.getByText(/Alice invited you to split expenses with 4 people/)).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/invites/preview", { token: TOKEN });
  });

  test("signed out: offers sign up and log in, each bringing them back to the invite", async () => {
    useAuth.mockReturnValue({ user: null, loading: false });
    renderJoin();

    const back = `?next=${encodeURIComponent(`/join/${TOKEN}`)}`;
    expect(await screen.findByRole("link", { name: "Sign up to join" })).toHaveAttribute("href", `/signup${back}`);
    expect(screen.getByRole("link", { name: "I already have an account" })).toHaveAttribute("href", `/login${back}`);
    expect(screen.queryByRole("button", { name: /Join as/ })).not.toBeInTheDocument();
  });

  test("signed in: joining is a click, and lands on the group", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ user: { id: 2, name: "Bob" }, loading: false });
    renderJoin();

    await user.click(await screen.findByRole("button", { name: "Join as Bob" }));

    expect(api.post).toHaveBeenCalledWith("/invites/accept", { token: TOKEN }, { skipAuthRedirect: true });
    expect(await screen.findByTestId("where")).toHaveTextContent("/groups/12");
  });

  test("never joins without the click", async () => {
    useAuth.mockReturnValue({ user: { id: 2, name: "Bob" }, loading: false });
    renderJoin();

    await screen.findByRole("button", { name: "Join as Bob" });
    expect(api.post).not.toHaveBeenCalledWith("/invites/accept", expect.anything(), expect.anything());
  });

  test("a link that no longer works says why, with a way out", async () => {
    useAuth.mockReturnValue({ user: null, loading: false });
    api.post.mockRejectedValue({ response: { data: { error: "This invite link has expired. Ask someone in the group for a new one." } } });
    renderJoin();

    expect(await screen.findByText(/This invite link has expired/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to SplitFinance" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign up to join" })).not.toBeInTheDocument();
  });

  test("a refused join shows the server's reason and stays on the page", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ user: { id: 2, name: "Demo User" }, loading: false });
    api.post.mockImplementation((url) =>
      url === "/invites/preview"
        ? Promise.resolve({ data: PREVIEW })
        : Promise.reject({ response: { data: { error: "Demo accounts can't join groups." } } })
    );
    renderJoin();

    await user.click(await screen.findByRole("button", { name: "Join as Demo User" }));

    expect(await screen.findByText("Demo accounts can't join groups.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Join as Demo User" })).toBeEnabled();
  });
});
