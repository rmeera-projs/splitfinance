// Integration tests: the real Express app talking to a real PostgreSQL
// database through a real Prisma client. Nothing about the data layer is
// mocked, so these catch the whole class of bug the unit suite structurally
// can't - wrong Prisma query shapes, migrations that don't match the schema
// the code expects, Decimal/Number coercion, cascade behaviour, unique
// constraints, and transactions.
//
// Cohere and Resend stay mocked (see tests/integration/setup.js): those are
// third-party HTTP calls, not our persistence layer, and hitting them for
// real would make the suite slow, flaky, and billable.
//
// Requires a database - see the Testing section of the README.
module.exports = {
  testEnvironment: "node",
  testMatch: ["**/tests/integration/**/*.test.js"],
  setupFilesAfterEnv: ["<rootDir>/tests/integration/setup.js"],
  // A real database plus bcrypt hashing is slower than mocked unit tests,
  // and these run serially against one shared schema.
  testTimeout: 30000,
  maxWorkers: 1,

  // Same measurement as the unit suite (see jest.config.js), reported
  // separately: what the real-database tests reach is a different question
  // from what the mocked ones do.
  collectCoverageFrom: ["src/**/*.js", "!src/**/*.test.js"],
  coverageReporters: ["text-summary", "json-summary", "html"],
  coverageDirectory: "coverage/integration",
  // A floor about 3 points under where it stood when added (63.5 / 60.1 /
  // 28.9 / 55.1) - see the note in jest.config.js. Low by design: edge cases
  // belong to the unit suite, so this only guards against a flow losing its
  // real-database test.
  coverageThreshold: {
    global: { lines: 60, statements: 57, branches: 25, functions: 52 },
  },
};
