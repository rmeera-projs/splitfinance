import { useState } from "react";
import { describe, test, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ReceiptItemSplitter from "./ReceiptItemSplitter";

const ME = { id: 1, name: "Alice" };
const BOB = { id: 2, name: "Bob" };

// Steak $40 + salad $10 = $50 of items, on a $60 receipt: $10 of tax and tip.
const receipt = {
  merchant: "Bistro",
  total: 6000,
  items: [
    { description: "Steak", amount: 4000 },
    { description: "Salad", amount: 1000 },
  ],
};

// Holds the total, as the add-expense form does.
function Harness({ startingTotal, ...props }) {
  const [total, setTotal] = useState(startingTotal);
  return <ReceiptItemSplitter {...props} total={total} onTotalChange={setTotal} />;
}

function renderSplitter({ startingTotal = "60.00", ...props } = {}) {
  const onApply = vi.fn();
  const onCancel = vi.fn();
  const onEdit = vi.fn();
  render(
    <Harness
      startingTotal={startingTotal}
      receipt={receipt}
      title="Bistro"
      onEdit={onEdit}
      members={[ME, BOB]}
      currentUserId={ME.id}
      onApply={onApply}
      onCancel={onCancel}
      {...props}
    />
  );
  return { onApply, onCancel, onEdit };
}

const owes = () => within(screen.getByRole("list", { name: "Each person owes" }));

describe("ReceiptItemSplitter", () => {
  test("starts with every item shared by everyone", () => {
    renderSplitter();

    expect(screen.getByLabelText("Steak - You")).toBeChecked();
    expect(screen.getByLabelText("Steak - Bob")).toBeChecked();
    expect(screen.getByLabelText("Salad - You")).toBeChecked();
    // $60 shared evenly.
    expect(owes().getByText("You").nextSibling).toHaveTextContent("$30.00");
    expect(owes().getByText("Bob").nextSibling).toHaveTextContent("$30.00");
  });

  test("recomputes what each person owes as items are reassigned, tax and tip following the items", async () => {
    const user = userEvent.setup();
    renderSplitter();

    await user.click(screen.getByLabelText("Steak - Bob"));
    await user.click(screen.getByLabelText("Salad - You"));

    // Alice: steak ($40), Bob: salad ($10) -> 80/20 of the extra $10 as well.
    expect(owes().getByText("You").nextSibling).toHaveTextContent("$48.00");
    expect(owes().getByText("Bob").nextSibling).toHaveTextContent("$12.00");
  });

  test("shows the items, the tax and tip, and the total, and says how the gap is spread", () => {
    renderSplitter();

    expect(screen.getByText("Items").nextSibling).toHaveTextContent("$50.00");
    expect(screen.getByText("Tax, tip & other").nextSibling).toHaveTextContent("$10.00");
    expect(screen.getByLabelText(/Receipt total/)).toHaveValue("60.00");
    expect(screen.getByText(/in proportion to what each person ordered/i)).toBeInTheDocument();
  });

  test("labels a negative gap as a discount", () => {
    renderSplitter({ startingTotal: "45" });

    expect(screen.getByText("Discounts & adjustments").nextSibling).toHaveTextContent("-$5.00");
  });

  test("blocks applying while an item is assigned to nobody, and says so", async () => {
    const user = userEvent.setup();
    renderSplitter();

    await user.click(screen.getByLabelText("Salad - You"));
    await user.click(screen.getByLabelText("Salad - Bob"));

    expect(screen.getByText(/one item isn't assigned to anyone yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use this split" })).toBeDisabled();
  });

  test("hands back exact per-person amounts that add up to the receipt total", async () => {
    const user = userEvent.setup();
    const { onApply } = renderSplitter();

    await user.click(screen.getByLabelText("Steak - Bob"));
    await user.click(screen.getByLabelText("Salad - You"));
    await user.click(screen.getByRole("button", { name: "Use this split" }));

    expect(onApply).toHaveBeenCalledWith({ 1: 4800, 2: 1200 });
  });

  async function retype(user, label, value) {
    await user.clear(screen.getByLabelText(label));
    await user.type(screen.getByLabelText(label), value);
  }

  test("a misread name, price and total can be corrected", async () => {
    const user = userEvent.setup();
    const { onApply, onEdit } = renderSplitter();
    expect(onEdit).not.toHaveBeenCalled();

    await retype(user, "Item 1 name", "Steak frites");
    await retype(user, "Item 1 price", "45");
    await retype(user, /Receipt total/, "66");
    await user.click(screen.getByLabelText("Steak frites - Bob"));
    await user.click(screen.getByLabelText("Salad - You"));
    await user.click(screen.getByRole("button", { name: "Use this split" }));

    // $45 and $10 of a $66 total: a fifth more each.
    expect(onApply).toHaveBeenCalledWith({ 1: 5400, 2: 1200 });
    expect(onEdit).toHaveBeenCalled();
  });

  test("says when a price already has a discount taken off, until it's changed", async () => {
    const user = userEvent.setup();
    renderSplitter({ receipt: { items: [{ description: "Steak", amount: 4000, discount: 500 }] } });
    expect(screen.getByText("After $5.00 off")).toBeInTheDocument();

    await retype(user, "Item 1 price", "45");
    expect(screen.queryByText(/off$/)).not.toBeInTheDocument();
  });

  test("a line that isn't an item can be removed, without disturbing the others", async () => {
    const user = userEvent.setup();
    const { onApply } = renderSplitter();
    await user.click(screen.getByLabelText("Salad - You"));

    await user.click(screen.getByRole("button", { name: "Remove Steak" }));

    expect(screen.getByLabelText("Item 1 name")).toHaveValue("Salad");
    expect(screen.getByLabelText("Salad - You")).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Use this split" }));
    expect(onApply).toHaveBeenCalledWith({ 1: 0, 2: 6000 });
  });

  test("a missed item can be added, and needs a price", async () => {
    const user = userEvent.setup();
    const { onApply } = renderSplitter();

    await user.click(screen.getByRole("button", { name: "+ Add an item" }));
    expect(screen.getByLabelText("Item 3 name")).toHaveFocus();
    expect(screen.getByText(/price for every item/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use this split" })).toBeDisabled();

    await user.type(screen.getByLabelText("Item 3 name"), "Wine");
    await user.type(screen.getByLabelText("Item 3 price"), "10");
    await user.click(screen.getByLabelText("Wine - Bob"));
    await user.click(screen.getByRole("button", { name: "Use this split" }));

    expect(onApply).toHaveBeenCalledWith({ 1: 3500, 2: 2500 });
  });

  test.each(["", "0", "12.345", "abc"])("a total of %j can't be used", async (value) => {
    renderSplitter({ startingTotal: value });
    expect(screen.getByText(/Enter the receipt total/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use this split" })).toBeDisabled();
  });

  test("cancel calls back without applying anything", async () => {
    const user = userEvent.setup();
    const { onApply, onCancel } = renderSplitter();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });
});
