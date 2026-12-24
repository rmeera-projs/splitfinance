// Turns a coverage-summary.json (Jest's and Vitest's "json-summary"
// reporter both write the same istanbul format) into a Markdown table on the
// workflow run's summary page, so the numbers are one click from the run
// rather than buried in a log.
//
//   node .github/scripts/coverage-summary.js "<title>" <path/to/coverage-summary.json>
//
// Reporting only - it never fails the job. Outside Actions (no
// GITHUB_STEP_SUMMARY) it prints to stdout, which is how to preview it.
const fs = require("fs");
const path = require("path");

const [title, file] = process.argv.slice(2);
if (!title || !file) {
  console.error('usage: coverage-summary.js "<title>" <coverage-summary.json>');
  process.exit(2);
}

let summary;
try {
  summary = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (err) {
  // A failed test run may not have written a report; say so rather than
  // turning a test failure into a confusing second error.
  console.log(`No coverage report at ${file} (${err.message}) - skipping summary.`);
  process.exit(0);
}

const METRICS = ["lines", "statements", "branches", "functions"];
const pct = (m) => (typeof m.pct === "number" ? `${m.pct.toFixed(1)}%` : "n/a");
const repoRoot = process.env.GITHUB_WORKSPACE || process.cwd();
const relative = (f) => path.relative(repoRoot, f).split(path.sep).join("/");

const { total, ...files } = summary;
const lines = [
  `### ${title}`,
  "",
  "| Lines | Statements | Branches | Functions |",
  "|---|---|---|---|",
  `| ${METRICS.map((k) => `**${pct(total[k])}** (${total[k].covered}/${total[k].total})`).join(" | ")} |`,
  "",
];

// The files with the most uncovered lines, rather than the lowest
// percentage - a 3-line file at 0% matters less than a 300-line one at 70%.
const gaps = Object.entries(files)
  .map(([f, m]) => ({ f: relative(f), missed: m.lines.total - m.lines.covered, pct: m.lines.pct }))
  .filter((g) => g.missed > 0)
  .sort((a, b) => b.missed - a.missed)
  .slice(0, 5);

if (gaps.length > 0) {
  lines.push(
    "<details><summary>Largest gaps (most uncovered lines)</summary>",
    "",
    "| File | Lines covered | Uncovered lines |",
    "|---|---|---|",
    ...gaps.map((g) => `| \`${g.f}\` | ${g.pct.toFixed(1)}% | ${g.missed} |`),
    "",
    "</details>",
    ""
  );
}

const out = lines.join("\n") + "\n";
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, out);
}
console.log(out);
