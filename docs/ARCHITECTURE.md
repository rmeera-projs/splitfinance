# Architecture

Package layout, tech stack, and how each subsystem is built. See the main [README](../README.md) for the product overview, or [SECURITY.md](SECURITY.md), [TESTING.md](TESTING.md) and [DATABASE.md](DATABASE.md) for those specifically.


```
splitfinance/
├── client/                React (Vite) + Tailwind CSS
├── server/                Node.js + Express + Prisma + PostgreSQL
├── terraform/             AWS EC2 deployment (alternative to Railway)
├── .github/workflows/     CI: test on every PR, deploy to AWS on merge

## API Surface
41 REST endpoints across 11 resources (auth, users, groups, expenses,
settlements, insights, admin, assistant, invites, friends, rates) - see `server/src/routes/`.

## Tech Stack
| Layer | Choice |
|---|---|
| Frontend | React (Vite), Tailwind CSS, React Router, Axios |
| Backend | Node.js, Express, Prisma ORM |
| Database | PostgreSQL |
| Auth | JWT in an HttpOnly, SameSite=Lax cookie; bcrypt |
| Email | Resend (password reset links) |
| Exchange rates | Frankfurter (free, no key; the last rates are kept in Postgres) |
| Real-time | Socket.IO (live group activity notices) |
| AI | Cohere (expense auto-categorization, natural-language entry, receipt vision, tool-calling assistant) |
| Testing | Jest + Supertest (backend), Vitest + React Testing Library (frontend) |
| Infra | Docker Compose, Caddy (reverse proxy + automatic HTTPS), CloudWatch Logs (security events) |
| CI/CD | GitHub Actions (lint, unit, integration and Playwright on every PR; auto-deploy to AWS via SSM when a merge touches the app) |


## 🤖 AI Features (Cohere)

### Auto-Categorization

Every expense is automatically tagged with one of 9 fixed categories (Food &
Drink, Groceries, Transportation, Housing & Utilities, Entertainment, Shopping,
Travel, Health & Wellness, Other) so spending is queryable by kind without any
manual tagging. This is implemented in
[`categorizationService.js`](../server/src/services/categorizationService.js):

- Uses **Cohere's Chat endpoint** (`command-r7b-12-2024`) rather than the
  Classify endpoint, which Cohere has deprecated
- Drives the model with a **few-shot prompt** — one example description per
  category — asking it to reply with just the category name
- Normalizes the response (trims quotes/punctuation, matches case-insensitively)
  against the fixed category list
- **Never blocks expense creation**: a missing API key, a network/API error,
  or an unrecognized response all fall back to `"Other"`
- Only re-runs on an edit if the description actually changed, so fixing a
  typo in the amount doesn't burn an extra API call
- Fully unit-tested with a mocked Cohere client (`categorizationService.test.js`)
  — no live API calls happen in the test suite

If `COHERE_API_KEY` isn't set, every expense is simply categorized as `"Other"`
— the app works fully without it. The same is true for an account that hasn't
confirmed its email address yet: categorization is skipped rather than the
expense being refused (see [SECURITY.md](SECURITY.md)).

### Natural-Language Expense Entry

The add-expense form has a text box above its regular fields for describing
an expense in plain English - "Dinner $60, I paid, split with Bob and
Charlie" - which
[`expenseParsingService.js`](../server/src/services/expenseParsingService.js)
turns into structured fields:

- Same Cohere Chat endpoint as categorization, but prompted for a single
  JSON object (`{description, amount, payerId, splitWithIds}`) instead of
  a category label, with the group's actual members (id + name) listed in
  the prompt so "Bob"/"I"/"me" resolve to real member ids rather than raw
  names the rest of the app can't use
- **Never creates the expense itself** - the parsed result only pre-fills
  the existing add-expense form (description, amount, "Paid by", and the
  split), so a bad parse just means editing the form before submitting,
  never a wrong charge going through unreviewed
- Drops any id the model hallucinates (a `payerId`/`splitWithIds` entry
  that isn't an actual member of the group) rather than trusting it outright
- A mentioned subset of members (not everyone) checks/unchecks the
  add-expense form's "Split between" list to match, applying to whichever
  split type is selected
- Without `COHERE_API_KEY`, falls back to a much cruder regex-only parse
  (just pulls out a dollar amount) rather than failing outright - same
  "optional until you need it" spirit as auto-categorization
- Fully unit-tested with a mocked Cohere client
  (`expenseParsingService.test.js`)
- **Requires a confirmed email address** - this is the one endpoint whose
  entire purpose is the AI call, so it's also the only one that refuses
  outright (with a `code: "EMAIL_NOT_VERIFIED"` the client keys its
  "resend confirmation" prompt off). Adding an expense by hand is
  unaffected. See [SECURITY.md](SECURITY.md)

### Receipt Scanning

A "scan a receipt photo" link on the add-expense form uploads an image to
`POST /api/expenses/receipt`, where
[`receiptService.js`](../server/src/services/receiptService.js) sends it to a
Cohere vision model and gets back the merchant, the total and the line items:

- **Never creates the expense** - it pre-fills the form (and opens the
  per-item splitter), so a misread is something you correct before
  submitting, never a wrong charge
- **The upload path is deliberately narrow** - the first binary input in the
  app: memory storage with a 5MB cap, the file type decided from its leading
  bytes (JPEG/PNG/WebP) rather than its name, and the image is **never
  written to disk or the database**. A receipt can carry a card's last digits
  and a name, and the output is a few fields, so keeping it would only create
  something to leak
- **The model copies, the code decides** - it transcribes every priced line
  down to the total, and plain code picks out the items. A discount printed
  under an item comes off that item, so whoever had it benefits; one after the
  subtotal, or a return, is shared through the rest of the bill. Asking the
  model to leave lines out or do the subtraction was unreliable
- **Line items are best-effort** - unusable ones (zero, non-numeric, or
  costing more than the bill did before discounts) are dropped and the count
  capped; a receipt with unreadable lines still yields a usable total
- **The per-item splitter is exact to the cent** -
  [`receiptSplit.js`](../client/src/utils/receiptSplit.js) splits each item among
  the people who had it, then spreads the rest (tax, tip, service charge, or a
  net discount) in proportion to what each person ordered. The rest is
  derived as "printed total minus items" rather than read off a scanned tax
  line, so the result reconciles to the total even when a line was missed, and
  leftover cents go by the largest-remainder method (BigInt for the products,
  which overflow a double at the largest amounts)
- Same gate as the other AI features: a confirmed email address and the
  shared rate limits, run before the upload is buffered. Without a key the
  route answers 503 and entering the expense by hand is unaffected

### Balances & Spending Assistant

A chat box on the Balances page, backed by `POST /api/assistant/ask` and
[`assistantService.js`](../server/src/services/assistantService.js) - a genuine
tool-calling agent (Cohere's v2 chat API) rather than a single completion:

- The model chooses among four read-only tools - `get_my_balances`,
  `list_my_groups`, `get_group_balances`, `get_my_spending` - each a thin
  wrapper over an existing, already-tested service, so the answers can't
  disagree with the balances and insights pages
- **No tool takes a user id.** Each closes over the authenticated caller, so
  there is no argument a prompt-injection payload sitting in an expense
  description could use to ask for someone else's data. The one unavoidable
  parameter, `groupId`, is checked against membership before any query runs
- Dollar figures are formatted to strings before the model sees them, and it
  is told to quote them verbatim rather than doing arithmetic
- The tool loop is capped at four rounds, the client resends the visible
  transcript (plain role/content pairs, length-capped; tool-call internals are
  never trusted from the client), and a tighter per-user limiter sits on top
  of the shared AI limits because one request can drive several model calls


## 📊 Spending Insights

Both `GroupPage` (one group's expenses, broken down by member) and
`BalancesPage` (your own share of spending across every group you're in, broken
down by group) share one [`InsightsPanel`](../client/src/components/InsightsPanel.jsx)
component and one [aggregation utility](../client/src/utils/insights.js):

- All aggregation (by category, by member/group, by time bucket) happens
  **client-side** from a flat list already fetched for the page - the data
  volumes involved (one group's or one person's expenses) are small enough
  that this is simpler than building server-side grouping queries, and it
  lets the time-bucket toggle switch **instantly with no refetch**
- The personal view is backed by one new endpoint,
  `GET /api/insights`, which flattens the current user's own expense-split
  shares across every group they belong to
- Time buckets (day/week/month, user-selectable) are computed against the
  **UTC calendar date**, not the viewer's local timezone - otherwise the
  same expense could land in a different day/week bucket depending on
  where the viewer is
- Bars are plain CSS (a `<div>` with a percentage width) rather than a
  charting library - there was no other charting need in the app to justify
  the dependency
- The per-member breakdown always lists every *current* group member, not
  just the ones with an expense so far - a member added after the fact would
  otherwise be silently missing until they actually paid for something


## 💱 Other Currencies

An expense can be entered in USD, EUR, GBP, AUD, CHF, MXN or INR. It's
converted to Canadian dollars **once, when it's saved**, and never again: balances that
followed the market would change what people owe every day and could unsettle
a settled group. `expenses.amount` and every split stay Canadian dollars, so nothing
that works out balances knows other currencies exist. The original amount,
currency and rate sit in three columns beside it, for display and so an edit
can reuse the rate.

- **The conversion runs in the browser**, like equal splits do, so the dollar
  figure in the form is exactly the one that's saved. The API still insists
  the splits add up to it. An exact split typed in euros is shared out of the
  dollar total by largest remainder (`allocate`), which always lands on it
- **The rate can be overruled** with the dollar figure a bank actually charged
- **Rates** come from `GET /api/rates`, which fetches from
  [Frankfurter](https://frankfurter.dev) at most every 12 hours and saves the
  answer. If it's down, the last saved rates are used with their date showing;
  if there are none, the form asks for the dollar amount. It's only ever sent
  a fixed list of currency codes
- **An unsupported currency is refused, not guessed.** The sentence parser and
  the receipt reader say which currency they saw, so ¥5000 gets a message
  rather than becoming $5000. Yen isn't supported because every amount in the
  app has two decimal places
- **A plain "$" is Canadian.** Language models tend to call it USD, so the
  sentence parser only believes that when the sentence says US

## 🔌 Live Updates with WebSockets

Group pages stay current across everyone viewing them via
[Socket.IO](../server/src/services/realtimeService.js), without polling:

- One room per group (`group:<id>`) - a socket only joins after the server
  confirms the connecting user is actually a member, the same rule the REST
  API enforces
- Every mutating endpoint (add/edit/delete an expense, change its category,
  record a settlement, finalize/reopen, add a member) broadcasts a
  lightweight `{ type, actorId }` notice to the room after it succeeds - the
  socket event is a "something changed" signal, not the changed data
  itself, so there's one source of truth (the REST API) for what's
  actually current
- The client refetches the group immediately on receiving this notice, and
  shows a dismissable banner ("Bob added an expense") alongside it - the
  refetch is safe to do unprompted because add/edit form fields are their
  own local state, not derived from the fetched group data, so an
  in-progress form is never disturbed by it
- A user's own actions never trigger their own banner (the page already has
  the fresh data from the API response that caused the change)
- Auth happens in Socket.IO's handshake middleware (same JWT as the REST
  API) - a bad or missing token rejects the connection before it's ever
  established, rather than connecting and then disconnecting
- `initRealtime()` only runs from `index.js`'s real HTTP server, never
  under Jest/Supertest - `emitGroupActivity` is a safe no-op in every
  backend test


## 🔗 Invite Links

Adding a member by email or username only works for someone who already has
an account. An invite link covers everyone else: a member makes a link, sends
it however they like, and whoever opens it can sign up and join.

| Endpoint | Who | What |
|---|---|---|
| `POST /api/groups/:id/invites` | any member | makes a new link |
| `DELETE /api/groups/:id/invites` | any member | turns off all of the group's links |
| `POST /api/invites/preview` | anyone | group name, who invited you, member count |
| `POST /api/invites/accept` | signed in | joins the group |

([`inviteController.js`](../server/src/controllers/inviteController.js),
[`InviteLinkPanel.jsx`](../client/src/components/InviteLinkPanel.jsx),
[`JoinPage.jsx`](../client/src/pages/JoinPage.jsx).)

**Sharing uses what the device already has.** On a phone, the Web Share API
opens the system share sheet, which reaches every messaging app installed
(WhatsApp, Messages, Instagram, Slack...) without the app integrating any of
them. Elsewhere there is copy-to-clipboard and plain links (`wa.me`, `sms:`,
`t.me/share`, `mailto:`) that open each app with the message filled in. No
SDKs, no API keys, no third-party script on the page.

**The round trip.** Someone signed out who opens `/join/<token>` sees the
preview and is offered "Sign up to join" or "I already have an account",
each carrying `?next=/join/<token>`. After signing up or logging in they land
back on the invite rather than the dashboard. Joining is still one click:
nobody's name appears in a group before they've seen which group it is and
who asked them. `next` is only followed if it is a path on this site
([`safeNext.js`](../client/src/utils/safeNext.js)), since a login page that
redirects anywhere is a ready-made phishing tool.

**Limits.** A link works for 7 days, admits at most 20 people, and any member
can turn off every link the group has at once. There is no per-link control:
the server keeps only a hash, so a link can't be shown again after it's made,
and "turn them all off" is the action that's needed when a link has ended up
somewhere it shouldn't. Accepting a link you've already used, or double
clicking, just takes you to the group without using up a place.

**What a link can't reach.** Demo accounts can't make links or accept them,
and demo sandboxes don't offer them: a sandbox is deleted after 24 hours with
everything in it, and a demo account in a real group is one the cleanup has
to leave in place forever. Finalized groups refuse both too, matching
`addMembers`. Everyone already in the group sees a live "X joined with an
invite link" notice over the existing socket.

## 🤝 Friends

Friends are contacts, not money: being friends with someone changes no
balance and shows no expense. What it buys is speed - your friends are
offered as one-click chips when you make a group or add members, instead of
retyping a username.

| Endpoint | Who | What |
|---|---|---|
| `GET /api/friends` | signed in | your friends, requests to you, requests you've sent |
| `POST /api/friends/requests` | signed in | asks someone you share a group with |
| `POST /api/friends/requests/:id/accept` | the person asked | accepts |
| `DELETE /api/friends/:id` | either person | declines, cancels, or unfriends |
| `POST /api/friends/links` | signed in | makes a friend link |
| `DELETE /api/friends/links` | signed in | turns off all your friend links |
| `POST /api/friends/links/preview` | anyone | the link owner's name and username |
| `POST /api/friends/links/request` | signed in | sends the link's owner a request |

([`friendController.js`](../server/src/controllers/friendController.js),
[`useFriends.js`](../client/src/hooks/useFriends.js),
[`MemberChip.jsx`](../client/src/components/MemberChip.jsx),
[`FriendsPage.jsx`](../client/src/pages/FriendsPage.jsx),
[`FriendLinkPage.jsx`](../client/src/pages/FriendLinkPage.jsx).)

**Every route ends with the other person accepting.** Tapping a member's name
in a group sends a request; so does opening someone's friend link. Neither
makes anyone a friend on its own. The one shortcut: if you ask someone who
has already asked you, that *is* the acceptance, so two people adding each
other at once end up friends rather than with two crossed requests.

**One row per pair.** `friendships` stores each pair once with the smaller
user id first (a `CHECK` constraint enforces the order) and a unique index on
the pair, so "A asked B" and "B asked A" can't both exist. `requested_by`
says who asked (also constrained to be one of the pair) and `accepted_at` is
`NULL` until they say yes. Declining, cancelling and unfriending are the same
delete, so there is no "declined" state to hide or leak, and anyone can
simply ask again.

**Who you can ask.** A request by user id is only accepted for someone you
share a group with. User ids are sequential, so without that check anyone
could request every account in turn and learn each one's name. For anyone
else there's the friend link: it works like an invite link (7 days, hash
only, token in the POST body, turn them all off at once) with no use cap,
since every use still needs your acceptance. Friends see only each other's
name and username.

**Demo accounts are kept out**, for the same reason as invite links: the
24-hour cleanup would otherwise have to decide what to do with a real
person's friendship. They get no Friends page, a demo sandbox's members are
plain labels, and the API refuses them.

## 🔑 Password Reset

`POST /api/auth/forgot-password` and `POST /api/auth/reset-password`
(implemented in [`authController.js`](../server/src/controllers/authController.js),
emailed via [`emailService.js`](../server/src/services/emailService.js) and
[Resend](https://resend.com)):

- A raw reset token is emailed to the user and **never stored** - only its
  SHA-256 hash lives in the database, the same reasoning as hashing
  passwords: a database leak alone shouldn't hand out usable reset links
- Tokens expire after 1 hour and are single-use (marked spent in the same
  transaction that updates the password), so a reused or stale link fails
  with a generic "invalid or expired" error
- `forgot-password` always returns the same success message whether or not
  the email is registered - a different response would let anyone use the
  endpoint to check which emails have accounts
- If `RESEND_API_KEY` isn't set, the reset link is logged to the console
  instead of emailed - the endpoint still "succeeds" (no behavioral
  difference to detect), which is enough for local development without a
  Resend account
- Resetting or changing a password bumps the user's `tokenVersion` - see
  [SECURITY.md](SECURITY.md) for what that actually protects against
