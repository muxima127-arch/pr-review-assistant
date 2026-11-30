import { appendFileSync, readFileSync } from "node:fs";
import { analyzeDiff } from "./analyze.js";
import { fetchPrDiff } from "./github.js";
import { renderSummary } from "./report.js";

async function run(): Promise<void> {
  const token = process.env.INPUT_GITHUB_TOKEN ?? process.env.GITHUB_TOKEN ?? "";
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  let number = Number(process.env.PR_NUMBER ?? "");

  if (!number && process.env.GITHUB_EVENT_PATH) {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")) as {
      pull_request?: { number?: number };
      number?: number;
    };
    number = event.pull_request?.number ?? event.number ?? 0;
  }
  if (!token) throw new Error("Missing github_token input.");
  if (!number) throw new Error("No pull request number found. Run this on pull_request events.");

  const diff = await fetchPrDiff({ repository, number }, token);
  const summary = renderSummary(analyzeDiff(diff));

  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  else process.stdout.write(summary + "\n");
}

run().catch((err: unknown) => {
  process.stderr.write(`pr-review-assistant: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
