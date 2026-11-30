import { readFileSync } from "node:fs";
import { analyzeDiff } from "./analyze.js";
import { renderSummary } from "./report.js";

const file = process.argv[2];
if (!file) {
  process.stderr.write("Usage: node dist/cli.mjs <file.diff>\n");
  process.exit(2);
}
process.stdout.write(renderSummary(analyzeDiff(readFileSync(file, "utf8"))) + "\n");
