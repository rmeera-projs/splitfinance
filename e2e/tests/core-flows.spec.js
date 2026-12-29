const { test, expect } = require("@playwright/test");
const fs = require("fs");
const { uniqueUser, signUp, createGroup, addExpense, fixedRate, openMembers, accountMenu, logOut, logIn } = require("./helpers");

test("signup lands on the dashboard with the new account's name", async ({ page }) => {
  const user = await signUp(page);

  await expect(page.getByRole("heading", { name: `Hi, ${user.name}` })).toBeVisible();
});

test("signing up, logging out, and logging back in preserves your groups", async ({ page }) => {
  const user = await signUp(page);
  await createGroup(page, "Persistent Group");

  await page.goto("/");
  await logOut(page, user);
  await logIn(page, user);
  await page.waitForURL("/");

  await expect(page.getByRole("link", { name: /Persistent Group/ })).toBeVisible();
});

test("rejects a login with the wrong password", async ({ page }) => {
  const user = await signUp(page);

  await page.goto("/");
  await logOut(page, user);

  await logIn(page, { ...user, password: "definitely-not-the-password" });

  await expect(page.getByText(/invalid/i)).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("adding an expense splits it and shows who owes whom", async ({ page, browser }) => {
  // A second, real account to split with - created in its own browser
  // context so both users genuinely exist before the group is made.
  const other = uniqueUser("friend");
  const otherContext = await browser.newContext();
  await signUp(await otherContext.newPage(), other);
  await otherContext.close();

  await signUp(page);
  await createGroup(page, "Dinner Club", [other.username]);

  await addExpense(page, "Tasting menu", "80");

  // $80 paid by me, split evenly with one other person -> they owe me $40.
  await expect(page.getByText("Tasting menu")).toBeVisible();
  await expect(page.getByText(/owes/).first()).toBeVisible();
  await expect(page.getByText(/\$40\.00/).first()).toBeVisible();
});

test("settling up clears the balance", async ({ page, browser }) => {
  // The payer creates the group and fronts the money, so the account under
  // test (in `page`) is the one who owes and therefore gets a Settle up
  // button - the UI only offers it to the person on the paying side.
  const debtor = uniqueUser("debtor");
  const debtorContext = await browser.newContext();
  await signUp(await debtorContext.newPage(), debtor);
  await debtorContext.close();

  const payerContext = await browser.newContext();
  const payerPage = await payerContext.newPage();
  await signUp(payerPage);
  await createGroup(payerPage, "Road Trip", [debtor.username]);
  await addExpense(payerPage, "Gas", "50");
  await expect(payerPage.getByText(/\$25\.00/).first()).toBeVisible();
  const groupUrl = payerPage.url();
  await payerContext.close();

  await logIn(page, debtor);
  await page.waitForURL("/");
  await page.goto(groupUrl);

  await expect(page.getByText(/\$25\.00/).first()).toBeVisible();

  // Settle up opens an amount field holding the full balance; recording it
  // unchanged pays the whole thing.
  await page.getByRole("button", { name: "Settle up" }).click();
  await expect(page.getByLabel("Settlement amount")).toHaveValue("25.00");
  await page.getByRole("button", { name: "Record payment" }).click();

  await expect(page.getByText(/Everyone is settled up/)).toBeVisible();
});

// Partial payments were always accepted by the API but unreachable from the
// UI. Driven in a real browser because the round trip is the point: the
// amount typed as dollars has to arrive as cents, be checked against the
// live balance, and leave the right remainder on screen.
test("records a partial settlement and leaves the remainder owing", async ({ page, browser }) => {
  const debtor = uniqueUser("debtor");
  const debtorContext = await browser.newContext();
  await signUp(await debtorContext.newPage(), debtor);
  await debtorContext.close();

  const payerContext = await browser.newContext();
  const payerPage = await payerContext.newPage();
  await signUp(payerPage);
  await createGroup(payerPage, "Partial Trip", [debtor.username]);
  await addExpense(payerPage, "Hotel", "100");
  await expect(payerPage.getByText(/\$50\.00/).first()).toBeVisible();
  const groupUrl = payerPage.url();
  await payerContext.close();

  await logIn(page, debtor);
  await page.waitForURL("/");
  await page.goto(groupUrl);

  await page.getByRole("button", { name: "Settle up" }).click();
  const amount = page.getByLabel("Settlement amount");
  await amount.fill("20.50");
  await page.getByRole("button", { name: "Record payment" }).click();

  // $50.00 owed, $20.50 paid: $29.50 remains, and the debt is still listed.
  await expect(page.getByText(/owes .* \$29\.50/)).toBeVisible();
  await expect(page.getByText(/Everyone is settled up/)).toHaveCount(0);
});

// The Balances page answers "who do I owe" across every group without
// opening each one, and home shows the totals. Both sides are checked because the sign is the easiest thing to
// get backwards, and backwards means telling someone they're owed money
// they actually owe.
test("shows per-person balances across groups for both people", async ({ page, browser }) => {
  const friend = uniqueUser("friend");
  const friendContext = await browser.newContext();
  const friendPage = await friendContext.newPage();
  await signUp(friendPage, friend);

  const me = await signUp(page);
  await createGroup(page, "Balances Club", [friend.username]);
  // Not "Groceries" - that is also a category name, so it matches a hidden
  // <option> in the category dropdown before it matches the expense.
  await addExpense(page, "Farmers market haul", "30");
  await expect(page.getByText("Farmers market haul")).toBeVisible();

  // Home has just the totals, and the way to the detail.
  await page.goto("/");
  await expect(page.getByText("$15.00 CAD", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Balances Club.*You're owed \$15\.00/ })).toBeVisible();
  await page.getByRole("link", { name: /See balances & spending/ }).click();
  await page.waitForURL("/balances");
  await expect(page.getByText(/owes you \$15\.00/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Balances Club" })).toBeVisible();

  await friendPage.goto("/balances");
  await expect(friendPage.getByText(me.name, { exact: true })).toBeVisible();
  await expect(friendPage.getByText(/you owe \$15\.00/)).toBeVisible();

  await friendContext.close();
});

// Money is integer cents end to end, so the one case worth driving through
// a real browser is an amount that can't divide evenly: $0.05 between two
// people is 3c and 2c, and the API rejects splits that don't sum to the
// total exactly. If the dollars->cents->display round trip were wrong
// anywhere, this is where it would show.
test("splits an amount that doesn't divide evenly, down to the cent", async ({ page, browser }) => {
  const other = uniqueUser("friend");
  const otherContext = await browser.newContext();
  await signUp(await otherContext.newPage(), other);
  await otherContext.close();

  await signUp(page);
  await createGroup(page, "Corner Shop", [other.username]);

  await addExpense(page, "Penny sweets", "0.05");

  await expect(page.getByText("Penny sweets")).toBeVisible();
  // The expense renders as $0.05, and the other person owes the 2c half.
  await expect(page.getByText(/\$0\.05/).first()).toBeVisible();
  await expect(page.getByText(/owes/).first()).toBeVisible();
  await expect(page.getByText(/\$0\.02/).first()).toBeVisible();
});

// The point of the whole cookie migration: the session must be genuinely
// unreachable from page JavaScript, which is something only a real browser
// can demonstrate. An HttpOnly cookie is absent from document.cookie while
// still being sent on every request.
test("keeps the session out of reach of page JavaScript", async ({ page }) => {
  await signUp(page);

  const exposed = await page.evaluate(() => ({
    documentCookie: document.cookie,
    localStorage: JSON.stringify(window.localStorage),
    sessionStorage: JSON.stringify(window.sessionStorage),
  }));

  expect(exposed.documentCookie).not.toContain("session");
  expect(exposed.localStorage).not.toContain("token");
  expect(exposed.sessionStorage).not.toContain("token");

  // ...and yet the session is real: the browser is holding an HttpOnly
  // cookie and sending it, which is why this authenticated page loads.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /^Hi, / })).toBeVisible();

  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name === "session");
  expect(session).toBeDefined();
  expect(session.httpOnly).toBe(true);
  expect(session.sameSite).toBe("Lax");
});

// The WebSocket authenticates from the handshake's Cookie header now rather
// than a token passed explicitly, and a broken handshake fails silently -
// the page still works, it just never receives live updates. So this drives
// two real browsers and checks one actually sees the other's change.
test("delivers a live update to another member over the socket", async ({ page, browser }) => {
  const other = uniqueUser("watcher");
  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  await signUp(otherPage, other);

  await signUp(page);
  await createGroup(page, "Live Updates", [other.username]);
  const groupUrl = page.url();

  // The second member opens the same group and just watches.
  await otherPage.goto(groupUrl);
  await expect(otherPage.getByRole("heading", { name: "Live Updates" })).toBeVisible();

  await addExpense(page, "Concert tickets", "120");
  await expect(page.getByText("Concert tickets")).toBeVisible();

  // No reload here - this only appears if the socket handshake authenticated
  // and the activity reached the other browser.
  await expect(otherPage.getByText(/added an expense/i)).toBeVisible({ timeout: 10000 });
  await expect(otherPage.getByText("Concert tickets")).toBeVisible();

  await otherContext.close();
});

test("a signed-out visitor is redirected to login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});

test("the admin dashboard is not reachable by a normal account", async ({ page }) => {
  const user = await signUp(page);

  // The nav link is hidden for non-admins...
  await accountMenu(page, user).click();
  await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0);

  // ...and typing the URL directly bounces back to the dashboard.
  await page.goto("/admin");
  await expect(page).toHaveURL("/");
});

// Email verification gates only the AI-powered features. A real browser is
// the only place that shows both halves at once: the account works normally
// and the one Cohere-backed control refuses, with a prompt rather than a
// dead end. Every e2e account is freshly signed up and therefore
// unconfirmed, so this is the default state for the whole suite.
test("an unconfirmed account can split expenses but not use the AI parser", async ({ page }) => {
  await signUp(page);

  await expect(page.getByText(/confirm your email address to unlock/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /resend the link/i })).toBeVisible();

  await createGroup(page, "Unverified Group");

  // The ordinary path is untouched - this is the whole reason verification
  // gates the AI rather than the app.
  await addExpense(page, "Coffee", "6");
  await expect(page.getByText("Coffee")).toBeVisible();

  // The AI-backed control is the only thing that refuses, and it explains
  // itself rather than just failing.
  await page.getByPlaceholder(/Dinner \$60/).fill("spent 12 on lunch");
  await page.getByRole("button", { name: "Fill in form" }).click();
  await expect(page.getByText(/confirm your email address/i).last()).toBeVisible();
});

// Same gate as the AI parser above, exercised through the balances/spending
// chat box on the dashboard instead - proves the real route (requireAuth +
// requireVerifiedEmail + the assistant rate limiter, see
// assistantRoutes.js) is actually mounted and reachable from the browser,
// and that the component displays the server's exact refusal rather than a
// generic failure. The e2e stack has no Cohere key configured (see
// docker-compose.e2e.yml/.yml), so this is also as far as any e2e run can
// exercise this feature - a real answer from the assistant is only ever
// checked by assistantService.test.js's mocked-model unit tests.
test("the assistant chat gates on a confirmed email, just like the AI parser", async ({ page }) => {
  await signUp(page);
  await page.getByRole("navigation").getByRole("link", { name: "Balances" }).click();

  await page.getByLabel("Ask the assistant").fill("who do I owe?");
  await page.getByRole("button", { name: "Ask" }).click();

  await expect(page.getByText(/confirm your email address/i).last()).toBeVisible();
});

// The receipt scanner is gated exactly like the other AI features. Only the
// refusal is reachable end to end (no Cohere key in this stack, and no way to
// confirm an email), but it proves the multipart upload leaves a real browser,
// clears CORS and the session cookie, and that the page shows the server's
// reason. The extraction itself is covered by receiptService.test.js.
test("an unconfirmed account can't scan a receipt, and is told why", async ({ page }) => {
  await signUp(page);
  await createGroup(page, "Receipt Group");

  await page.getByLabel("Scan a receipt").setInputFiles({
    name: "receipt.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]),
  });

  await expect(page.getByText(/confirm your email address/i).last()).toBeVisible();
});

// Filtering runs entirely client-side against data the page already has, so
// the risk isn't the arithmetic (that's covered by expenseFilters.test.js)
// but whether the real DOM actually narrows and restores the list when a
// person types - jsdom's text-matching quirks in the component tests are
// exactly the kind of thing that can hide a real rendering bug.
test("searching narrows the expense list and clearing brings it back", async ({ page }) => {
  await signUp(page);
  await createGroup(page, "Camping Trip");

  await addExpense(page, "Tent rental", "40");
  await expect(page.getByText("Tent rental")).toBeVisible();

  await addExpense(page, "Firewood", "15");
  await expect(page.getByText("Firewood")).toBeVisible();

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByLabel("Search expenses").fill("tent");
  await expect(page.getByText("Tent rental")).toBeVisible();
  await expect(page.getByText("Firewood")).not.toBeVisible();
  await expect(page.getByText(/Showing 1 of 2 expenses/)).toBeVisible();

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByText("Tent rental")).toBeVisible();
  await expect(page.getByText("Firewood")).toBeVisible();
});

// Everything about CSV export - the CSV content, escaping, filenames - has
// dedicated unit coverage; the one thing that can only be proven in a real
// browser is that clicking the button actually triggers real file
// downloads, since jsdom has no Blob-backed <a download> to observe.
test("exporting a group downloads an expenses CSV and a settlements CSV", async ({ page, browser }) => {
  const debtor = uniqueUser("debtor");
  const debtorContext = await browser.newContext();
  await signUp(await debtorContext.newPage(), debtor);
  await debtorContext.close();

  await signUp(page);
  await createGroup(page, "Export Test Trip", [debtor.username]);

  await addExpense(page, "Campsite fee", "60");
  await expect(page.getByText("Campsite fee")).toBeVisible();

  const downloads = [];
  page.on("download", (d) => downloads.push(d));

  await page.getByRole("button", { name: "Export CSV" }).click();
  // Two separate <a download> clicks fire in sequence, not one - give both
  // a moment to land rather than asserting immediately after the UI click.
  await expect.poll(() => downloads.length).toBe(2);

  const filenames = downloads.map((d) => d.suggestedFilename()).sort();
  expect(filenames).toEqual(["Export-Test-Trip-expenses.csv", "Export-Test-Trip-settlements.csv"]);

  const expensesDownload = downloads.find((d) => d.suggestedFilename().endsWith("-expenses.csv"));
  const expensesPath = await expensesDownload.path();
  const expensesCsv = fs.readFileSync(expensesPath, "utf8");

  // Not full-content equality - just that the real values a person would
  // actually check (who was there, what it cost, how it split) survived
  // the whole round trip: the click, the Blob, the disk write, re-reading it.
  expect(expensesCsv).toContain("Campsite fee");
  expect(expensesCsv).toContain("60.00");
  expect(expensesCsv).toContain("30.00"); // each member's half of the split
});

// The one thing only a real browser proves here: that clicking the button
// actually lands a genuinely new visitor on a dashboard with real, already
// -there data, not just that the API returns the right shape (that's
// demo-account.test.js's job, against a real database).
test("trying the demo drops a fresh visitor straight onto a seeded dashboard", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /try the demo/i }).click();

  await page.waitForURL("/");
  await expect(page.getByRole("heading", { name: "Hi, Demo User" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Ski Trip/ })).toBeVisible();

  await page.getByRole("link", { name: /Ski Trip/ }).click();
  await expect(page.getByText("Cabin rental")).toBeVisible();
  await expect(page.getByText(/owes/).first()).toBeVisible();

  // Not verified - see demoSeedService.js - so the AI features are gated
  // exactly like any other fresh account, not specially unlocked.
  await expect(page.getByText(/confirm your email address to unlock/i)).toBeVisible();
});

