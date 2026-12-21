import {
  CaretDownIcon as ChevronDown, FunnelSimpleIcon as ListFilter, ArrowsClockwiseIcon as RefreshCw,
  ArrowCounterClockwiseIcon as RotateCcw, MagnifyingGlassIcon as Search,
} from "@phosphor-icons/react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { EngineCall } from "../../engine-api";
import type { OmpSetting, OmpSettingValue } from "./settings-api";
import { ChoiceSelect } from "../../ui/choice-select";
import { Tooltip } from "../../ui/tooltip";
import { Button } from "../../ui/button";
import { SettingsGroup } from "../../ui/settings-group";
import { Switch } from "../../ui/switch";
import { Textarea } from "../../ui/textarea";
import "./settings.css";

const allCategories = "all";
const categoryOrder = new Map(["appearance", "context", "interaction", "model", "providers", "tools", "tasks", "files", "shell", "memory", "internal"]
  .map((category, index) => [category, index]));
const acronyms: Record<string, string> = { api: "API", cli: "CLI", gpu: "GPU", id: "ID", json: "JSON", lsp: "LSP", mcp: "MCP", omp: "OMP", rpm: "RPM", tui: "TUI", url: "URL" };

function settingLabel(key: string) {
  const words = key.split(".").at(-1)?.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[-_ ]+/) ?? [];
  return words.map((word, index) => acronyms[word.toLowerCase()] ?? (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase())).join(" ");
}

