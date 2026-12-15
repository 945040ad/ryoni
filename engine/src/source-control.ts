import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { engineHome } from "./paths";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ForgeChange, ForgeCheckout, ForgeComment, ForgeDetail, ForgeItem, ForgeKind, ForgeReply, ForgeRepository, ForgeRequest } from "../../desktop/src/source-control-api";
import { projectDirectory } from "./projects/projects";
import { forgeImage } from "./forge-images";
import { discoverRepositories } from "./forge-discovery";

const exec = promisify(execFile);
const perPage = 30;
const searchLimit = 1000;
const invalidRemote = "This project needs a GitHub origin to show issues and pull requests.";
const changedRemote = "A project’s GitHub origin changed. Refresh the project list before continuing.";
const matchesOrigin = (repo: ForgeRepository, expected: string) =>
  typeof expected === "string" && repo.url.toLowerCase() === expected.toLowerCase();
const namePattern = /^[a-z0-9_.-]{1,100}$/i;
const loginPattern = /^(?:[a-z0-9]|[a-z0-9][a-z0-9-]{0,37}[a-z0-9])$/i;
const shaPattern = /^[0-9a-f]{40}$/i;
class ForgeError extends Error {}
class SearchScopeError extends ForgeError {}
class GitHubUnavailable extends ForgeError {}
type Row = Record<string, unknown>;
const record = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const list = (value: unknown): Row[] => Array.isArray(value) ? value.map(record) : [];
const text = (value: unknown, limit = 200) => typeof value === "string" ? value.slice(0, limit) : "";
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
const user = (value: unknown) => text(record(value).login, 100);
const validNumber = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const cache = new Map<string, { until: number; value: Promise<unknown> }>();

async function localGit(cwd: string, args: string[]) {
  const { stdout } = await exec("git", ["-C", cwd, ...args], { timeout: 2200, maxBuffer: 65_536 });
  return stdout.trim();
}

