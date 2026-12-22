import { useContext, useEffect, useState } from "react";
import { useRyokuHost } from "../../integrations/ryoku/use-ryoku-native";
import { Button } from "../../ui/button";
import { ShownContext } from "../shown-media";

export function FileResultActions({ path }: { path: string }) {
  const { chatId, threadId } = useContext(ShownContext) ?? {};
  const host = useRyokuHost();
  const bridge = host.status?.shell && !window.ryoni?.currentEnvironment() ? window.ryoni : undefined;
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
    {failed && <span role="alert">Could not open this file.</span>}
  </div>;
}
