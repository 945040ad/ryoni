import type { Message } from "../model";
import type { ChatImageRef } from "../chat-images-api";
import type { ShownMedia } from "../shown-media-api";

export type OmpActivityState = "running" | "complete" | "error" | "cancelled";

export interface OmpSource {
  url: string;
  title: string;
}

export interface ProwlReference {
  path: string;
  start?: number;
  end?: number;
}

export interface ProwlActivity {
  operation?: string;
  references?: ProwlReference[];
  more?: boolean;
  empty?: boolean;
  error?: string;
}

export interface OmpActivity {
  id: string;
  kind: "tool" | "subagent" | "reasoning";
  name: string;
  state: OmpActivityState;
  summary?: string;
  provider?: string;
  startedAt?: number;
  endedAt?: number;
  mode?: "help" | "execute";
  sources?: OmpSource[];
  prowl?: ProwlActivity;
  visual?: "browser" | "computer" | "machine";
  images?: ChatImageRef[];
  shown?: ShownMedia;
  children?: OmpActivity[];
}

export type OmpOutputPart =
  | { id: string; kind: "text" | "thinking"; text: string }
  | { id: string; kind: "activity"; activity: OmpActivity }
  | { id: string; kind: "prompt"; message: OmpTranscriptMessage };

export interface OmpTranscriptMessage extends Message {
  activity?: OmpActivity[];
  sequence?: ({ kind: "text"; text: string } | { kind: "activity"; id: string })[];
  promptId?: string;
  /** When OMP finished writing the message. `at` is when it started. */
  endedAt?: number;
}

const secretPath = /(?:sk-[\w-]{12,}|gh[pousr]_[\w]{12,}|github_pat_[\w_]{12,}|AKIA[A-Z0-9]{16}|eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]+|[A-Za-z0-9_%=-]{65,})/;

export function ompSourceUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2500) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || secretPath.test(url.pathname)) return undefined;
    url.search = "";
    url.hash = "";
    return url.href;
  } catch { return undefined; }
}