// The dashboard's own "Create" box is what took the demo down in production:
// a group a visitor makes themselves belongs to their throwaway account, and
// once that expired the leftover group blocked the cleanup for everyone after.
// The cleanup itself is covered against a real database; this proves a demo
// visitor can still make a group of their own through the real UI.
test("a demo visitor can create their own group", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /try the demo/i }).click();
  await page.waitForURL("/");

  await page.getByPlaceholder("New group name").fill("My own group");
  await page.getByRole("button", { name: "Create" }).click();

  await expect(page.getByRole("link", { name: /My own group/ })).toBeVisible();
});

// Two clicks from two independent browser contexts (simulating two visitors
// arriving around the same time) must not end up sharing a sandbox - each
// gets its own co-members and its own group, per demoSeedService.js.
test("two visitors trying the demo at once get independent sandboxes", async ({ browser }) => {
  const [pageA, pageB] = await Promise.all([
    browser.newPage().then(async (p) => {
      await p.goto("/login");
      return p;
    }),
    browser.newPage().then(async (p) => {
      await p.goto("/login");
      return p;
    }),
  ]);

  await Promise.all([
    pageA.getByRole("button", { name: /try the demo/i }).click(),
    pageB.getByRole("button", { name: /try the demo/i }).click(),
  ]);
  await Promise.all([pageA.waitForURL("/"), pageB.waitForURL("/")]);

  await pageA.getByRole("link", { name: /Ski Trip/ }).click();
  await pageB.getByRole("link", { name: /Ski Trip/ }).click();

  await openMembers(pageA);
  await openMembers(pageB);
  const memberList = (page) => page.locator("h2", { hasText: "In this group" }).locator("+ ul li");
  const membersA = await memberList(pageA).allTextContents();
  const membersB = await memberList(pageB).allTextContents();
  expect(membersA).toHaveLength(3);
  expect(membersA.sort()).not.toEqual(membersB.sort());
});

