export interface OmpWorkspacePort {
  port: number;
  agent?: boolean;
  ipv6?: boolean;
  name?: string;
}

export interface OmpWorkspaceChange {
  path: string;
  previousPath?: string;
  added: number;
  removed: number;
  binary?: boolean;
}

export interface OmpWorkspaceStatus {
  cwd: string;
  hostname: string;
  load?: { load1: number; cores: number; memory: number; disk?: number };
  scripts?: string[];
  git?: {
    origin?: string;
    branch?: string;
    upstream?: string;
    worktrees?: number;
    commit?: { hash: string; subject: string };
    changes?: { count: number; added: number; removed: number; files: OmpWorkspaceChange[] };
  };
  ports: OmpWorkspacePort[];
}

export type OmpWorkspaceStatusRequest = { op: "omp-workspace-status"; cwd: string; chatId?: string; refresh?: boolean };

export interface OmpWorkspaceStatusReply {
  ompWorkspaceStatus?: OmpWorkspaceStatus;
}
