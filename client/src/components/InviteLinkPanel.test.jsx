import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import InviteLinkPanel from "./InviteLinkPanel";
import api from "../api/client";

vi.mock("../api/client", () => ({ default: { post: vi.fn(), delete: vi.fn() } }));

const URL = "https://splitfinance.org/join/k3Fq9xZ0aBcDeFgHiJkLmNoPqRsTuVwXyZ012345678";

function renderPanel() {
  return render(<InviteLinkPanel groupId={7} groupName="Ski Trip" />);
}

beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockResolvedValue({ data: { url: URL, expiresAt: "2027-01-01T00:00:00Z", maxUses: 20 } });
  api.delete.mockResolvedValue({ data: { revoked: 1 } });
});

afterEach(() => {
  delete navigator.share;
});

describe("InviteLinkPanel", () => {
  test("creates a link and shows it with its limits", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("button", { name: "Create link" }));

    expect(api.post).toHaveBeenCalledWith("/groups/7/invites");
    expect(await screen.findByLabelText("Invite link")).toHaveValue(URL);
    expect(screen.getByText(/Works for 7 days, or until 20 people have joined/)).toBeInTheDocument();
  });

  test("offers each app with the message and link already filled in", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Create link" }));

    const text = encodeURIComponent(`Join "Ski Trip" on SplitFinance so we can split expenses: ${URL}`);
    expect(await screen.findByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", `https://wa.me/?text=${text}`);
    expect(screen.getByRole("link", { name: "Messages" })).toHaveAttribute("href", `sms:?&body=${text}`);
    expect(screen.getByRole("link", { name: "Telegram" }).getAttribute("href")).toContain(encodeURIComponent(URL));
    expect(screen.getByRole("link", { name: "Email" }).getAttribute("href")).toMatch(/^mailto:\?subject=/);
    // None of them can read the page that opened them.
    for (const name of ["WhatsApp", "Messages", "Telegram", "Email"]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  test("uses the phone's share sheet where there is one", async () => {
    const user = userEvent.setup();
    navigator.share = vi.fn().mockResolvedValue();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Create link" }));

    await user.click(await screen.findByRole("button", { name: "Share…" }));

    expect(navigator.share).toHaveBeenCalledWith(expect.objectContaining({ url: URL }));
  });

  test("closing the share sheet without choosing is not an error", async () => {
    const user = userEvent.setup();
    navigator.share = vi.fn().mockRejectedValue(Object.assign(new Error("cancelled"), { name: "AbortError" }));
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Create link" }));

    await user.click(await screen.findByRole("button", { name: "Share…" }));

    expect(screen.queryByText(/Couldn't open sharing/)).not.toBeInTheDocument();
  });

  test("no Share button where the browser has no share sheet", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Create link" }));

    await screen.findByLabelText("Invite link");
    expect(screen.queryByRole("button", { name: "Share…" })).not.toBeInTheDocument();
  });

  test("copies the link", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Create link" }));

    await user.click(await screen.findByRole("button", { name: "Copy link" }));

    expect(await navigator.clipboard.readText()).toBe(URL);
    expect(screen.getByText("Link copied")).toBeInTheDocument();
  });

  test("turning links off asks first, then clears the shown link", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Create link" }));
    await screen.findByLabelText("Invite link");

    await user.click(screen.getByRole("button", { name: "Turn off all invite links" }));

    expect(window.confirm).toHaveBeenCalled();
    expect(api.delete).toHaveBeenCalledWith("/groups/7/invites");
    expect(screen.queryByLabelText("Invite link")).not.toBeInTheDocument();
    expect(screen.getByText(/All invite links for this group are turned off/)).toBeInTheDocument();
  });

  test("backing out of the confirmation changes nothing", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderPanel();

    await user.click(screen.getByRole("button", { name: "Turn off all invite links" }));

    expect(api.delete).not.toHaveBeenCalled();
  });

  test("shows the server's reason when a link can't be made", async () => {
    const user = userEvent.setup();
    api.post.mockRejectedValue({ response: { data: { error: "This group is finalized - reopen it to invite people" } } });
    renderPanel();

    await user.click(screen.getByRole("button", { name: "Create link" }));

    expect(await screen.findByText(/This group is finalized/)).toBeInTheDocument();
  });
});