// The whole point of invite links is the friend who has no account yet, and
// the part only a real browser can prove is the round trip: open the link
// signed out, sign up, come back to the invite (not the dashboard), join,
// and land in the group - while the person who sent it sees them arrive.
test("a friend with no account joins through an invite link", async ({ page, browser }) => {
  await signUp(page, uniqueUser("host"));
  const groupName = `Invite ${Date.now()}`;
  await createGroup(page, groupName);

  await openMembers(page);
  // The expenses panel is a grid on a wide screen, which would beat `hidden`
  // if its classes stayed on. Only real CSS can show that.
  await expect(page.getByRole("heading", { name: "Balances" })).toBeHidden();
  await page.getByRole("button", { name: "Create link" }).click();
  const url = await page.getByLabel("Invite link").inputValue();
  expect(url).toMatch(/\/join\/[A-Za-z0-9_-]{43}$/);
  const joinPath = new URL(url).pathname;

  const friendContext = await browser.newContext();
  const friendPage = await friendContext.newPage();
  const friend = uniqueUser("friend");

  await friendPage.goto(joinPath);
  await expect(friendPage.getByRole("heading", { name: `Join ${groupName}` })).toBeVisible();
  await friendPage.getByRole("link", { name: "Sign up to join" }).click();

  await expect(friendPage.getByText("Create a free account to accept your invite.")).toBeVisible();
  await friendPage.getByPlaceholder("Name", { exact: true }).fill(friend.name);
  await friendPage.getByPlaceholder("Username (letters, numbers, underscores)").fill(friend.username);
  await friendPage.getByPlaceholder("Email").fill(friend.email);
  await friendPage.getByPlaceholder("Password (min 8 characters)").fill(friend.password);
  await friendPage.getByRole("button", { name: "Sign up" }).click();

  // Back on the invite, not the dashboard - and joining is still a click.
  await friendPage.waitForURL(joinPath);
  await friendPage.getByRole("button", { name: `Join as ${friend.name}` }).click();

  await friendPage.waitForURL(/\/groups\/\d+/);
  await expect(friendPage.getByRole("heading", { name: groupName })).toBeVisible();

  // The host's page hears about it over the socket.
  await expect(page.getByText(new RegExp(`${friend.name} joined with an invite link`))).toBeVisible();

  await friendContext.close();
});

