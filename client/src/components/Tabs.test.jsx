import { useState } from "react";
import { describe, test, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Tabs from "./Tabs";

const TABS = [
  { id: "one", label: "One" },
  { id: "two", label: "Two", count: 3 },
  { id: "three", label: "Three" },
];

function Harness() {
  const [active, setActive] = useState("one");
  return <Tabs label="Sections" tabs={TABS} active={active} onChange={setActive} />;
}

const selected = () => screen.getByRole("tab", { selected: true });

describe("Tabs", () => {
  test("clicking a tab selects it, and only it", async () => {
    render(<Harness />);
    await userEvent.setup().click(screen.getByRole("tab", { name: /Two/ }));
    expect(selected()).toHaveTextContent("Two");
  });

  test("arrow keys, Home and End move along the row and wrap round", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.tab();
    expect(selected()).toHaveFocus();

    for (const [key, name] of [
      ["{ArrowRight}", "Two"],
      ["{End}", "Three"],
      ["{ArrowRight}", "One"],
      ["{ArrowLeft}", "Three"],
      ["{Home}", "One"],
    ]) {
      await user.keyboard(key);
      expect(selected()).toHaveTextContent(name);
      expect(selected()).toHaveFocus();
    }
  });
});
