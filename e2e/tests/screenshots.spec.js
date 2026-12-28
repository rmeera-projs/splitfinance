const { test, expect } = require("@playwright/test");
const path = require("path");
const { signUp, createGroup, addExpense, fixedRate, logIn } = require("./helpers");

// Generates the screenshots embedded at the top of the README, by driving
// the real app rather than mocking up a picture of it - so what a reader
// sees is genuinely what the app renders, and regenerating after a UI
// change is `npm run screenshots` rather than a manual crop.
//
// Skipped in normal runs (it writes files into the repo); the npm script
// sets CAPTURE_SCREENSHOTS.
test.skip(!process.env.CAPTURE_SCREENSHOTS, "set CAPTURE_SCREENSHOTS=1 to regenerate README images");

const OUT_DIR = path.join(__dirname, "..", "..", "docs", "screenshots");

// Fixed, human-looking identities rather than the random ones the
// functional specs use - a README screenshot full of "user_mu3aobfzk8pp"
// looks like a test fixture, which is exactly the impression to avoid. The
// e2e database is disposable (docker-compose.e2e.yml keeps no volume), so
// these can safely be stable; signUp falls back to logging in if a
// previous capture on a still-running stack already created them.
const SAM = {
  name: "Sam Rivera",
  username: "samrivera",
  email: "sam@example.com",
  password: "correct-horse-battery",
};
const JORDAN = {
  name: "Jordan Lee",
  username: "jordanlee",
  email: "jordan@example.com",
  password: "correct-horse-battery",
};

async function signUpOrLogIn(page, user) {
  try {
    await signUp(page, user);
  } catch {
    await logIn(page, user);
    await page.waitForURL("/");
  }
}

test.use({ viewport: { width: 1280, height: 800 } });

test("capture dashboard, balances and group views", async ({ page, browser }) => {
  const jordanContext = await browser.newContext();
  await signUpOrLogIn(await jordanContext.newPage(), JORDAN);
  await jordanContext.close();

  await signUpOrLogIn(page, SAM);

  await createGroup(page, "Barcelona Trip", [JORDAN.username]);

  const expenses = [
    ["Airbnb - 4 nights", "820", "Travel"],
    ["Tapas at Quimet", "60", "Food & Drink", "EUR"], // $64.50 at the rate below
    ["Sagrada Familia tickets", "52", "Entertainment"],
    ["Airport taxi", "38.40", "Transportation"],
  ];
  // Categories are set by hand: this stack has no Cohere key, so everything
  // would otherwise be "Other", which isn't what a real group looks like.
  await fixedRate(page, "EUR", 1075000);
  for (const [description, amount, category, currency = "USD"] of expenses) {
    await addExpense(page, description, amount, currency);
    const row = page.getByRole("listitem").filter({ hasText: description });
    await row.getByRole("button", { name: `Options for ${description}` }).click();
    await row.getByTitle("Change category").selectOption(category);
    await expect(row.getByText(category, { exact: true })).toBeVisible();
  }

  // Full page here: the expense list sits below the insights and the
  // add-expense form, so a viewport-sized shot would cut off the very thing
  // a reader wants to see.
  // Reloaded first: adding the expenses above opened the manual fields, and
  // this image should show what someone sees when they arrive, not the state
  // the setup left behind.
  await page.reload();
  await expect(page.getByText("Airport taxi")).toBeVisible();
  await page.screenshot({ animations: "disabled", path: path.join(OUT_DIR, "group.png"), fullPage: true });

  // A second group, so the dashboard isn't a one-item list.
  await page.goto("/");
  await createGroup(page, "Flat 2B - Utilities", [JORDAN.username]);
  await addExpense(page, "October internet", "45");
  await expect(page.getByText("October internet")).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("link", { name: /Barcelona Trip/ })).toBeVisible();
  await expect(page.getByText("You owe", { exact: true })).toBeVisible();
  // Home is short now - totals, groups, the new-group box - so a viewport
  // shot just tall enough for it, rather than a page of empty space.
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.screenshot({ animations: "disabled", path: path.join(OUT_DIR, "dashboard.png") });

  // fullPage still grows to fit; this just trims the empty space below.
  await page.setViewportSize({ width: 1280, height: 620 });
  await page.goto("/balances");
  await expect(page.getByText(/owes you/).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.screenshot({ animations: "disabled", path: path.join(OUT_DIR, "balances.png"), fullPage: true });
});