test("a turned-off invite link tells the visitor so", async ({ page, browser }) => {
  await signUp(page, uniqueUser("host"));
  await createGroup(page, `Revoke ${Date.now()}`);

  await openMembers(page);
  await page.getByRole("button", { name: "Create link" }).click();
  const joinPath = new URL(await page.getByLabel("Invite link").inputValue()).pathname;
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Turn off all invite links" }).click();
  await expect(page.getByText("All invite links for this group are turned off.")).toBeVisible();

  const visitorContext = await browser.newContext();
  const visitorPage = await visitorContext.newPage();
  await visitorPage.goto(joinPath);

  await expect(visitorPage.getByText(/This invite link has been turned off/)).toBeVisible();
  await expect(visitorPage.getByRole("link", { name: "Sign up to join" })).toHaveCount(0);

  await visitorContext.close();
});

// Friends are contacts, not money: the point is never typing a username twice.
// What only a real browser proves is the whole loop across two sessions - a
// request from a group's member list, accepted by the other person, and then
// the friend offered as one click when making the next group.
test("a group member becomes a friend once they accept, then is one click to add", async ({ page, browser }) => {
  const other = uniqueUser("pal");
  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  await signUp(otherPage, other);

  await signUp(page, uniqueUser("host"));
  await createGroup(page, `Friends ${Date.now()}`, [other.username]);

  await openMembers(page);
  await page.getByRole("button", { name: new RegExp(`@${other.username}`) }).click();
  await page.getByRole("button", { name: "Add friend" }).click();
  await expect(page.getByText("Friend request sent")).toBeVisible();

  // Nothing is mutual until they say so.
  await otherPage.goto("/friends");
  await expect(otherPage.getByLabel("1 friend request")).toBeVisible();
  await otherPage.getByRole("button", { name: "Accept" }).click();
  await expect(otherPage.getByText("No friends yet")).toHaveCount(0);

  // A new group, with the friend picked rather than typed.
  await page.goto("/");
  const groupName = `Picked ${Date.now()}`;
  await page.getByPlaceholder("New group name").fill(groupName);
  await page.getByRole("button", { name: `+ ${other.name}` }).click();
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("link", { name: new RegExp(groupName) }).click();
  await page.waitForURL(/\/groups\/\d+/);
  await openMembers(page);
  await expect(page.getByRole("button", { name: new RegExp(`@${other.username}`) })).toBeVisible();

  // And into an existing group from its page.
  await page.goto("/");
  await createGroup(page, `Solo ${Date.now()}`);
  await openMembers(page);
  await page.getByRole("button", { name: `+ ${other.name}` }).click();
  await expect(page.getByRole("button", { name: new RegExp(`@${other.username}`) })).toBeVisible();

  await otherContext.close();
});

