import { describe, test, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MemberChip from "./MemberChip";

const BOB = { id: 2, name: "Bob", username: "bob2" };

function friendsWith(state, overrides = {}) {
  return {
    enabled: true,
    statusFor: () => (state === "none" ? { state } : { state, friendshipId: 9 }),
    sendRequest: vi.fn().mockResolvedValue({ status: "requested" }),
    accept: vi.fn().mockResolvedValue(),
    remove: vi.fn().mockResolvedValue(),
    ...overrides,
  };
}

function renderChip(props) {
  return render(
    <ul>
      <MemberChip member={BOB} isMe={false} {...props} />
    </ul>
  );
}

describe("MemberChip", () => {
  test("yourself is a plain label with no menu", () => {
    renderChip({ isMe: true, friends: friendsWith("none") });
    expect(screen.getByText("You")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("with friends switched off (a demo), anyone is a plain label", () => {
    renderChip({ friends: null });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("someone you're not connected to: Add friend sends them a request", async () => {
    const user = userEvent.setup();
    const friends = friendsWith("none");
    renderChip({ friends });

    await user.click(screen.getByRole("button", { name: /Bob/ }));
    await user.click(screen.getByRole("button", { name: "Add friend" }));

    expect(friends.sendRequest).toHaveBeenCalledWith(2);
  });

  test("a request you sent can be cancelled", async () => {
    const user = userEvent.setup();
    const friends = friendsWith("outgoing");
    renderChip({ friends });

    await user.click(screen.getByRole("button", { name: /Bob/ }));
    expect(screen.getByText("Friend request sent")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel request" }));

    expect(friends.remove).toHaveBeenCalledWith(9);
  });

  test("a request they sent can be accepted or declined", async () => {
    const user = userEvent.setup();
    const friends = friendsWith("incoming");
    renderChip({ friends });

    await user.click(screen.getByRole("button", { name: /Bob/ }));
    await user.click(screen.getByRole("button", { name: "Accept friend request" }));
    expect(friends.accept).toHaveBeenCalledWith(9);

    await user.click(screen.getByRole("button", { name: "Decline" }));
    expect(friends.remove).toHaveBeenCalledWith(9);
  });

  test("an existing friend is marked, with nothing to do", async () => {
    const user = userEvent.setup();
    renderChip({ friends: friendsWith("friends") });

    expect(screen.getByTitle("Friends")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Bob/ }));
    expect(screen.getByText("You're friends")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add friend" })).not.toBeInTheDocument();
  });

  test("shows the server's reason when a request is refused", async () => {
    const user = userEvent.setup();
    const friends = friendsWith("none", {
      sendRequest: vi.fn().mockRejectedValue({ response: { data: { error: "Demo accounts can't be added as friends" } } }),
    });
    renderChip({ friends });

    await user.click(screen.getByRole("button", { name: /Bob/ }));
    await user.click(screen.getByRole("button", { name: "Add friend" }));

    expect(await screen.findByText("Demo accounts can't be added as friends")).toBeInTheDocument();
  });
});
