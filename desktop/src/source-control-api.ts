export type ForgeKind = "issues" | "pulls";
export type ForgeState = "open" | "closed" | "merged" | "all";
export type ForgeTab = "conversation" | "checks" | "files" | "commits";

export interface ForgeRepository {
  owner: string;
  name: string;
  url: string;
  defaultBranch?: string;
}

export interface ForgeCheckout { cwd: string; repository: ForgeRepository }
export interface ForgeDiscovery { root: string; repositories: ForgeCheckout[]; incomplete: boolean }

export interface ForgeLabel { name: string; color?: string }
export interface ForgeCheckSummary { state: "passing" | "failing" | "pending" | "none"; total: number }

export interface ForgeItem {
  number: number;
  title: string;
  url: string;
  state: Exclude<ForgeState, "all">;
  author: string;
  updated: string;
  labels: ForgeLabel[];
  assignees: string[];
  comments: number;
  draft?: boolean;
  project?: string;
  repository: ForgeRepository;
  reviewers?: string[];
  avatars?: Record<string, string>;
  checks?: ForgeCheckSummary;
  mergeState?: string;
  reviewDecision?: string;
  stateReason?: "completed" | "not_planned" | "reopened";
}

export interface ForgeDetail extends ForgeItem {
  body: string;
  created: string;
  base?: string;
  head?: string;
  headSha?: string;
  mergeable?: boolean;
  additions?: number;
  deletions?: number;
  changedFiles?: number;
  requestedReviewers: string[];
}

export interface ForgeComment {
  id: string;
  author: string;
  body: string;
  at: string;
  url?: string;
  state?: string;
  path?: string;
}

export interface ForgeFile { name: string; status: string; additions: number; deletions: number; patch?: string }
export interface ForgeCommit { sha: string; author: string; title: string; at?: string; url?: string }
export interface ForgeCheck { name: string; status: string; result?: string; url?: string; output?: string; run?: number }
export interface ForgeReference { number: number; title: string; url: string; kind: ForgeKind }

export interface ForgePage {
  warnings?: string[];
  accessibleTotal?: number;
  project?: string;
  repository: ForgeRepository;
  items: ForgeItem[];
  total: number;
  more: boolean;
  pageSize?: number;
}

export interface ForgeContent {
  comments?: ForgeComment[];
  files?: ForgeFile[];
  commits?: ForgeCommit[];
  checks?: ForgeCheck[];
  references?: ForgeReference[];
  more?: boolean;
}

export type ForgeChange =
  | { action: "new-issue"; title: string; body: string }
  | { action: "new-pull"; title: string; body: string; head: string; base: string; draft: boolean }
  | { action: "edit"; title: string; body: string }
  | { action: "comment"; body: string }
  | { action: "state"; state: "open" | "closed"; reason?: "completed" | "not_planned" | "reopened" }
  | { action: "labels"; labels: string[] }
  | { action: "assignees" | "reviewers"; logins: string[] }
  | { action: "review"; decision: "COMMENT" | "APPROVE" | "REQUEST_CHANGES"; body: string }
  | { action: "line-comment"; body: string; path: string; line: number; side: "LEFT" | "RIGHT"; sha: string }
  | { action: "merge"; method: "merge" | "squash" | "rebase"; sha: string }
  | { action: "draft"; draft: boolean }
  | { action: "update-branch"; sha: string }
  | { action: "rerun-checks"; run: number };

type ForgeTarget = { cwd: string; expectedRepository: string };

export type ForgeRequest =
  | { op: "forge-discover"; cwd: string }
  | { op: "forge-list"; cwd: string; refresh?: boolean; projects?: string[]; expectedRepositories?: Record<string, string>;
      kind: ForgeKind; state: ForgeState; query: string; page: number; author?: string; label?: string; assignee?: string; reviewedBy?: string }
  | { op: "forge-image"; url: string }
  | (ForgeTarget & { op: "forge-worktree"; kind: ForgeKind; number: number })
  | (ForgeTarget & { op: "forge-detail"; kind: ForgeKind; number: number })
  | (ForgeTarget & { op: "forge-content"; kind: ForgeKind; number: number; tab: ForgeTab; page?: number })
  | (ForgeTarget & { op: "forge-options" })
  | (ForgeTarget & { op: "forge-change"; kind: ForgeKind; number?: number; change: ForgeChange });

export interface ForgeReply {
  forgeDiscovery?: ForgeDiscovery;
  forgePage?: ForgePage;
  forgeDetail?: ForgeDetail;
  forgeContent?: ForgeContent;
  forgeOptions?: { repository: ForgeRepository; labels: ForgeLabel[]; people: string[]; branch?: string };
  forgeChanged?: { number: number; url?: string };
  forgeError?: string;
  forgeImage?: string;
  forgeWorktree?: string;
}
