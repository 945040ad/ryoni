import { ArrowRightIcon, FileTextIcon, FolderOpenIcon, PlugsConnectedIcon, TerminalWindowIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { ProjectTool, VaultRequest } from "../agent-vault-api";
import type { EngineCall } from "../engine-api";
import { Button } from "../ui/button";
import { ChoiceSelect } from "../ui/choice-select";
import { VaultRoute } from "./vault-forms";

export function ProjectReview({ tool }: { tool: ProjectTool }) {
  return <div className="vault-review">
    <div><FolderOpenIcon /><code>{tool.directory}</code></div>
    <div><TerminalWindowIcon /><code>{tool.command}</code></div>
    {tool.mcpTool && <div><PlugsConnectedIcon /><code>{tool.mcpTool}</code></div>}
  </div>;
}

export function VaultProjectForm({ projects, call, submit, cancel }: {
  projects: string[]; call: EngineCall; submit: (request: VaultRequest) => Promise<boolean>; cancel: () => void;
}) {
  const [directory, setDirectory] = useState(projects[0] ?? "");
  const [command, setCommand] = useState("");
  const [name, setName] = useState("");
  const [mcp, setMcp] = useState(false);
  const [mcpTool, setMcpTool] = useState("");
  const [tools, setTools] = useState<string[]>();
  const [review, setReview] = useState(false);
  const [variable, setVariable] = useState("");
  const [variables, setVariables] = useState<string[]>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [route, setRoute] = useState(false);
  const remote = !!window.ryoni?.currentEnvironment();
  const choices = [...new Set([...projects, directory].filter(Boolean))];
  const tool = { directory, command, variable, mcpTool: mcp ? mcpTool : undefined };
  function select(folder: string) {
    setTools(undefined);
    setReview(false);
    setDirectory(folder);
    setVariables(undefined);
    setError("");
  }
  async function discover() {
    setPending(true);
    setError("");
    try {
      const response = await call({ op: "agent-vault", request: { action: "discover", project: tool } });
      const names = response?.vault?.discoveredTools;
      if (names?.length) setTools(names);
      else setError(response?.botAppError || "No tools found. You can enter an exact tool name instead.");
    } finally { setPending(false); setReview(false); }
  }
  async function readNames() {
    setPending(true);
    setError("");
    try {
      const response = await call({ op: "agent-vault", request: { action: "schema", directory } });
      if (response?.vault?.variables) setVariables(response.vault.variables);
      else setError(response?.botAppError || "Unlock Agent Vault to read variable names.");
    } finally { setPending(false); }
  }
  return <form className="connector-form vault-form" onSubmit={async event => {
    event.preventDefault();
    if (pending) return;
    setError("");
    if (!route) {
      if (!directory) { setError("Choose a project folder first."); return; }
      setRoute(true);
      return;
    }
    const fields = new FormData(event.currentTarget);
    const password = event.currentTarget.elements.namedItem("secret") as HTMLInputElement;
    const secret = password.value;
    password.value = "";
    setPending(true);
    try {
      await submit({ action: "save", input: { name, project: tool, secret, kind: "project", storage: "local",
        endpoint: String(fields.get("endpoint")).trim(), method: fields.get("method") === "POST" ? "POST" : "GET",
        auth: fields.get("auth") === "x-api-key" ? "x-api-key" : "bearer" } });
    } finally { setPending(false); }
  }}>
    <div className="vault-steps"><strong aria-current={!route ? "step" : undefined}>1 · Project tool</strong>
      <ArrowRightIcon /><strong aria-current={route ? "step" : undefined}>2 · Key &amp; destination</strong></div>
    {!route ? <>
      <div className="vault-methods" role="group" aria-label="Tool type">
        <button type="button" disabled={pending} aria-pressed={!mcp} onClick={() => setMcp(false)}><TerminalWindowIcon />Command</button>
        <button type="button" disabled={pending} aria-pressed={mcp} onClick={() => setMcp(true)}><PlugsConnectedIcon />Local MCP</button>
      </div>
      <label>Tool name<input name="name" autoFocus required maxLength={72} placeholder="Release check" value={name} onChange={e => setName(e.target.value)} /></label>
      <div className="vault-picker"><span>{remote ? "Remote project folder" : "Project folder"}</span>
        <div>{remote ? <input aria-label="Remote project folder" disabled={pending} required placeholder="/home/owner/project" value={directory} onChange={e => select(e.target.value)} /> :
          <><ChoiceSelect aria-label="Project folder" disabled={pending || !choices.length} value={directory} onValueChange={select}>
            {choices.map(path => <option value={path} key={path}>{(path.split("/").filter(Boolean).at(-1) ?? path) + "  ·  " + path}</option>)}</ChoiceSelect>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={async () => {
              const picked = await window.ryoni?.selectOmpDirectory();
              if (picked) select(picked);
            }}><FolderOpenIcon />Browse</Button></>}</div>
      </div>
      <label>{mcp ? "Start command for the stdio server" : "Command"}<input name="command" className="vault-mono" required maxLength={1024}
        spellCheck={false} disabled={pending} value={command} onChange={e => { setCommand(e.target.value); setReview(false); setTools(undefined); }} placeholder={mcp ? "node tools/server.mjs" : "node scripts/check.mjs"} /></label>
      {mcp && <div className="vault-picker"><span>Allowed MCP tool</span>
        <div><input name="mcpTool" aria-label="Allowed MCP tool" required className="vault-mono" maxLength={128} placeholder="list_releases"
          value={mcpTool} onChange={e => setMcpTool(e.target.value)} />
          <Button type="button" size="sm" variant="outline" disabled={pending || !command.trim() || !directory} onClick={() => setReview(!review)}>
            {review ? "Hide" : "Find tools"}</Button></div>
        {review && <div className="vault-review">
          <small>Start this server with your file permissions to read tool names. No saved key will be shared.</small>
          <Button type="button" size="sm" disabled={pending} onClick={() => void discover()}>{pending ? "Starting…" : "Start and list"}</Button>
        </div>}
        {tools && <div className="vault-variables">{tools.map(tool => <button key={tool} type="button" aria-pressed={tool === mcpTool}
          onClick={() => setMcpTool(tool)}>{tool}</button>)}</div>}
      </div>}
      <p className="connector-note">Use a trusted, proxy-aware tool. Commands run with your file permissions and no shell expansion. Keep keys out of arguments.</p>
    </> : <>
      <ProjectReview tool={tool} />
      <div className="vault-picker">
        <span>Environment variable</span><div>
          <input name="variable" className="vault-mono" aria-label="Environment variable" spellCheck={false} required autoFocus
            placeholder="RELEASE_API_KEY" value={variable} onChange={e => setVariable(e.target.value.trim())} />
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void readNames()}><FileTextIcon />Read names</Button></div>
        {variables && (variables.length ? <div className="vault-variables">{variables.map(key =>
          <button type="button" key={key} aria-pressed={key === variable} onClick={() => setVariable(key)}>{key}</button>)}</div> :
          <small>No key names found. Enter a name like SERVICE_TOKEN.</small>)}
        {!variables && <small>Read names from .env.schema without loading values or plugins.</small>}
      </div>
      <VaultRoute />
      <label>Project key<input name="secret" type="password" required autoComplete="new-password" maxLength={8000} /></label>
      <p className="connector-note">Varlock supplies a placeholder and inserts your key on matching public HTTPS requests. Direct connections can bypass the proxy.</p>
    </>}
    {error && <p className="connector-error" role="alert">{error}</p>}
    <div className="connector-form-actions">
      <Button type="button" variant="ghost-muted" size="sm" disabled={pending} onClick={() => route ? setRoute(false) : cancel()}>{route ? "Back" : "Cancel"}</Button>
      <Button type="submit" disabled={pending} size="sm">{pending ? "Please wait…" : route ? "Save project tool" : "Continue"}</Button>
    </div>
  </form>;
}
