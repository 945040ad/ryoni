import { ClipboardIcon } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import type { EngineCall } from "../engine-api";
import type { RyokuAgentInfo } from "../ryoku-agent-api";
import { Button } from "../ui/button";
import { SettingsGroup } from "../ui/settings-group";
import { Switch } from "../ui/switch";
import { RyokuCommandCatalog } from "./ryoku-command-catalog";

export function RyokuAgentSettings({ call, enabled, change }: { call: EngineCall; enabled: boolean; change: (value: boolean) => void }) {
  const [info, setInfo] = useState<RyokuAgentInfo>();
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState("");
  const refresh = useCallback(async () => {
    setLoading(true);
    try { setInfo((await call({ op: "ryoku-agent-info" }))?.ryokuAgentInfo); }
    finally { setLoading(false); }
  }, [call]);
  useEffect(() => { void refresh(); }, [refresh]);

  function copy(label: string, value: string) {
    void window.ryoni?.copyText(value).then(ok => setCopied(ok ? label : ""), () => setCopied(""));
  }

  return <>
    <SettingsGroup>
      <div className="field settings-row">
        <label htmlFor="ryoku-agent-desktop">Agent desktop control
          <small>Let project chats and bots use local commands. Disruptive changes ask for approval.</small>
        </label>
        <Switch id="ryoku-agent-desktop" checked={enabled} disabled={!enabled && !info?.manifest.live} onCheckedChange={change} />
      </div>
    </SettingsGroup>
    <RyokuCommandCatalog call={call} manifest={info?.manifest} loading={loading} refresh={refresh} />
    <SettingsGroup>
      <div className="field settings-row">
        <span>Other harnesses<small>Share the Ryoku command guide with an agent.</small></span>
        <div className="ryoku-agent-exports">
          {info?.prompt && <>
            <Button size="sm" variant="outline" type="button" onClick={() => copy("prompt", info.prompt)}>
              <ClipboardIcon />{copied === "prompt" ? "Copied" : "Copy prompt"}
            </Button>
            <Button size="sm" variant="ghost-muted" type="button" onClick={() => copy("skill", "ryoku agent skill")}>
              {copied === "skill" ? "Copied" : "Skill command"}
            </Button>
            <Button size="sm" variant="ghost-muted" type="button" onClick={() => copy("hook", "ryoku agent hook")}>
              {copied === "hook" ? "Copied" : "Hook command"}
            </Button>
          </>}
        </div>
      </div>
    </SettingsGroup>
  </>;
}
