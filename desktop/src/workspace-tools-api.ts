export type WorkspaceDiffScope = "working" | "branch";

export interface WorkspaceDiffFile {
  path: string;
  previousPath?: string;
  status: "modified" | "added" | "deleted" | "renamed" | "untracked";
  added: number;
  removed: number;
  binary?: boolean;
  patch?: string;
  truncated?: boolean;
}

export interface WorkspaceDiff {
  repository: boolean;
  scope: WorkspaceDiffScope;
  branch?: string;
  base?: string;
  added: number;
  removed: number;
  files: WorkspaceDiffFile[];
  more?: number;
}

export interface WorkspaceFileList { files: string[]; more?: boolean }

export interface WorkspaceFile {
  path: string;
  size: number;
  text?: string;
  image?: string;
  reason?: string;
}

export interface TerminalInfo { id: string; cwd: string; title: string; exited?: boolean }

export type WorkspaceToolsRequest =
  | { op: "workspace-diff"; cwd: string; scope: WorkspaceDiffScope }
  | { op: "workspace-files"; cwd: string }
  | { op: "workspace-file"; cwd: string; path: string }
  | { op: "terminal-open"; cwd: string; cols: number; rows: number }
  | { op: "terminal-input"; terminalId: string; data: string }
  | { op: "terminal-resize"; terminalId: string; cols: number; rows: number }
  | { op: "terminal-close"; terminalId: string };

export interface WorkspaceToolsReply {
  workspaceDiff?: WorkspaceDiff;
  workspaceFiles?: WorkspaceFileList;
  workspaceFile?: WorkspaceFile;
  terminal?: TerminalInfo;
}

/** One frame of a terminal's output. `replay` is the kept scrollback, sent once on attach. */
export interface TerminalFrame { data?: string; replay?: string; exited?: boolean; code?: number | null }
