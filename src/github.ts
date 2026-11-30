/**
 * Read-only access to a pull request diff through the GitHub REST API.
 * Only a GET request is made. No PR code is checked out or executed.
 */
export type FetchLike = (
  url: string,
  init: { method: "GET"; headers: Record<string, string> },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface PrRef {
  repository: string; // "owner/name"
  number: number;
}

export async function fetchPrDiff(
  ref: PrRef,
  token: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  apiUrl = "https://api.github.com",
): Promise<string> {
  if (!/^[\w.-]+\/[\w.-]+$/.test(ref.repository) || ref.repository.split("/").some((p) => /^\.+$/.test(p))) throw new Error(`Invalid repository: ${ref.repository}`);
  if (!Number.isInteger(ref.number) || ref.number <= 0) throw new Error(`Invalid PR number: ${ref.number}`);
  const res = await fetchImpl(`${apiUrl}/repos/${ref.repository}/pulls/${ref.number}`, {
    method: "GET",
    headers: {
      Accept: "application/vnd.github.diff",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "pr-review-assistant",
    },
  });
  if (!res.ok) throw new Error(`GitHub API returned HTTP ${res.status} for PR #${ref.number}`);
  return res.text();
}
