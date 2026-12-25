import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import SignupPage from "./SignupPage";
import { useAuth } from "../context/AuthContext";

vi.mock("../context/AuthContext", () => ({
  useAuth: vi.fn(),
}));

function renderSignupPage() {
  return render(
    <MemoryRouter>
      <SignupPage />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("SignupPage", () => {
  test("submits name, username, email, and password", async () => {
    const user = userEvent.setup();
    const signup = vi.fn().mockResolvedValue();
    useAuth.mockReturnValue({ signup });

    renderSignupPage();

    await user.type(screen.getByPlaceholderText("Name"), "Alice");
    await user.type(screen.getByPlaceholderText(/username/i), "alice1");
    await user.type(screen.getByPlaceholderText("Email"), "alice@example.com");
    await user.type(screen.getByPlaceholderText(/password/i), "password123");
    await user.click(screen.getByRole("button", { name: "Sign up" }));

    expect(signup).toHaveBeenCalledWith("Alice", "alice1", "alice@example.com", "password123");
  });

  test("shows an error when the username is already taken", async () => {
    const user = userEvent.setup();
    const signup = vi.fn().mockRejectedValue({ response: { data: { error: "That username is taken" } } });
    useAuth.mockReturnValue({ signup });

    renderSignupPage();

    await user.type(screen.getByPlaceholderText("Name"), "Alice");
    await user.type(screen.getByPlaceholderText(/username/i), "bob");
    await user.type(screen.getByPlaceholderText("Email"), "alice@example.com");
    await user.type(screen.getByPlaceholderText(/password/i), "password123");
    await user.click(screen.getByRole("button", { name: "Sign up" }));

    expect(await screen.findByText("That username is taken")).toBeInTheDocument();
  });

  test("the demo button skips the form entirely", async () => {
    const user = userEvent.setup();
    const demoLogin = vi.fn().mockResolvedValue();
    useAuth.mockReturnValue({ signup: vi.fn(), demoLogin });

    renderSignupPage();
    await user.click(screen.getByRole("button", { name: /try the demo/i }));

    expect(demoLogin).toHaveBeenCalledWith();
  });

  test("shows the server's message when the demo can't be started", async () => {
    const user = userEvent.setup();
    const demoLogin = vi.fn().mockRejectedValue({ response: { data: { error: "Too many attempts - please try again later." } } });
    useAuth.mockReturnValue({ signup: vi.fn(), demoLogin });

    renderSignupPage();
    await user.click(screen.getByRole("button", { name: /try the demo/i }));

    expect(await screen.findByText(/too many attempts/i)).toBeInTheDocument();
  });
});

// An invite link sends people here as /signup?next=/join/<token>, and
// they should land back on the invite - but only ever on a path on this site.
describe("SignupPage with ?next=", () => {
  function Where() {
    const location = useLocation();
    return <p data-testid="where">{location.pathname}</p>;
  }

  function renderAt(url) {
    return render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/signup" element={<SignupPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    );
  }

  async function submit(user) {
    await user.type(screen.getByPlaceholderText("Name", { exact: true }), "Bob");
    await user.type(screen.getByPlaceholderText("Username (letters, numbers, underscores)"), "bob");
    await user.type(screen.getByPlaceholderText("Email"), "bob@example.com");
    await user.type(screen.getByPlaceholderText("Password (min 8 characters)"), "password123");
    await user.click(screen.getByRole("button", { name: "Sign up" }));
  }

  test("goes back to the invite afterwards", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ signup: vi.fn().mockResolvedValue(), demoLogin: vi.fn() });
    renderAt("/signup?next=%2Fjoin%2Fabc");

    await submit(user);

    expect(await screen.findByTestId("where")).toHaveTextContent("/join/abc");
  });

  test("ignores a next that would leave the site", async () => {
    const user = userEvent.setup();
    useAuth.mockReturnValue({ signup: vi.fn().mockResolvedValue(), demoLogin: vi.fn() });
    renderAt("/signup?next=%2F%2Fevil.example");

    await submit(user);

    expect(await screen.findByTestId("where")).toHaveTextContent(/^\/$/);
  });

  test("from an invite: says so, keeps the invite on the log in link, and hides the demo", () => {
    useAuth.mockReturnValue({ signup: vi.fn(), demoLogin: vi.fn() });
    renderAt("/signup?next=%2Fjoin%2Fabc");

    expect(screen.getByText(/to accept your invite/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login?next=%2Fjoin%2Fabc");
    expect(screen.queryByRole("button", { name: /try the demo/i })).not.toBeInTheDocument();
  });
});
