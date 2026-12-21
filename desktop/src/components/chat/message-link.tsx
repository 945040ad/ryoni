import { FileCodeIcon } from "@phosphor-icons/react";
import { useContext, type ReactNode } from "react";
import { parseRyoniChatLink } from "../../chat-links-api";
import { chatBrowserUrl, projectCitation } from "../../chat/transcript-api";
import { ShownContext } from "../shown-media";
import { CopyControl } from "./message-code";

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
  const thread = href && parseRyoniChatLink(href);
  if (thread) return <button type="button" className="omp-inline-source" onClick={() => window.dispatchEvent(new CustomEvent("ryoni:open-thread", { detail: thread }))}>{children}</button>;
  const url = chatBrowserUrl(href);
  if (url) return <SourceLink url={url}>{children}</SourceLink>;
  const file = project && projectCitation(href, project.cwd);
  return file ? <button type="button" className="omp-inline-source" title={`Open ${file.path}${file.line ? ` at line ${file.line}` : ""}`}
    onClick={() => project.open(file.path, file.line)}><FileCodeIcon size={13} />{children}</button> : <>{children}</>;
}
