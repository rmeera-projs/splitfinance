import { describe, test, expect } from "vitest";
import { render } from "@testing-library/react";
import Avatar, { AvatarStack } from "./Avatar";

const text = (ui) => render(ui).container.textContent;

describe("Avatar", () => {
  test.each([
    ["Sam Rivera", "SR"],
    ["sam", "S"],
    ["Ana Maria de la Cruz", "AC"],
    ["  Sam   Rivera ", "SR"],
    ["\u{1F600} Lee", "\u{1F600}L"],
    ["", ""],
  ])("%j becomes %j", (name, expected) => {
    expect(text(<Avatar user={{ id: 1, name }} />)).toBe(expected);
  });

  test("the same person is always the same colour, whatever they're called", () => {
    const classOf = (user) => render(<Avatar user={user} />).container.firstChild.className;
    expect(classOf({ id: 5, name: "Sam" })).toBe(classOf({ id: 5, name: "Samuel" }));
    expect(classOf({ id: 5, name: "Sam" })).not.toBe(classOf({ id: 6, name: "Sam" }));
  });
});

describe("AvatarStack", () => {
  const people = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: "ABCDEFGH"[i] }));

  test("shows everyone when they fit", () => {
    expect(text(<AvatarStack users={people(4)} />)).toBe("ABCD");
  });

  test("counts the ones that don't", () => {
    expect(text(<AvatarStack users={people(7)} />)).toBe("ABC+4");
  });
});
