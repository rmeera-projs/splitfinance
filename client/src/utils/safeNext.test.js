import { describe, test, expect } from "vitest";
import { safeNextPath, nextQuery } from "./safeNext";

describe("safeNextPath", () => {
  test.each([
    ["/join/abc", "/join/abc"],
    ["/groups/12?tab=balances#top", "/groups/12?tab=balances#top"],
    ["/", "/"],
  ])("keeps a path on this site: %s", (raw, expected) => {
    expect(safeNextPath(raw)).toBe(expected);
  });

  // Each of these is a real open-redirect trick: after a genuine login the
  // browser would land on someone else's site.
  test.each([
    "https://evil.example/login",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "join/abc",
    "",
    null,
    undefined,
  ])("refuses anything that could leave the site: %s", (raw) => {
    expect(safeNextPath(raw)).toBe("/");
  });

  test("an encoded backslash stays a harmless path on this site", () => {
    // URL keeps %5C encoded in the pathname rather than decoding it into a
    // second slash, so this is just a page here that doesn't exist.
    expect(safeNextPath("/%5Cevil.example")).toBe("/%5Cevil.example");
  });

  test("uses the given fallback", () => {
    expect(safeNextPath("//evil.example", null)).toBeNull();
  });
});

describe("nextQuery", () => {
  test("carries a safe path on, encoded", () => {
    expect(nextQuery("/join/abc")).toBe("?next=%2Fjoin%2Fabc");
  });

  test("drops an unsafe one entirely", () => {
    expect(nextQuery("//evil.example")).toBe("");
    expect(nextQuery(null)).toBe("");
  });
});
