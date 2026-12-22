import { useContext, useEffect, useState } from "react";
import { Button } from "../../ui/button";
import { ShownContext } from "../shown-media";

/** Shown when no app took the file: the path stays readable and copyable. */
export function OpenFailedNote({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard.writeText(path).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => undefined);
  return <div className="omp-file-result-failed" role="alert">
    <span>Could not open it here.</span>
    <code>{path}</code>
    <Button type="button" variant="ghost" size="xs" onClick={copy}>{copied ? "Copied" : "Copy path"}</Button>
  </div>;
}

export function FileResultActions({ path }: { path: string }) {
  const { chatId, threadId } = useContext(ShownContext) ?? {};
  const bridge = typeof window === "undefined" || window.ryoni?.currentEnvironment() ? undefined : window.ryoni;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setReady(false);
    setFailed(false);
    if (!chatId && !threadId) return;
    void bridge?.engine({ op: "ryoku-result-file", action: "check", path, chatId, threadId })
      .then(reply => { if (live) setReady(reply.ryokuResultFile === true); }, () => undefined);
    return () => { live = false; };
  }, [bridge, chatId, threadId, path]);
  if (!bridge || !ready) return null;
  async function open(action: "files" | "editor") {
    const reply = await bridge?.engine({ op: "ryoku-result-file", action, path, chatId, threadId }).catch(() => undefined);
    setFailed(reply?.ryokuResultFile !== true);
  }
  return <div className="row-actions omp-file-result-actions">
    <Button type="button" variant="ghost" size="xs" onClick={() => void open("files")}>Show in Files</Button>
    <Button type="button" variant="ghost" size="xs" onClick={() => void open("editor")}>Open</Button>
    {path.startsWith("/") && <code className="omp-file-result-path">{path}</code>}
    {failed && <OpenFailedNote path={path} />}
  </div>;
}
