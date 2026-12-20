import { FolderOpenIcon, XIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "../ui/button";

export function BotFolder({ project, change }: { project?: string; change: (project?: string) => void }) {
  const [problem, setProblem] = useState("");
  async function browse() {
    setProblem("");
    try {
      const folder = await window.ryoni?.selectOmpDirectory();
      if (folder) change(folder);
    } catch { setProblem("Could not open the folder picker. Try again."); }
  }
  return <div className="bot-folder">
    <FolderOpenIcon size={18} />
    <div><strong title={project}>{project || "Private bot folder"}</strong>
      <small>{project ? "Chat tools start here. Memory and conversations stay with this bot." :
        "Ready to use. Choose a project only if this bot should work in it."}</small>
      {problem && <small role="alert">{problem}</small>}</div>
    <Button size="xs" type="button" variant="outline" onClick={() => void browse()}>{project ? "Change folder" : "Choose project"}</Button>
    {project && <Button size="icon-xs" type="button" variant="ghost-muted" title="Use private bot folder" aria-label="Use private bot folder"
      onClick={() => change(undefined)}><XIcon /></Button>}
  </div>;
}