export async function resolveRepository(input: string, exact = false): Promise<ForgeCheckout> {
  const cwd = await projectDirectory(input);
  const origin = await localGit(cwd, [...(exact ? ["--git-dir=.git"] : []), "config", "--local", "--get", "remote.origin.url"]).catch(() => "");
  let target: string;
  const ssh = /^(?:git@)?github\.com:([^\s]+)$/i.exec(origin);
  if (ssh) target = ssh[1];
  else {
    try {
      const url = new URL(origin);
      if (!["https:", "http:", "ssh:", "git:"].includes(url.protocol) || url.hostname !== "github.com" || url.port) throw new Error();
      target = url.pathname.replace(/^\//, "");
    } catch { throw new ForgeError(invalidRemote); }
  }
  const parts = target.replace(/\/$/, "").replace(/\.git$/i, "").split("/");
  if (parts.length !== 2 || !loginPattern.test(parts[0]) || parts.some(part => !namePattern.test(part) || part === "." || part === "..")) throw new ForgeError(invalidRemote);
  const [owner, name] = parts;
  return { cwd, repository: { owner, name, url: `https://github.com/${owner}/${name}` } };
}

function externalUrl(value: unknown) {
  const raw = text(value, 2048);
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}

export function githubRequest(endpoint: string, method = "GET", payload?: object, timeout = 14_000) {
  const args = ["api", "--hostname", "github.com", "--method", method, "-H", "Accept: application/vnd.github+json"];
  if (payload) args.push("--input", "-");
  args.push("--", endpoint);
  return new Promise<unknown>((resolve, reject) => {
    const processEnv = { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_PAGER: "cat" };
    const child = execFile("gh", args, { timeout, maxBuffer: 10 * 1024 * 1024, env: processEnv }, (error, stdout, stderr) => {
      if (error) {
        const message = typeof stderr === "string" ? stderr : "";
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return reject(new GitHubUnavailable("GitHub CLI is unavailable on this installation."));
        if (/gh auth login|authentication|HTTP 401/i.test(message)) return reject(new GitHubUnavailable("Sign in to GitHub with an account that has access to this repository."));
        if (/rate limit|HTTP 429/i.test(message)) return reject(new GitHubUnavailable("GitHub’s rate limit was reached. Try again in a moment."));
        if (endpoint.startsWith("search/issues?") && /HTTP (403|404|422|451)/i.test(message)) {
          reject(new SearchScopeError("GitHub could not search this repository. Check its permissions and your filters."));
          return;
        }
        const explanation = /HTTP 403|HTTP 404/i.test(message) ? "GitHub could not grant access to this repository or item."
          : /HTTP 409|HTTP 405|HTTP 422/i.test(message) ? "GitHub rejected the change. Check the latest branch, permissions, and item status."
          : /HTTP 451/i.test(message) ? "GitHub restricted access to this repository."
          : "GitHub could not complete the request. Check the connection and try again.";
        reject(new ForgeError(explanation));
        return;
      }
      try {
        const value: unknown = stdout.trim() ? JSON.parse(stdout) : {};
        if (list(record(value).errors).length) { reject(new ForgeError("GitHub refused the requested action.")); return; }
        resolve(value);
      } catch { reject(new ForgeError("GitHub returned an incomplete response.")); }
    });
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(payload ? JSON.stringify(payload) : undefined);
  });
}

function read(endpoint: string, ttl = 7000, timeout?: number) {
  const current = cache.get(endpoint);
  if (current && current.until > Date.now()) return current.value;
  const value = githubRequest(endpoint, "GET", undefined, timeout).catch(error => {
    if (cache.get(endpoint)?.value === value) cache.delete(endpoint);
    throw error;
  });
  cache.set(endpoint, { until: Date.now() + ttl, value });
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  return value;
}

const endpoint = (repo: ForgeRepository) => `repos/${repo.owner}/${repo.name}`;
const refPath = (repo: ForgeRepository, kind: ForgeKind, id: number) => `${endpoint(repo)}/${kind}/${id}`;
const pageQuery = (page?: number) => `per_page=${perPage}&page=${validNumber(page) ? Math.min(page!, 100) : 1}`;
const quote = (value: string) => `"${value.replace(/["\\\r\n]/g, " ").trim()}"`;

function labels(value: unknown) {
  return list(value).map(item => ({ name: text(item.name, 80), color: /^[0-9a-f]{6}$/i.test(text(item.color)) ? text(item.color) : undefined }))
    .filter(item => item.name);
}

function avatars(rows: Row[]) {
  return Object.fromEntries(rows.flatMap(row => {
    const name = text(row.login, 100), avatar = externalUrl(row.avatar_url ?? row.avatarUrl);
    return name && avatar && new URL(avatar).hostname === "avatars.githubusercontent.com" ? [[name, avatar]] : [];
  }));
}

function item(row: Row, repo: ForgeRepository, kind: ForgeKind): ForgeItem {
  const id = number(row.number);
  return { number: id, title: text(row.title, 300), url: `${repo.url}/${kind === "issues" ? "issues" : "pull"}/${id}`,
    state: row.merged === true || record(row.pull_request).merged_at ? "merged" : row.state === "closed" ? "closed" : "open",
    author: user(row.user), updated: text(row.updated_at), labels: labels(row.labels), assignees: list(row.assignees).map(user).filter(Boolean),
    comments: number(row.comments), draft: row.draft === true, repository: repo, avatars: avatars([record(row.user), ...list(row.assignees)]),
    stateReason: row.state_reason === "completed" || row.state_reason === "not_planned" || row.state_reason === "reopened" ? row.state_reason : undefined };
}

function detail(row: Row, repo: ForgeRepository, kind: ForgeKind): ForgeDetail {
  return { ...item(row, repo, kind), created: text(row.created_at), body: text(row.body, 64_000),
    base: text(record(row.base).ref) || undefined, head: text(record(row.head).ref) || undefined,
    headSha: text(record(row.head).sha) || undefined, mergeable: typeof row.mergeable === "boolean" ? row.mergeable : undefined,
    additions: kind === "pulls" ? number(row.additions) : undefined, deletions: kind === "pulls" ? number(row.deletions) : undefined,
    changedFiles: kind === "pulls" ? number(row.changed_files) : undefined,
    mergeState: text(row.mergeable_state, 25) || undefined,
    requestedReviewers: list(row.requested_reviewers).map(user).filter(Boolean) };
}

async function pullMetadata(ids: string[], timeout: number) {
  if (!ids.length || timeout <= 0) return new Map<string, Row>();
  const query = `query($ids:[ID!]!) { nodes(ids:$ids) { ... on PullRequest { id isDraft merged mergeStateStatus reviewDecision
    reviewRequests(first:12) { nodes { requestedReviewer { ... on User { login avatarUrl(size:40) } ... on Team { slug } } } }
    commits(last:1) { nodes { commit { statusCheckRollup { state contexts(first:1){ totalCount } } } } } } } }`;
  const response = await githubRequest("graphql", "POST", { query, variables: { ids } }, timeout).catch(() => undefined);
  return new Map(list(record(record(response).data).nodes).map(row => [text(row.id, 120), row]));
}

function mergePullMetadata(row: Row, base: ForgeItem): ForgeItem {
  const tip = list(record(row.commits).nodes)[0];
  const rollup = record(record(tip?.commit).statusCheckRollup);
  const total = number(record(rollup.contexts).totalCount);
  const checkState = rollup.state === "SUCCESS" ? "passing" : rollup.state === "FAILURE" || rollup.state === "ERROR" ? "failing" : total ? "pending" : "none";
  const reviewers = list(record(row.reviewRequests).nodes).map(entry => record(entry.requestedReviewer));
  return { ...base, state: row.merged === true ? "merged" : base.state, draft: typeof row.isDraft === "boolean" ? row.isDraft : base.draft,
    mergeState: text(row.mergeStateStatus, 25).toLowerCase() || undefined, reviewDecision: text(row.reviewDecision, 30) || undefined,
    reviewers: reviewers.map(entry => text(entry.login ?? entry.slug)).filter(Boolean), avatars: { ...base.avatars, ...avatars(reviewers) },
    checks: { total, state: checkState } };
}

async function fetchList(input: Extract<ForgeRequest, { op: "forge-list" }>): Promise<ForgeReply> {
  // Leave room for a final Git lookup within the 26-second engine transport timeout.
  const until = Date.now() + 23_000;
  const remaining = () => Math.min(14_000, until - Date.now());
  const warnings = new Set<string>();
  const unique = new Map<string, ForgeCheckout>();
  const paths = Array.isArray(input.projects) && input.projects.length ? [...new Set(input.projects)] : [input.cwd];
  for (let i = 0; i < paths.length; i += 8) {
    if (remaining() <= 0) throw new ForgeError("Checking GitHub origins took too long. Choose a smaller folder.");
    const resolved = await Promise.allSettled(paths.slice(i, i + 8).map(path => resolveRepository(path)));
    for (const [index, result] of resolved.entries()) {
      if (result.status === "rejected") { warnings.add("Some folders have no usable GitHub origin."); continue; }
      if (input.expectedRepositories && !matchesOrigin(result.value.repository, input.expectedRepositories[paths[i + index]])) {
        warnings.add(changedRemote);
        continue;
      }
      const key = endpoint(result.value.repository).toLowerCase();
      if (!unique.has(key)) unique.set(key, result.value);
    }
  }
  if (!unique.size) throw new ForgeError(warnings.has(changedRemote) ? changedRemote : invalidRemote);
  const repos = [...unique.values()];
  const q = [input.kind === "issues" ? "is:issue" : "is:pr"];
  if (["open", "closed", "merged"].includes(input.state)) q.push(`is:${input.state}`);
  const query = text(input.query, 130).trim();
  if (query) q.push(quote(query));
  if (typeof input.author === "string" && loginPattern.test(input.author)) q.push(`author:${input.author}`);
  if (typeof input.assignee === "string" && loginPattern.test(input.assignee)) q.push(`assignee:${input.assignee}`);
  if (typeof input.reviewedBy === "string" && loginPattern.test(input.reviewedBy) && input.kind === "pulls") q.push(`review-requested:${input.reviewedBy}`);
  if (typeof input.label === "string" && input.label.trim()) q.push(`label:${quote(input.label.slice(0, 80))}`);
  const requested = validNumber(input.page) ? Math.min(input.page, Math.ceil(searchLimit * repos.length / perPage)) : 1;
  const offset = (requested - 1) * perPage;
  const direct = repos.length === 1;
  const size = direct ? perPage : 100;
  let failure: ForgeError | undefined;
  let blocked: GitHubUnavailable | undefined;
  async function search(group: ForgeCheckout[], page: number) {
    if (blocked) throw blocked;
    const timeout = remaining();
    if (timeout <= 0) throw new ForgeError("GitHub search timed out. Choose a smaller folder or retry.");
    const qualifiers = group.map(({ repository }) => `repo:${repository.owner}/${repository.name}`);
    const suffix = "&q=" + encodeURIComponent([...qualifiers, ...q].join(" "));
    if (input.refresh && (direct || page === 1)) {
      for (const key of cache.keys()) if (key.startsWith("search/issues?") && key.endsWith(suffix)) cache.delete(key);
    }
    const url = `search/issues?sort=updated&order=desc&per_page=${size}&page=${page}${suffix}`;
    const found = record(await read(url, 30_000, timeout).catch(error => {
      if (error instanceof GitHubUnavailable) blocked = error;
      throw error;
    }));
    if (found.incomplete_results) warnings.add("GitHub returned incomplete search results. Retry or narrow your filters.");
    const rows = list(found.items).flatMap(row => {
      const key = text(row.repository_url).replace(/^https:\/\/api\.github\.com\//i, "").toLowerCase();
      const checkout = key ? unique.get(key) : group.length === 1 ? group[0] : undefined;
      if (!checkout || !group.includes(checkout) || !validNumber(row.number)) {
        warnings.add("Some results did not match the selected repositories.");
        return [];
      }
      return [{ row, checkout }];
    });
    return { group, rows, total: number(found.total_count), page, at: 0 };
  }

  type Stream = Awaited<ReturnType<typeof search>>;
  async function open(group: ForgeCheckout[]): Promise<Stream[]> {
    if (blocked) return [];
    try {
      const stream = await search(group, direct ? requested : 1);
      if (stream.total <= searchLimit || group.length === 1) return [stream];
    } catch (error) {
      if (!(error instanceof SearchScopeError) || group.length === 1) {
        failure = error instanceof ForgeError ? error : new ForgeError("GitHub search failed.");
        const repo = group[0].repository;
        warnings.add(group.length === 1 ? `${repo.owner}/${repo.name} • ${failure.message}` : failure.message);
        return [];
      }
    }
    // Split searches that exceed GitHub's limit or contain a rejected repository.
    const mid = Math.ceil(group.length / 2);
    return [...await open(group.slice(0, mid)), ...await open(group.slice(mid))];
  }

  const groups: ForgeCheckout[][] = [];
  let length = 0;
  for (const repo of repos) {
    const chars = endpoint(repo.repository).length;
    if (!groups.length || groups.at(-1)!.length >= 16 || length + chars > 1500) { groups.push([]); length = 0; }
    groups.at(-1)!.push(repo);
    length += chars;
  }
  const streams: Stream[] = [];
  for (let i = 0; i < groups.length; i += 3) {
    streams.push(...(await Promise.all(groups.slice(i, i + 3).map(open))).flat());
  }
  if (!streams.length) throw blocked ?? failure;
  const total = streams.reduce((sum, stream) => sum + stream.total, 0);
  const accessible = streams.reduce((sum, stream) => sum + Math.min(stream.total, searchLimit), 0);
  if (accessible < total) warnings.add("GitHub limits each repository search to 1,000 results. Narrow your filters to see more.");
  const end = Math.min(offset + perPage, accessible);

  // Each search is newest first. Only fetch another page from a stream after using its last item.
  const selected: Stream["rows"] = [];
  for (let index = direct ? offset : 0; index < end; index++) {
    let next: Stream | undefined;
    for (const stream of streams) {
      const candidate = stream.rows[stream.at];
      if (candidate && (!next || text(candidate.row.updated_at) > text(next.rows[next.at].row.updated_at))) next = stream;
    }
    if (!next) break;
    if (index >= offset) selected.push(next.rows[next.at]);
    if (++next.at >= next.rows.length && !direct && next.page * size < Math.min(next.total, searchLimit) && index + 1 < end) {
      try { Object.assign(next, await search(next.group, next.page + 1)); }
      catch (error) { warnings.add(error instanceof ForgeError ? error.message : "GitHub could not load all results."); }
    }
  }
  const ids = selected.map(({ row }) => text(row.node_id, 120));
  const metadata = !blocked && input.kind === "pulls" ? await pullMetadata(ids.filter(Boolean), remaining()) : undefined;
  const first = streams[0].group[0];
  return { forgePage: { repository: first.repository, project: first.cwd, items: selected.map(({ row, checkout }, index) => {
    const base = { ...item(row, checkout.repository, input.kind), project: checkout.cwd };
    const pr = metadata?.get(ids[index]);
    return pr ? mergePullMetadata(pr, base) : base;
  }), total, accessibleTotal: accessible < total ? accessible : undefined, more: accessible > end,
    pageSize: perPage, warnings: [...warnings] } };
}

function comment(row: Row, kind: string): ForgeComment {
  return { id: `${kind}:${number(row.id)}`, body: text(row.body, 32_000), author: user(row.user), at: text(row.created_at ?? row.submitted_at),
    url: externalUrl(row.html_url), state: text(row.state) || undefined, path: text(row.path, 4096) || undefined };
}

function references(value: unknown) {
  const unique = new Map<string, { number: number; title: string; url: string; kind: ForgeKind }>();
  for (const event of list(value)) {
    if (event.event !== "cross-referenced") continue;
    const item = record(record(event.source).issue);
    const url = externalUrl(item.html_url);
    const title = text(item.title, 256), id = number(item.number);
    if (url && new URL(url).hostname === "github.com" && id > 0 && title) {
      unique.set(url, { number: id, title, url, kind: item.pull_request ? "pulls" : "issues" });
    }
  }
  return [...unique.values()];
}

function actionsRun(url: string | undefined, repo: ForgeRepository) {
  if (!url || !url.startsWith(repo.url + "/actions/runs/")) return;
  const match = /\/actions\/runs\/(\d+)(?:\/|$)/.exec(new URL(url).pathname);
  const id = match && Number(match[1]);
  return validNumber(id) ? id as number : undefined;
}

async function content(repo: ForgeRepository, input: Extract<ForgeRequest, { op: "forge-content" }>): Promise<ForgeReply> {
  const path = refPath(repo, input.kind, input.number);
  const page = pageQuery(input.page);
  if (input.tab === "conversation") {
    const issueComments = read(`${refPath(repo, "issues", input.number)}/comments?${page}`).then(list);
    const pull = input.kind === "pulls";
    const [base, reviews, inline, linked] = await Promise.all([issueComments,
      pull ? read(`${path}/reviews?${page}`).then(list) : [],
      pull ? read(`${path}/comments?${page}`).then(list) : [],
      !pull ? read(`${path}/timeline?${page}`).then(references).catch(() => []) : []]);
    return { forgeContent: { comments: [...base.map(row => comment(row, "comment")), ...reviews.map(row => comment(row, "review")),
      ...inline.map(row => comment(row, "inline"))].sort((a, b) => a.at.localeCompare(b.at)),
      references: linked, more: Math.max(base.length, reviews.length, inline.length) >= perPage } };
  }
  if (input.kind !== "pulls") throw new ForgeError("Choose a pull request to review its changes.");
  if (input.tab === "files") {
    const rows = list(await read(`${path}/files?${page}`));
    return { forgeContent: { files: rows.map(row => ({ name: text(row.filename, 4096), status: text(row.status),
      additions: number(row.additions), deletions: number(row.deletions), patch: text(row.patch, 90_000) || undefined })), more: rows.length >= perPage } };
  }
  if (input.tab === "commits") {
    const rows = list(await read(`${path}/commits?${page}`));
    return { forgeContent: { commits: rows.map(row => {
      const commit = record(row.commit), author = record(commit.author);
      return { sha: text(row.sha), author: user(row.author) || text(author.name), title: text(commit.message, 600).split("\n")[0],
        at: text(author.date), url: externalUrl(row.html_url) };
    }), more: rows.length >= perPage } };
  }
  if (input.tab !== "checks") throw new ForgeError("Choose a review tab.");
  const latest = record(await githubRequest(path));
  const sha = text(record(latest.head).sha);
  if (!shaPattern.test(sha)) return { forgeContent: { checks: [] } };
  const prefix = `${endpoint(repo)}/commits/${sha}`;
  const [runs, statuses] = await Promise.allSettled([read(`${prefix}/check-runs?per_page=100`), read(`${prefix}/status?per_page=100`)]);
  if (runs.status === "rejected" && statuses.status === "rejected") throw runs.reason;
  return { forgeContent: { checks: [
    ...list(record(runs.status === "fulfilled" ? runs.value : {}).check_runs).map(row => {
      const url = externalUrl(row.details_url), output = record(row.output);
      return { name: text(row.name), status: text(row.status), result: text(row.conclusion) || undefined, url,
        output: [text(output.summary, 16_000), text(output.text, 16_000)].filter(Boolean).join("\n\n") || undefined,
        run: actionsRun(url, repo) };
    }),
    ...list(record(statuses.status === "fulfilled" ? statuses.value : {}).statuses).map(row => ({ name: text(row.context), status: text(row.state),
      result: text(row.description) || undefined, url: externalUrl(row.target_url) })),
  ] } };
}

function required(value: unknown, what: string, limit = 64_000) {
  const result = text(value, limit).trim();
  if (!result) throw new ForgeError(`Enter ${what}.`);
  return result;
}

function sha(value: unknown) {
  const result = text(value, 40);
  if (!shaPattern.test(result) || value !== result) throw new ForgeError("Reload the pull request before applying that change.");
  return result;
}

function branch(value: unknown) {
  const result = required(value, "a branch", 240);
  if (/^-|^\.|[\s~^:?*\[\\]|\.\.|\/\//.test(result) || result.endsWith("/") || result.endsWith(".lock")) throw new ForgeError("Enter a valid remote branch.");
  return result;
}

function logins(values: unknown) {
  if (!Array.isArray(values) || values.length > 15 || values.some(value => typeof value !== "string" || !loginPattern.test(value))) {
    throw new ForgeError("Enter valid GitHub usernames.");
  }
  return [...new Set(values)];
}

async function writeChange(repo: ForgeRepository, kind: ForgeKind, itemNumber: number | undefined, change: ForgeChange) {
  const project = endpoint(repo);
  if (change.action === "new-issue" && kind === "issues") return githubRequest(`${project}/issues`, "POST", {
    title: required(change.title, "an issue title", 256), body: text(change.body, 64_000),
  });
  if (change.action === "new-pull" && kind === "pulls") return githubRequest(`${project}/pulls`, "POST", {
    title: required(change.title, "a pull request title", 256), body: text(change.body, 64_000),
    head: branch(change.head), base: branch(change.base), draft: change.draft === true,
  });
  if (!validNumber(itemNumber)) throw new ForgeError("Choose an issue or pull request.");
  const id = itemNumber!;
  const path = refPath(repo, kind, id), issue = refPath(repo, "issues", id);
  switch (change.action) {
    case "edit": return githubRequest(path, "PATCH", { title: required(change.title, "a title", 256), body: text(change.body, 64_000) });
    case "comment": return githubRequest(`${issue}/comments`, "POST", { body: required(change.body, "a comment") });
    case "state": {
      if (change.state !== "open" && change.state !== "closed") throw new ForgeError("Choose an item state.");
      const reason = change.state === "open" ? "reopened" : change.reason === "not_planned" ? "not_planned" : "completed";
      return githubRequest(path, "PATCH", { state: change.state, ...(kind === "issues" ? { state_reason: reason } : {}) });
    }
    case "labels": {
      if (!Array.isArray(change.labels) || change.labels.length > 30 || change.labels.some(label => typeof label !== "string" || !label.trim() || label.length > 80)) {
        throw new ForgeError("Choose valid repository labels.");
      }
      return githubRequest(issue, "PATCH", { labels: [...new Set(change.labels)] });
    }
    case "assignees": return githubRequest(issue, "PATCH", { assignees: logins(change.logins) });
  }
  if (kind !== "pulls") throw new ForgeError("Choose a pull request to apply that change.");
  switch (change.action) {
    case "reviewers": return githubRequest(`${path}/requested_reviewers`, "POST", { reviewers: logins(change.logins) });
    case "review": {
      if (!["COMMENT", "APPROVE", "REQUEST_CHANGES"].includes(change.decision)) throw new ForgeError("Choose a review outcome.");
      const body = change.decision === "APPROVE" ? text(change.body) : required(change.body, "a review message");
      return githubRequest(`${path}/reviews`, "POST", { event: change.decision, body });
    }
    case "line-comment": {
      if (!validNumber(change.line) || !["LEFT", "RIGHT"].includes(change.side)) throw new ForgeError("Choose a line in the diff.");
      return githubRequest(`${path}/comments`, "POST", { body: required(change.body, "a review comment"),
        commit_id: sha(change.sha), path: required(change.path, "a file", 4096), line: change.line, side: change.side });
    }
    case "merge": {
      if (!["merge", "squash", "rebase"].includes(change.method)) throw new ForgeError("Choose a merge method.");
      const value = await githubRequest(`${path}/merge`, "PUT", { sha: sha(change.sha), merge_method: change.method });
      if (record(value).merged !== true) throw new ForgeError("GitHub did not merge this pull request.");
      return value;
    }
    case "update-branch": return githubRequest(`${path}/update-branch`, "PUT", { expected_head_sha: sha(change.sha) });
    case "rerun-checks": {
      if (!validNumber(change.run)) throw new ForgeError("Choose a GitHub Actions run.");
      const runPath = `${project}/actions/runs/${change.run}`;
      const [run, pull] = await Promise.all([githubRequest(runPath).then(record), githubRequest(path).then(record)]);
      const headSha = text(record(pull.head).sha);
      const matchesHead = shaPattern.test(headSha) && run.head_sha === headSha;
      if (!matchesHead && !list(run.pull_requests).some(pr => pr.number === id)) {
        throw new ForgeError("This Actions run no longer belongs to the current pull request.");
      }
      return githubRequest(`${runPath}/rerun-failed-jobs`, "POST");
    }
    case "draft": {
      const id = text(record(await githubRequest(path)).node_id);
      if (!id) throw new ForgeError("GitHub did not return a pull request ID.");
      const operation = change.draft ? "convertPullRequestToDraft" : "markPullRequestReadyForReview";
      return githubRequest("graphql", "POST", { query: `mutation Batch($id:ID!){ ${operation}(input:{pullRequestId:$id}){ pullRequest { id isDraft } } }`, variables: { id } });
    }
    default: throw new ForgeError("Choose a valid source control action.");
  }
}

async function startWorktree(cwd: string, repository: ForgeRepository, kind: ForgeKind, number: number) {
  const root = join(engineHome, "source-worktrees");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const key = randomUUID();
  const folder = join(root, `${repository.name.slice(0, 70)}-${kind === "pulls" ? "pr" : "issue"}-${number}-${key.slice(0, 8)}`);
  const reference = `refs/ryoni/workspaces/${key}`;
  const git = (args: string[], timeout = 30_000) => exec("git", ["-C", cwd, "-c", "core.hooksPath=/dev/null", "-c", "protocol.ext.allow=never", ...args], {
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, timeout, maxBuffer: 65_536,
  });
  try {
    if (kind === "pulls") {
      await git(["fetch", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "origin", `refs/pull/${number}/head:${reference}`], 80_000);
    }
    await git(["worktree", "add", "--detach", folder, kind === "pulls" ? reference : "HEAD"]);
    return folder;
  } catch {
    throw new ForgeError(kind === "pulls" ? "Git could not fetch this pull request and create a worktree." : "Git could not create a worktree from this project’s current commit.");
  } finally {
    if (kind === "pulls") await git(["update-ref", "-d", reference]).catch(() => undefined);
  }
}

export async function sourceControl(input: ForgeRequest): Promise<ForgeReply> {
  try {
    if (input.op === "forge-image") return { forgeImage: await forgeImage(input.url) };
    if ("kind" in input && input.kind !== "issues" && input.kind !== "pulls") throw new ForgeError("Choose Issues or Pull requests.");
    if (input.op === "forge-discover") return { forgeDiscovery: await discoverRepositories(input.cwd) };
    if (input.op === "forge-list") return await fetchList(input);
    const { cwd, repository } = await resolveRepository(input.cwd);
    // A removed nested checkout can silently fall back to the enclosing home repository.
    if (!matchesOrigin(repository, input.expectedRepository)) throw new ForgeError(changedRemote);
    if (input.op === "forge-options") {
      const path = endpoint(repository);
      const [meta, availableLabels, people, currentBranch] = await Promise.allSettled([
        read(path, 60_000), read(`${path}/labels?per_page=100`, 60_000), read(`${path}/assignees?per_page=100`, 60_000),
        localGit(cwd, ["branch", "--show-current"]),
      ]);
      if (meta.status === "fulfilled") repository.defaultBranch = text(record(meta.value).default_branch) || undefined;
      return { forgeOptions: { repository, labels: availableLabels.status === "fulfilled" ? labels(availableLabels.value) : [],
        people: people.status === "fulfilled" ? list(people.value).map(user).filter(Boolean) : [],
        branch: currentBranch.status === "fulfilled" ? currentBranch.value : undefined } };
    }
    if (input.op === "forge-change") {
      if (!input.change || typeof input.change !== "object") throw new ForgeError("Choose a source control action.");
      const raw = record(await writeChange(repository, input.kind, input.number, input.change));
      cache.clear();
      return { forgeChanged: { number: input.number ?? number(raw.number), url: externalUrl(raw.html_url) } };
    }
    if (!validNumber(input.number)) throw new ForgeError("Choose an issue or pull request.");
    if (input.op === "forge-worktree") return { forgeWorktree: await startWorktree(cwd, repository, input.kind, input.number) };
    if (input.op === "forge-content") return await content(repository, input);
    const value = record(await githubRequest(refPath(repository, input.kind, input.number)));
    if (input.kind === "issues" && value.pull_request) throw new ForgeError("This item is a pull request.");
    return { forgeDetail: detail(value, repository, input.kind) };
  } catch (error) {
    return { forgeError: error instanceof ForgeError ? error.message : "Ryoni could not access source control for this project." };
  }
}
