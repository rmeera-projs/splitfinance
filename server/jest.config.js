// Unit tests: everything under src/, with Prisma and the external services
// (Cohere, Resend) mocked. Fast, no Docker, no network - this is what runs
// on every save and as the first CI gate.
//
// The Postgres-backed integration suite lives in tests/integration and is
// deliberately excluded here; it needs a real database, so it has its own
// config (jest.integration.config.js) and its own npm script.
module.exports = {
  testEnvironment: "node",
  testPathIgnorePatterns: ["/node_modules/", "/tests/integration/"],

  // Only used with --coverage (npm run test:coverage); a plain `npm test`
  // stays as fast as before. Measured over all of src/, not just the files
  // a test happens to import, so a module with no tests at all shows up as
  // 0% instead of quietly not counting.
  collectCoverageFrom: ["src/**/*.js", "!src/**/*.test.js"],
  coverageReporters: ["text-summary", "json-summary", "html"],
  coverageDirectory: "coverage/unit",
  // A floor, not a target: about 3 points under where the suite stood when
  // it was added (89.8 / 89.2 / 83.7 / 87.9), so a large drop fails CI while
  // ordinary churn doesn't. Raise it as coverage improves; never lower it to
  // make a red run pass without saying why in the commit.
  coverageThreshold: {
    global: { lines: 86, statements: 86, branches: 80, functions: 84 },
  },
};