function displayValue(value: OmpSettingValue | undefined) {
  if (value == null) return "Unset";
  if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? "item" : "items"}`;
  if (typeof value === "object") {
    const count = Object.keys(value).length;
    return `${count} ${count === 1 ? "field" : "fields"}`;
  }
  if (typeof value === "boolean") return value ? "On" : "Off";
  return String(value);
}

function SettingValue({ setting, readOnly, saving, pending, change }: {
  setting: OmpSetting;
  readOnly: boolean;
  saving: boolean;
  pending: boolean;
  change: (value: OmpSettingValue) => Promise<boolean>;
}) {
  const { value, type, options } = setting;
  const structured = type === "array" || type === "record" || typeof value === "object" && value !== null;
  const label = settingLabel(setting.key);
  const accessibleLabel = `${label} (${setting.key})`;
  const saved = structured ? JSON.stringify(value ?? (type === "array" ? [] : {}), null, 2) : String(value ?? "");
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);

  if (setting.redacted) return <span className="omp-value-preview">Managed in OMP</span>;
  if (readOnly) return <Tooltip label={displayValue(value)} target={<span className="omp-value-preview">{displayValue(value)}</span>} />;
  if (type === "boolean") return <Switch size="compact" aria-label={accessibleLabel} checked={value === true} aria-disabled={saving}
    pending={pending ? "saving" : undefined} onCheckedChange={next => { if (!saving) void change(next); }} />;
  if (options?.length) return <ChoiceSelect className="omp-setting-select" aria-label={accessibleLabel} disabled={saving}
    value={String(value ?? "")} onValueChange={selectedValue => void change(selectedValue)}>
    {value == null && <option value="" disabled>Select a value</option>}
    {typeof value === "string" && !options.includes(value) && <option value={value}>{value}</option>}
    {options.map(option => <option key={option} value={option}>{option}</option>)}
  </ChoiceSelect>;

  const input = draft ?? saved;
  const dirty = input !== saved;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!dirty || saving) return;
    let next: OmpSettingValue = input;
    if (structured) {
      try { next = JSON.parse(input) as OmpSettingValue; }
      catch { setError("Enter valid JSON."); return; }
      if (type === "array" && !Array.isArray(next)) { setError("Enter a JSON array."); return; }
      if (type === "record" && (!next || Array.isArray(next) || typeof next !== "object")) { setError("Enter a JSON object."); return; }
    } else if (type === "number") {
      next = Number(input);
      if (!input.trim() || !Number.isFinite(next)) { setError("Enter a number."); return; }
    }
    if (await change(next)) { setDraft(undefined); setError(""); setExpanded(false); }
  }

  function edit(value: string) { setDraft(value); setError(""); }
  function cancel() { setDraft(undefined); setError(""); setExpanded(false); }

  if (structured && !expanded) return <div className="omp-complex-value">
    <span className="omp-value-preview">{displayValue(value)}</span>
    <Button size="xs" variant="outline" aria-label={`Edit ${accessibleLabel}`} disabled={saving} onClick={() => setExpanded(true)}>Edit</Button>
  </div>;

  return <form className="omp-value-form" data-expanded={structured || undefined} onSubmit={submit}>
    {structured ? <Textarea autoFocus aria-label={`${accessibleLabel} JSON`} aria-invalid={!!error} className="omp-value-json" rows={7}
      value={input} disabled={saving} spellCheck={false} onChange={event => edit(event.target.value)} />
      : <input aria-label={accessibleLabel} aria-invalid={!!error} type={type === "number" ? "number" : "text"} step="any"
        value={input} disabled={saving} onChange={event => edit(event.target.value)} />}
    {(dirty || structured) && <div className="workspace-actions">
      <Button type="submit" size="xs" variant="secondary" disabled={!dirty || saving} aria-label={`Save ${accessibleLabel}`}>Save</Button>
      <Button size="xs" variant="ghost-muted" disabled={saving} onClick={cancel} aria-label={`Cancel editing ${accessibleLabel}`}>Cancel</Button>
    </div>}
    {error && <small role="alert">{error}</small>}
  </form>;
}

export function OmpSettingsPanel({ call, project }: { call: EngineCall; project?: string }) {
  const [rows, setRows] = useState<OmpSetting[]>();
  const [scope, setScope] = useState<"global" | "project">("global");
  const [category, setCategory] = useState(allCategories);
  const [query, setQuery] = useState("");
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<string>();
  const [resetVersion, setResetVersion] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const projectPath = scope === "project" ? project : undefined;

  useEffect(() => {
    let current = true;
    setRows(undefined);
    setError("");
    setNotice("");
    void call({ op: "omp-settings", project: projectPath }).then(response => {
      if (!current) return;
      if (response?.ompSettings) setRows(response.ompSettings.settings);
      else setError("Could not read settings from OMP.");
    });
    return () => { current = false; };
  }, [call, projectPath]);

  async function refresh() {
    setLoading(true);
    setError("");
    setNotice("");
    const response = await call({ op: "omp-settings", project: projectPath });
    if (response?.ompSettings) setRows(response.ompSettings.settings);
    else setError("Could not refresh OMP settings.");
    setLoading(false);
  }

  async function update(setting: OmpSetting, action: { type: "reset" } | { type: "set"; value: OmpSettingValue }) {
    setSaving(setting.key);
    setNotice("");
    setError("");
    const response = await call(action.type === "reset" ? { op: "omp-setting-reset", key: setting.key }
      : { op: "omp-setting-set", key: setting.key, value: action.value });
    setSaving(undefined);
    if (!response?.ompSettings) {
      setError(`OMP could not ${action.type === "reset" ? "reset" : "save"} ${setting.key}.`);
      return false;
    }
    setRows(response.ompSettings.settings);
    if (action.type === "reset") setResetVersion(values => ({ ...values, [setting.key]: (values[setting.key] ?? 0) + 1 }));
    setNotice(action.type === "reset" ? `Reset ${setting.key}.` : `Saved ${setting.key}.`);
    return true;
  }

  const groups = new Set(rows?.map(setting => setting.category));
  const orderedGroups = [...groups].sort((first, second) => (categoryOrder.get(first) ?? categoryOrder.size)
    - (categoryOrder.get(second) ?? categoryOrder.size));
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const categoryFilter = groups.has(category) ? category : allCategories;
  const matched = rows?.filter(setting => {
    if (categoryFilter !== allCategories && setting.category !== categoryFilter) return false;
    if (onlyChanged && !setting.overridden && !setting.projectOverride) return false;
    const text = [setting.key, settingLabel(setting.key), setting.description, setting.category, setting.options?.join(" ")].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
  const contents = new Map<string, OmpSetting[]>();
  for (const setting of matched ?? []) {
    const group = contents.get(setting.category);
    if (group) group.push(setting);
    else contents.set(setting.category, [setting]);
  }

  return <div className="omp-settings-panel" aria-label="OMP settings" aria-busy={loading || !!saving || (!rows && !error)}>
    <div className="omp-settings-toolbar">
      <label className="omp-settings-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search OMP settings"
        placeholder="Search OMP settings" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <div className="omp-settings-filters">
        <ChoiceSelect className="omp-settings-category" aria-label="Setting category" value={categoryFilter} disabled={!rows}
          onValueChange={selectedValue => setCategory(selectedValue)}>
          <option value={allCategories}>All categories</option>
          {orderedGroups.map(group => <option key={group} value={group}>{settingLabel(group)}</option>)}
        </ChoiceSelect>
        {project && <ChoiceSelect aria-label="Settings scope" value={scope} disabled={!!saving} onValueChange={selectedValue => setScope(selectedValue === "project" ? "project" : "global")}>
          <option value="global">Global settings</option><option value="project">Project values</option>
        </ChoiceSelect>}
        <Button size="icon-sm" variant={onlyChanged ? "secondary" : "ghost-muted"} aria-pressed={onlyChanged}
          aria-label="Show overrides only" title="Show overrides only" disabled={!rows}
          onClick={() => setOnlyChanged(!onlyChanged)}><ListFilter /></Button>
        <Button size="icon-sm" variant="ghost-muted" aria-label="Refresh OMP settings" title="Refresh OMP settings" disabled={loading || !!saving}
          onClick={() => void refresh()}><RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : undefined} /></Button>
      </div>
    </div>
    {projectPath && <p className="omp-settings-status">Effective settings for <code>{projectPath}</code>. Use Global settings to edit shared values.</p>}
    {(error || notice) && <p className="omp-settings-status" role={error ? "alert" : "status"}>{error || notice}</p>}
    {!rows && !error && <p className="omp-settings-status" role="status">Reading OMP settings…</p>}
    {matched && !matched.length && <p className="omp-settings-status" role="status">{onlyChanged && !words.length ? "No overrides in this view." : "No settings match these filters."}</p>}
    {matched && words.length > 0 && matched.length > 0 && <p className="omp-settings-status" role="status">{matched.length} matching {matched.length === 1 ? "setting" : "settings"}</p>}
    {orderedGroups.map(group => {
      const settings = contents.get(group);
      return settings && (
        <SettingGroup key={`${categoryFilter}:${words.length > 0}:${onlyChanged}:${group}`} group={settingLabel(group)} settings={settings}
          initiallyOpen={categoryFilter !== allCategories || words.length > 0 || onlyChanged}>
          {setting => <div className="omp-setting-row field settings-row" key={setting.key}>
            <div className="omp-setting-copy">
              <strong>{settingLabel(setting.key)}</strong>
              {setting.description && <small title={setting.description}>{setting.description}</small>}
              <div className="omp-setting-source"><code>{setting.key}</code>{setting.projectOverride ? <span>Project override</span>
                : setting.overridden ? <span>Global override</span> : null}</div>
            </div>
            <div className="omp-setting-action">
              <SettingValue key={`${projectPath ?? "global"}:${setting.key}:${resetVersion[setting.key] ?? 0}`} setting={setting}
                readOnly={!!projectPath || !setting.editable} saving={!!saving || loading} pending={saving === setting.key}
                change={value => update(setting, { type: "set", value })} />
              {setting.overridden && setting.editable && !projectPath && <Button size="icon-xs" variant="ghost-muted"
                aria-label={`Reset ${setting.key}`} title="Reset to OMP default" disabled={!!saving}
                onClick={() => void update(setting, { type: "reset" })}><RotateCcw /></Button>}
            </div>
          </div>}
        </SettingGroup>
      );
    })}
  </div>;
}

function SettingGroup({ group, settings, initiallyOpen, children }: {
  group: string;
  settings: OmpSetting[];
  initiallyOpen: boolean;
  children: (setting: OmpSetting) => ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return <details className="omp-config-group" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><ChevronDown size={14} aria-hidden="true" /><span>{group}</span><small>{settings.length}</small></summary>
    {open && <SettingsGroup>{settings.map(children)}</SettingsGroup>}
  </details>;
}
