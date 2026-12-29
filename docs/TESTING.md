## 🧪 Testing

See the main [README](../README.md) for the product overview.

965 tests across three layers, deliberately rather than incidentally: a
fast mocked layer for logic, a real-database layer for everything mocks
structurally can't prove, and a browser layer for the flows a user actually
performs.

| Layer | Count | What's real | What's mocked |
|---|---|---|---|
| Unit | 815 (439 backend, 376 frontend) | the Express app, React components | Prisma, Cohere, Resend, exchange rates, the socket |
| Integration | 122 | Postgres, Prisma, migrations, the whole request path | Cohere, Resend, exchange rates only |
| End-to-end | 28 | everything — real browser, real API, real database | exchange rates |

```bash
# Unit - fast, no Docker, no network. Runs on every save.
cd server && npm test        # 439 (Jest + Supertest, Prisma mocked)
cd client && npm test        # 376 (Vitest + React Testing Library)
```

### Coverage

| Suite | Lines | Branches | Functions |
|---|---|---|---|
| Backend unit | 91.7% | 87.4% | 90.2% |
| Frontend | 93.3% | 87.8% | 92.6% |
| Backend integration | 72.3% | 42.7% | 64.2% |

*As of December 2026.* Every CI run posts the current numbers to its summary
page, with the five files that have the most uncovered lines. The full HTML
report (line by line, which branch was never taken) is attached to the run as
a `coverage-*` artifact for 14 days.

```bash
cd server && npm run test:coverage               # report in server/coverage/unit/
cd server && npm run test:integration:coverage   # server/coverage/integration/ (needs the database)
cd client && npm run test:coverage               # client/coverage/
```

Each suite is measured over **all** of `src/`, not only the files some test
happens to import, so a module with no tests counts as 0% rather than quietly
dropping out of the total. The integration figure is low by design, not a gap
to close: those tests walk real flows end to end, and the edge cases (every
validation branch, every error path) belong to the unit suite. Nothing is
combined into a single number. "What the mocked tests reach" and "what the
real-database tests reach" are different questions.

Each suite has a **floor**, about 3 points under where it stood when coverage
was added, and CI fails below it:

| Suite | Lines | Statements | Branches | Functions | Set in |
|---|---|---|---|---|---|
| Backend unit | 86 | 86 | 80 | 84 | `server/jest.config.js` |
| Frontend | 87 | 85 | 79 | 85 | `client/vite.config.js` |
| Backend integration | 60 | 57 | 25 | 52 | `server/jest.integration.config.js` |

It's a floor, not a target. The gap is there so that deleting well-tested
code, or a refactor that shifts a few lines around, doesn't turn a good change
red; what it catches is a large drop, like a new module landing with no tests
at all. Chasing a higher number for its own sake rewards tests written to move
it rather than to catch a bug. Raise a floor when coverage has genuinely
improved; lowering one to make a run pass should say why in the commit.

The floors apply only to `npm run test:coverage`. A plain `npm test` never
checks them, so a local run is never failed by a percentage. End-to-end tests
have no coverage figure: they drive the built app in a real browser, outside
anything that could measure it.

**Integration** (`server/tests/integration/`) runs the real app against a
real PostgreSQL, with nothing about the data layer mocked. That's what
catches the class of bug the unit suite can't see by construction: wrong
Prisma query shapes, migrations drifting from the schema the code expects,
integer-cent storage and arithmetic, cascade deletes, unique constraints, and
balance arithmetic that only means anything against persisted rows. It also
applies the entire migration history forward and then reverses all of it
against a scratch database, which is the only thing that makes the down
migrations trustworthy (see [DATABASE.md](DATABASE.md#migrations)).

```bash
docker compose up -d db
cd server
createdb splitfinance_test   # or: docker compose exec db createdb -U postgres splitfinance_test
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/splitfinance_test" npm run test:integration:setup
npm run test:integration     # defaults to that same splitfinance_test database
```

**End-to-end** (`e2e/`) drives the real UI in Chromium via Playwright —
signup, login, creating a group, splitting an expense, settling up, search
and CSV export (a real file download), and the access control on the admin
page and the AI features. It runs against its own disposable stack
(`docker-compose.e2e.yml`: separate database, separate ports) so it never
touches local development data.

```bash
docker compose -f docker-compose.yml -f docker-compose.e2e.yml -p splitfinance-e2e up -d --build
cd e2e && npm install && npx playwright install chromium
npm test                     # 17 flows
npm run screenshots          # regenerates the README images from the live app
```
