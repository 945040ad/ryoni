import { ArrowUpIcon, DiscIcon, FolderSimpleIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { RemoteFolderList, RemoteFolderRequest } from "../ssh-environment-api";
import { Button } from "../ui/button";
import { Overlay } from "../ui/overlay";

function RemoteFolderView({ request, close }: { request: RemoteFolderRequest; close(path?: string): void }) {
  const iso = request.kind === "iso";
  const [selected, setSelected] = useState<string>();
  const [list, setList] = useState<RemoteFolderList>();
  const [path, setPath] = useState(request.path ?? "");
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const current = useRef(0);
  async function browse(directory?: string) {
    const attempt = ++current.current;
    setBusy(true); setError("");
    try {
      const next = await window.ryoni?.remoteFolders(directory, iso ? "iso" : undefined);
      if (next && current.current === attempt) { setList(next); setPath(next.path); setSelected(next.selected); }
    } catch {
      if (current.current === attempt) setError("Could not open the folder. Check the path and permissions on the host.");
    } finally {
      if (current.current === attempt) setBusy(false);
    }
  }
  useEffect(() => { void browse(request.path); }, [request.path]);
  const visible = (name: string) => hidden || !name.startsWith(".");
  const inside = (name: string) => (list?.path ?? "").replace(/\/$/, "") + "/" + name;
  return <Overlay title={request.readOnly ? "Remote workspace" : iso ? "Choose a remote ISO" : "Choose a remote folder"}
    description={window.ryoni?.currentEnvironment()?.target} open close={() => close()}
    footer={<><Button variant="ghost-muted" size="sm" onClick={() => close()}>{request.readOnly ? "Close" : "Cancel"}</Button>
      {!request.readOnly && <Button size="sm" disabled={!list || busy || !!error || iso && !selected} onClick={() => close(iso ? selected : list?.path)}>{iso ? "Use this ISO" : "Use this folder"}</Button>}</>}>
    <form className="remote-folder-location" onSubmit={event => { event.preventDefault(); void browse(path); }}>
      <Button size="icon-sm" type="button" variant="outline" aria-label="Parent folder" disabled={!list || list.parent === list.path || busy}
        onClick={() => void browse(list?.parent)}><ArrowUpIcon /></Button>
      <input aria-label="Remote path" placeholder="/home/user/projects" value={path} disabled={busy} onChange={event => setPath(event.target.value)} />
      <Button size="sm" type="submit" variant="outline" disabled={busy || !path.startsWith("/")}>Go</Button>
    </form>
    <label className="remote-folder-hidden"><input type="checkbox" checked={hidden} onChange={event => setHidden(event.target.checked)} /> {iso ? "Show hidden items" : "Show hidden folders"}</label>
    {error && <p className="environment-error" role="alert">{error}</p>}
    <div className="remote-folder-list" aria-busy={busy}>
      {list?.folders.filter(visible).map(name => <Button key={name} size="sm" variant="ghost-muted"
        onClick={() => void browse(inside(name))}><FolderSimpleIcon />{name}</Button>)}
      {iso && list?.images?.filter(visible).map(name => <Button key={name} size="sm"
        aria-pressed={selected === inside(name)} variant={selected === inside(name) ? "secondary" : "ghost-muted"}
        onClick={() => setSelected(inside(name))}><DiscIcon />{name}</Button>)}
      {!error && (busy ? <p role="status">Reading folders…</p> : !list?.folders.some(visible) && !list?.images?.some(visible) &&
        <p>{iso ? "No ISO files or subfolders" : "No subfolders"}</p>)}
    </div>
  </Overlay>;
}

export function RemoteFolderPicker() {
  const [request, setRequest] = useState<RemoteFolderRequest>();
  useEffect(() => window.ryoni?.onRemoteFolder(setRequest), []);
  if (!request) return null;
  return <RemoteFolderView key={request.id} request={request} close={path => {
    window.ryoni?.remoteFolderResult(request.id, path);
    setRequest(undefined);
  }} />;
}
