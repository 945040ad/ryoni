import { FileCodeIcon } from "@phosphor-icons/react";
import { useContext, type ReactNode } from "react";
import { parseRyoniChatLink } from "../../chat-links-api";
import { chatBrowserUrl, projectCitation } from "../../chat/transcript-api";
import { ShownContext } from "../shown-media";
import { CopyControl } from "./message-code";
import { ryokuPages, ryokuSettingsLink } from "../../integrations/ryoku/ryoku-native-api";
import { useRyokuHost } from "../../integrations/ryoku/use-ryoku-native";
import { Button } from "../../ui/button";
import { useState } from "react";
import type { RyokuPage } from "../../integrations/ryoku/ryoku-native-api";

export function RyokuSettingsButton({ page }: { page: RyokuPage }) {
  const host = useRyokuHost();
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle");
  const name = ryokuPages[page];
  // A desktop this machine does not run used to drop the button out of the answer in silence.
  if (!window.ryoni || !host.status) return null;
  if (!host.status.shell) return <span className="answer-action-note" role="note">{name} is a Ryoku desktop page, and this device is not running Ryoku.</span>;
  return <>
    <Button type="button" size="xs" variant="outline" className="answer-action" disabled={state === "opening"} onClick={() => {
      setState("opening");
      void window.ryoni!.engine({ op: "ryoku-settings", page }).then(
        () => setState("idle"), () => setState("failed"));
    }}>{state === "opening" ? `Opening ${name}…` : `Open ${name}`}</Button>
    {state === "failed" && <span className="answer-action-note" role="alert"> Ryoku did not open {name}. Check that the desktop is running, then try again.</span>}
  </>;
}

export function SourceLink({ url, title, children, describedBy }: { url: string; title?: string; children: ReactNode; describedBy?: string }) {
  const browse = useContext(ShownContext)?.browse;
  const host = new URL(url).hostname;
  const label = title ? `Copy source link for ${title}` : `Copy link ${host}`;
  const className = title ? "omp-source-button" : "omp-inline-source";
  if (!browse) return <CopyControl value={url} label={label} className={className} describedBy={describedBy}>{children}</CopyControl>;
  return <>
    <button type="button" className={className} aria-label={`Open ${title ?? (typeof children === "string" ? children : "link")} in browser at ${host}`}
      aria-describedby={describedBy} title={`Open in this chat’s browser · ${url}`} onClick={() => browse(url)}>
      {children}
    </button>
    <CopyControl value={url} label={label} className={title ? "message-copy" : "inline-link-copy"} />
  </>;
}

export function MessageLink({ href, children }: { href?: string; children?: ReactNode }) {
  const project = useContext(ShownContext)?.project;
  const page = ryokuSettingsLink(href);
  if (page) return <RyokuSettingsButton page={page} />;
  const thread = href && parseRyoniChatLink(href);
  if (thread) return <button type="button" className="omp-inline-source" onClick={() => window.dispatchEvent(new CustomEvent("ryoni:open-thread", { detail: thread }))}>{children}</button>;
  const url = chatBrowserUrl(href);
  if (url) return <SourceLink url={url}>{children}</SourceLink>;
  const file = project && projectCitation(href, project.cwd);
  return file ? <button type="button" className="omp-inline-source" title={`Open ${file.path}${file.line ? ` at line ${file.line}` : ""}`}
    onClick={() => project.open(file.path, file.line)}><FileCodeIcon size={13} />{children}</button> : <>{children}</>;
}