// A friend link is for someone you share no group with - and has no account
// yet. Opening it signed out, signing up, and coming back still only sends a
// request: the link's owner accepts before anyone is a friend.
test("a friend link sends a request the owner still has to accept", async ({ page, browser }) => {
  const host = await signUp(page, uniqueUser("owner"));
  await page.goto("/friends");
  await page.getByRole("button", { name: "Create link" }).click();
  const url = await page.getByLabel("Friend link").inputValue();
  expect(url).toMatch(/\/friend\/[A-Za-z0-9_-]{43}$/);
  const friendPath = new URL(url).pathname;

  const visitorContext = await browser.newContext();
  const visitorPage = await visitorContext.newPage();
  const visitor = uniqueUser("visitor");

  await visitorPage.goto(friendPath);
  await expect(visitorPage.getByRole("heading", { name: `Add ${host.name} as a friend` })).toBeVisible();
  await visitorPage.getByRole("link", { name: `Sign up to add ${host.name}` }).click();

  await expect(visitorPage.getByText("Create a free account to send your friend request.")).toBeVisible();
  await visitorPage.getByPlaceholder("Name", { exact: true }).fill(visitor.name);
  await visitorPage.getByPlaceholder("Username (letters, numbers, underscores)").fill(visitor.username);
  await visitorPage.getByPlaceholder("Email").fill(visitor.email);
  await visitorPage.getByPlaceholder("Password (min 8 characters)").fill(visitor.password);
  await visitorPage.getByRole("button", { name: "Sign up" }).click();

  await visitorPage.waitForURL(friendPath);
  await visitorPage.getByRole("button", { name: "Send friend request" }).click();
  await expect(visitorPage.getByText(`Request sent. You'll be friends once ${host.name} accepts.`)).toBeVisible();

  await page.reload();
  await expect(page.getByText("No friends yet")).toBeVisible();
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText("No friends yet")).toHaveCount(0);
  await expect(page.getByText(visitor.name)).toBeVisible();

  await visitorContext.close();
});

