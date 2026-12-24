// Imported from "vitest/config" (a superset of vite's own) so the "test"
// key below is recognized - see https://vitest.dev/config/
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Accept requests through any host header (e.g. a Cloudflare/ngrok tunnel
    // subdomain), not just localhost. This file only configures `vite dev`
    // (this "server" block) and `vitest` (below) - production never runs
    // this dev server at all (terraform/user_data.sh.tpl builds
    // client/Dockerfile.prod, a real `vite build` served as static files),
    // so this permissive setting has no production exposure to worry about.
    allowedHosts: true,
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/setupTests.js",
    // @testing-library/jest-dom's setup extends the global `expect`, which
    // only exists when globals are enabled (vitest doesn't inject
    // describe/test/expect by default the way Jest does).
    globals: true,
    // Only used with --coverage (npm run test:coverage); a plain `npm test`
    // stays as fast as before. Measured over all of src/, so a component
    // with no tests at all shows up as 0% instead of quietly not counting.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{js,jsx}"],
      exclude: ["src/**/*.test.{js,jsx}", "src/setupTests.js", "src/main.jsx"],
      reporter: ["text-summary", "json-summary", "html"],
      reportsDirectory: "coverage",
      // A floor, not a target: about 3 points under where the suite stood
      // when it was added (90.0 / 88.8 / 82.8 / 88.0), so a large drop fails
      // CI while ordinary churn doesn't. Raise it as coverage improves.
      thresholds: { lines: 87, statements: 85, branches: 79, functions: 85 },
    },
  },
});
