import { describe, test, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ExpenseRow from "./ExpenseRow";

const EXPENSE = {
  id: 1,
  description: "Tapas",
  amount: 6450,
  category: "Food & Drink",
  date: new Date(2026, 11, 24, 12).toISOString(),
  payer: { id: 2, name: "Bob" },
};

function renderRow(props = {}) {
  const handlers = { onEdit: vi.fn(), onDelete: vi.fn(), onCategoryChange: vi.fn() };
  render(
    <ul>
      <ExpenseRow expense={EXPENSE} isMine={false} canEdit={false} categories={["Food & Drink", "Other"]} {...handlers} {...props} />
    </ul>
  );
  return handlers;
}

const options = () => screen.queryByRole("button", { name: "Options for Tapas" });

describe("ExpenseRow", () => {
  test("shows what it was, who paid, when, and how much", () => {
    renderRow();
    const row = screen.getByRole("listitem");
    expect(row).toHaveTextContent("Tapas");
    expect(row).toHaveTextContent("Bob paid");
    expect(row).toHaveTextContent(/Dec\D*24|24\D*Dec/);
    expect(row).toHaveTextContent("$64.50");
  });

  test("says You when it's yours", () => {
    renderRow({ isMine: true });
    expect(screen.getByText("You paid")).toBeInTheDocument();
  });

  test("has no options button when there's nothing you could do", () => {
    renderRow({ categories: [] });
    expect(options()).not.toBeInTheDocument();
  });

  test("Escape and clicking elsewhere both close the options", async () => {
    const user = userEvent.setup();
    renderRow({ canEdit: true });

    await user.click(options());
    expect(options()).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    expect(screen.queryByText("Edit")).not.toBeInTheDocument();

    await user.click(options());
    await user.click(screen.getByText("Tapas"));
    expect(screen.queryByText("Edit")).not.toBeInTheDocument();
  });

  test("choosing an action runs it and closes the options", async () => {
    const user = userEvent.setup();
    const { onEdit, onDelete } = renderRow({ canEdit: true });

    await user.click(options());
    await user.click(screen.getByRole("button", { name: "Edit" }));

    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.queryByText("Edit")).not.toBeInTheDocument();
  });
});