// The options menu opens over the rows below it. Whether those rows cover it
// up is something only a real browser can say: Playwright refuses to click
// an element that something else is on top of.
test("an expense's options menu opens over the rows beneath it", async ({ page }) => {
  await signUp(page);
  await createGroup(page, `Menu ${Date.now()}`);
  for (const [description, amount] of [["First thing", "10"], ["Second thing", "20"], ["Third thing", "30"]]) {
    await addExpense(page, description, amount);
    await expect(page.getByText(description)).toBeVisible();
  }

  const newest = page.getByRole("listitem").filter({ hasText: "Third thing" });
  await newest.getByRole("button", { name: "Options for Third thing" }).click();
  await newest.getByTitle("Change category").selectOption("Travel");
  await expect(newest.getByText("Travel", { exact: true })).toBeVisible();

  await newest.getByRole("button", { name: "Options for Third thing" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await newest.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Third thing")).toHaveCount(0);
  await expect(page.getByText("Second thing")).toBeVisible();
});

// The order comes from CSS alone, so only a real browser can check it.
test("on a phone the charts come after the expenses, on a desktop beside them", async ({ page }) => {
  await signUp(page);
  await createGroup(page, `Layout ${Date.now()}`);
  const box = (name) => page.getByRole("heading", { name, exact: true }).boundingBox();

  await page.setViewportSize({ width: 375, height: 750 });
  const [balances, add, activity, insights] = await Promise.all(["Balances", "Add expense", "Activity", "Insights"].map(box));
  expect(balances.y).toBeLessThan(add.y);
  expect(add.y).toBeLessThan(activity.y);
  expect(activity.y).toBeLessThan(insights.y);

  // Nothing in the open form may push the page wider than the phone.
  await page.getByRole("button", { name: "Or enter it manually" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);

  await page.setViewportSize({ width: 1280, height: 800 });
  const [wideAdd, wideBalances, wideInsights] = await Promise.all(["Add expense", "Balances", "Insights"].map(box));
  expect(wideBalances.x).toBeGreaterThan(wideAdd.x);
  expect(wideInsights.x).toBe(wideBalances.x);
});

// The whole loop: what the form promises is what's saved, what the other
// person sees, and what they owe - and it's still that after an edit.
test("an expense in euros is saved in Canadian dollars and stays at its rate", async ({ page, browser }) => {
  const other = uniqueUser("abroad");
  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  await signUp(otherPage, other);

  await signUp(page);
  await fixedRate(page, "EUR", 1069000);
  const groupName = `Euros ${Date.now()}`;
  await createGroup(page, groupName, [other.username]);
  await addExpense(page, "Tapas", "60", "EUR");

  await otherPage.goto("/");
  await otherPage.getByRole("link", { name: new RegExp(groupName) }).click();
  const row = otherPage.getByRole("listitem").filter({ hasText: "Tapas" });
  await expect(row.getByText("$64.14")).toBeVisible();
  await expect(row.getByText("€60.00")).toBeVisible();
  await expect(otherPage.getByText(/\$32\.07/).first()).toBeVisible();

  // The market moves; the expense doesn't.
  await page.unroute("**/api/rates");
  await fixedRate(page, "EUR", 1200000);
  await page.reload();
  const mine = page.getByRole("listitem").filter({ hasText: "Tapas" });
  await mine.getByRole("button", { name: "Options for Tapas" }).click();
  await mine.getByRole("button", { name: "Edit" }).click();
  await page.getByPlaceholder("Description").last().fill("Tapas and wine");
  await page.getByRole("button", { name: "Save" }).click();
  const saved = page.getByRole("listitem").filter({ hasText: "Tapas and wine" });
  await expect(saved.getByText("$64.14")).toBeVisible();

  await otherContext.close();
});

// The scan itself needs the paid AI service, so its answer is faked here;
// correcting it and saving the result are real.
test("a badly scanned receipt can be corrected before it's added", async ({ page, browser }) => {
  const other = uniqueUser("diner");
  const otherContext = await browser.newContext();
  await signUp(await otherContext.newPage(), other);
  await otherContext.close();

  await page.setViewportSize({ width: 375, height: 812 });
  await signUp(page);
  await createGroup(page, `Receipts ${Date.now()}`, [other.username]);
  await page.route("**/api/expenses/receipt", (route) =>
    route.fulfill({
      headers: {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
      },
      json: {
        merchant: "Bistro",
        total: 6600,
        currency: null,
        items: [
          { description: "Steak", amount: 400 },
          { description: "Table 12", amount: 1200 },
        ],
      },
    })
  );
  await page.getByLabel("Scan a receipt").setInputFiles({
    name: "receipt.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("not read by anything"),
  });

  await page.getByLabel("Item 1 price").fill("40");
  await page.getByRole("button", { name: "Remove Table 12" }).click();
  await page.getByRole("button", { name: "+ Add an item" }).click();
  await page.getByLabel("Item 2 name").fill("Salad");
  await page.getByLabel("Item 2 price").fill("10");
  await page.getByLabel(/Receipt total/).fill("60");
  await page.getByLabel(`Steak - ${other.name}`).uncheck();
  await page.getByLabel("Salad - You").uncheck();
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(sideways).toBeLessThanOrEqual(0);
  if (process.env.RECEIPT_SHOT) {
    await page.getByTestId("receipt-splitter").screenshot({ path: process.env.RECEIPT_SHOT, animations: "disabled" });
  }

  await page.getByRole("button", { name: "Use this split" }).click();
  await page.getByRole("button", { name: "Add expense" }).click();

  const row = page.getByRole("listitem").filter({ hasText: "Bistro" });
  await expect(row.getByText("$60.00")).toBeVisible();
  await row.getByRole("button", { name: /Bistro.*\$60\.00/ }).click();
  const shares = page.getByRole("list", { name: "How Bistro is split" });
  await expect(shares.getByRole("listitem").filter({ hasText: "You" })).toContainText("$48.00");
  await expect(shares.getByRole("listitem").filter({ hasText: other.name })).toContainText("$12.00");
  if (process.env.SHARES_SHOT) await page.screenshot({ path: process.env.SHARES_SHOT, animations: "disabled", fullPage: true });

  // Their $10 salad, plus a fifth of the $10 tax and tip.
  await expect(page.getByText(/\$12\.00/).first()).toBeVisible();
});
