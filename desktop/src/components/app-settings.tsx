import { About } from "./release-settings";
import { ChatTeardropTextIcon, FlowArrowIcon, InfoIcon, VaultIcon } from "@phosphor-icons/react";
import {
  BrainIcon as Brain, BrowserIcon, DesktopTowerIcon, HardDrivesIcon, MicrophoneIcon, KeyIcon as KeyRound, PlugsIcon, PuzzlePieceIcon as Puzzle, ScanIcon as ScanSearch,
  PlayIcon, StackIcon, SlidersHorizontalIcon as SlidersHorizontal, TerminalWindowIcon as Terminal,
} from "@phosphor-icons/react";
import { lazy, Suspense, useState } from "react";
import type { EngineCall } from "../engine-api";
import { HarnessSettings } from "../harness/harness-settings";
import { SharedNotes } from "./shared-notes";
import { ProviderConnections } from "./provider-connections";
import { VoiceSettings } from "./voice-settings";
import { OniHelperSettings } from "./oni-helper-settings";
import { EnvironmentSettings } from "./environment-settings";
import { BackgroundSettings } from "./background-settings";
import type { Workspace } from "../model";
import { defaultAutoSettleDays } from "../chat/thread-state";
import { SettingsGroup } from "../ui/settings-group";
import { TabsContent } from "../ui/tabs";
import { SettingsPage, type SettingsDestination } from "./settings-page";
import { BrowserSettings } from "./browser-settings";
import { defaultVisualBrowser } from "../visual-browser-api";
import { AgentVault } from "./agent-vault";
import { WorkspaceConnectors } from "./workspace-connectors";
import { defaultRyokuPreferences, type RyokuPreferences } from "../ryoku-native-api";
import { useRyokuHost } from "../use-ryoku-native";
import { Switch } from "../ui/switch";
import { alertMode, setAlertMode, type AlertMode } from "../use-notifications";
import { playBoth } from "../lib/alert-sounds";
import { ChoiceSelect } from "../ui/choice-select";
import { Button } from "../ui/button";
import { RyokuAgentSettings } from "./ryoku-agent-settings";

const OmpSettingsPanel = lazy(() => import("../harness/omp/settings-page").then(module => ({ default: module.OmpSettingsPanel })));
const OmpSkillsPanel = lazy(() => import("../harness/omp/library").then(module => ({ default: module.OmpSkillsPanel })));
const OmpMemoryPanel = lazy(() => import("../harness/omp/library").then(module => ({ default: module.OmpMemoryPanel })));
const ModelPool = lazy(() => import("./model-pool").then(module => ({ default: module.ModelPool })));
const ProwlSettings = lazy(() => import("./prowl-settings").then(module => ({ default: module.ProwlSettings })));

// What belongs to one harness sits with it. What every harness uses has a group of its own.
const sections: SettingsDestination[] = [
  { id: "general", label: "General", icon: SlidersHorizontal, heading: "Appearance",
    keywords: "theme dark light color mode chat threads settle inactivity daemon background startup autostart notifications sound" },
  { id: "voice", label: "Voice", icon: MicrophoneIcon, keywords: "microphone dictation speech to text transcription translation project dictionary vocabulary" },
  { id: "oni-helper", label: "Oni Helper", icon: ChatTeardropTextIcon,
    description: "Ask about selected text without leaving the app you’re using.",
    keywords: "system assistant floating bubble selection browser extension Chrome shortcut Super Alt Pi OMP harness model" },
  { id: "environments", label: "Environments", icon: HardDrivesIcon, keywords: "remote SSH devices servers workspaces host port identity" },
  { id: "harnesses", label: "Harnesses", icon: StackIcon, group: "Harnesses",
    keywords: "Ryoni built-in providers API key OpenAI Anthropic Google OpenRouter Mistral DeepSeek local server OMP Claude Code Codex OpenCode Pi little-coder install sign in login default model bots agents programs",
    description: "The programs that run your agents. They share your chats, notes, skills and connectors." },
  { id: "pool", label: "Model pool", icon: FlowArrowIcon, group: "Harnesses", heading: "Model pool",
    keywords: "free models providers gateway router fallback failover Groq Cerebras Gemini OpenRouter NVIDIA Mistral GitHub Models Z.ai Ollama Cloud quota rate limit usage left keys Ryoni Free Auto Paid",
    description: "Free and paid providers behind one model. Ryoni moves to the next one when a provider fails." },
  { id: "credentials", label: "OMP accounts", icon: KeyRound, group: "Harnesses",
    keywords: "agent credentials connections authentication providers model subscription API key Ollama OpenAI ChatGPT Anthropic Claude Google Gemini OpenRouter Copilot",
    description: "The providers OMP can use. Other harnesses keep their own sign-in." },
  { id: "omp", label: "OMP settings", icon: Terminal, group: "Harnesses", description: "Everything OMP itself can be set to." },
  { id: "skills", label: "Skills", icon: Puzzle, group: "Shared by all", keywords: "skill management installed excluded project user skill.md ponytail debug review",
    description: "Skills in your profile work in every harness." },
  { id: "memory", label: "Memory", icon: Brain, group: "Shared by all", heading: "Shared notes",
    description: "Every harness reads these when a chat starts, and adds to them when you ask it to remember something.", keywords: "memory shared notes about me user instructions learned hindsight mnemopi agents.md" },
  { id: "connectors", label: "Connectors", icon: PlugsIcon, group: "Shared by all", keywords: "apps plugins MCP tools integrations permissions bot grants" },
  { id: "vault", label: "Agent Vault", icon: VaultIcon, group: "Shared by all", keywords: "security secrets keys Composio Infisical API credentials access permissions Varlock project MCP commands" },
  { id: "browser", label: "Browser", icon: BrowserIcon, group: "Shared by all", keywords: "desktop computer screen sharing viewport automation headless" },
  { id: "prowl", label: "Prowl", icon: ScanSearch, group: "Shared by all", heading: "Prowl",
    keywords: "code intelligence index context savings projects structural search semantics local models tokens docs memory" },
  { id: "about", label: "About", icon: InfoIcon, group: "Ryoni", keywords: "version update OMP RTK token savings shell release welcome credits licenses sponsor GitHub neur0map" },
];
const ryokuSection: SettingsDestination = { id: "ryoku", label: "Ryoku", icon: DesktopTowerIcon,
  keywords: "appearance native shell ryoport ryossh ssh servers containers instant virtual machine iso installer testing agent desktop control CLI prompt harness" };

type AppPreferences = Pick<Workspace, "theme" | "preferences">;

export function AppSettings({ welcome, workspace, close, change, call, project, credentialsChanged, initialSection = "general" }: {
  workspace: AppPreferences & Pick<Workspace, "bots" | "ompProjects">;
  welcome: () => void;
  close: () => void;
  call: EngineCall;
  project?: string;
  initialSection?: string;
  credentialsChanged: () => void;
  change: (update: (value: AppPreferences) => AppPreferences) => void;
}) {
  const [section, setSection] = useState(initialSection);
  const [notify, setNotify] = useState(alertMode);
  const [launchError, setLaunchError] = useState(false);
  const host = useRyokuHost();
  const ryoku = { ...defaultRyokuPreferences, ...workspace.preferences.ryoku };
  const setRyoku = (patch: Partial<RyokuPreferences>) => change(value => ({
    ...value, preferences: { ...value.preferences, ryoku: { ...defaultRyokuPreferences, ...value.preferences.ryoku, ...patch } },
  }));
  const destinations = host.status?.shell ? [sections[0], ryokuSection, ...sections.slice(1)] : sections;
  const { theme, preferences: { sharedModel, ompAutoSettleDays } } = workspace;

  return (
    <SettingsPage title="Settings" sections={destinations} selected={section} change={setSection} close={close}>
      <TabsContent value="about" className="settings-fields"><About welcome={welcome} preferRtk={workspace.preferences.preferRtk !== false}
        setRtk={preferRtk => change(value => ({ ...value, preferences: { ...value.preferences, preferRtk } }))} /></TabsContent>
      <TabsContent value="general" className="settings-fields">
        {!(ryoku.native && host.status?.look) && <SettingsGroup>
          <label className="field settings-row">
            <span>Color mode<small>Applies to this device.</small></span>
            <ChoiceSelect aria-label="Color mode" value={theme} onValueChange={selectedValue => {
              const nextTheme = selectedValue === "light" ? "light" : "dark";
              change(value => ({ ...value, theme: nextTheme }));
            }}>
              <option value="dark">Dark</option><option value="light">Light</option>
            </ChoiceSelect>
          </label>
        </SettingsGroup>}
        <SettingsGroup title="Chats">
          <label className="field settings-row">
            <span>Settle inactive chats<small>Moves idle chats to Settled.</small></span>
            <ChoiceSelect aria-label="Settle inactive chats" value={ompAutoSettleDays === null ? "off" : ompAutoSettleDays ?? defaultAutoSettleDays}
              onValueChange={selectedValue => {
                const days = selectedValue === "off" ? null : Number(selectedValue);
                change(value => ({ ...value, preferences: { ...value.preferences, ompAutoSettleDays: days } }));
              }}>
              <option value="off">Off</option>
              {[1, 3, 7, 14, 30, 90].map(days => <option key={days} value={days}>{days} {days === 1 ? "day" : "days"}</option>)}
            </ChoiceSelect>
          </label>
        </SettingsGroup>
        <SettingsGroup title="Notifications">
          <div className="field settings-row"><span>When a chat finishes or needs you<small>Not for the chat you are looking at.</small></span>
            <span className="settings-alerts">
              <Button type="button" size="sm" variant="ghost-muted" aria-label="Play both sounds" onClick={playBoth}><PlayIcon weight="fill" /> Play</Button>
              <ChoiceSelect aria-label="When a chat finishes or needs you" value={notify} onValueChange={value => { setAlertMode(value as AlertMode); setNotify(value as AlertMode); }}>
                <option value="off">Off</option><option value="notifications">Notifications</option><option value="sound">Sound</option><option value="both">Both</option>
              </ChoiceSelect>
            </span></div>
        </SettingsGroup>
        <BackgroundSettings />
      </TabsContent>
      <TabsContent value="oni-helper" className="settings-fields"><OniHelperSettings call={call} navigate={setSection} /></TabsContent>
      <TabsContent value="environments" className="settings-fields"><EnvironmentSettings /></TabsContent>
      <TabsContent value="voice" className="settings-fields"><VoiceSettings project={project} projects={workspace.ompProjects} /></TabsContent>
      {host.status?.shell && <TabsContent value="ryoku" className="settings-fields">
        <RyokuAgentSettings call={call} enabled={ryoku.agentDesktop} change={agentDesktop => setRyoku({ agentDesktop })} />
        <SettingsGroup>
          <div className="field settings-row"><label htmlFor="ryoku-look">Follow Ryoku appearance<small>Use the design, colors, and motion selected in Ryoku Settings.</small></label>
            <Switch id="ryoku-look" checked={ryoku.native} onCheckedChange={native => setRyoku({ native })} /></div>
          {ryoku.native && !host.status.look && <p className="field settings-row" role="status">Waiting for the local Ryoku appearance bridge.</p>}
          {ryoku.native && <div className="field settings-row"><span>Desktop style<small>Change the look for Ryoku apps.</small></span>
            <Button type="button" size="sm" variant="outline" onClick={() => {
              void window.ryoni?.engine({ op: "ryoku-style-settings" }).then(() => setLaunchError(false), () => setLaunchError(true));
            }}>Open Style settings</Button></div>}
          <div className="field settings-row"><label htmlFor="ryoport-integration">Ryoport integration<small>{host.status.ryoport
            ? `Ryoport ${host.status.ryoport} · Show virtual machines, SSH servers and containers in the Ryoport panel and enable agent access.`
            : "Ryoport is unavailable on this machine."}</small></label>
            <Switch id="ryoport-integration" checked={ryoku.machines} disabled={!host.status.ryoport} onCheckedChange={machines => setRyoku({ machines })} /></div>
          {host.machines && <div className="field settings-row ryoku-source-row"><span>ISO source checkout<small title={ryoku.isoSource}>{ryoku.isoSource ?? "Use the current Ryoku checkout when available."}</small></span>
            <div className="row-actions">
              {ryoku.isoSource && <Button type="button" size="sm" variant="ghost-muted" onClick={() => setRyoku({ isoSource: undefined })}>Use default</Button>}
              <Button type="button" size="sm" variant="outline" onClick={() => {
                void window.ryoni?.selectOmpDirectory("ryoku-source").then(path => { if (path) setRyoku({ isoSource: path }); }, () => setLaunchError(true));
              }}>Choose folder</Button>
            </div></div>}
          {host.machines && <div className="field settings-row"><span>Ryoport<small>Manage machines, server connections and containers.</small></span>
            <Button type="button" size="sm" variant="outline" onClick={() => {
              void window.ryoni?.engine({ op: "ryoport-open" }).then(() => setLaunchError(false), () => setLaunchError(true));
            }}>Open Ryoport</Button></div>}
          {launchError && <p className="field settings-row" role="alert">The desktop action could not open.</p>}
        </SettingsGroup>
      </TabsContent>}
      <TabsContent value="vault" className="settings-fields"><AgentVault call={call} bots={workspace.bots}
        projects={[...new Set([...(project ? [project] : []), ...(workspace.ompProjects ?? [])])]} /></TabsContent>
      <TabsContent value="connectors" className="settings-fields"><WorkspaceConnectors openVault={() => setSection("vault")} call={call} bots={workspace.bots} /></TabsContent>
      <TabsContent value="browser" className="settings-fields"><BrowserSettings call={call}
        value={workspace.preferences.visualBrowser ?? defaultVisualBrowser} change={patch => change(settings => ({
          ...settings, preferences: { ...settings.preferences, visualBrowser: { ...defaultVisualBrowser, ...settings.preferences.visualBrowser, ...patch } },
        }))} /></TabsContent>
      <TabsContent value="pool" className="settings-fields"><Suspense><ModelPool call={call} openHarnesses={() => setSection("harnesses")} /></Suspense></TabsContent>
      <TabsContent value="credentials" className="settings-fields"><ProviderConnections call={call} credentialsChanged={credentialsChanged} /></TabsContent>
      <TabsContent value="harnesses" className="settings-fields"><HarnessSettings call={call} shared={sharedModel} openAccounts={() => setSection("credentials")} openOmp={() => setSection("omp")} openPool={() => setSection("pool")}
        changeShared={patch => change(value => ({ ...value, preferences: { ...value.preferences, sharedModel: { ...value.preferences.sharedModel, ...patch } } }))} /></TabsContent>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <TabsContent value="omp" className="settings-fields"><OmpSettingsPanel call={call} project={project} /></TabsContent>
        <TabsContent value="prowl" className="settings-fields"><ProwlSettings call={call} project={project} enabled={workspace.preferences.prowlEnabled !== false}
          change={prowlEnabled => change(value => ({ ...value, preferences: { ...value.preferences, prowlEnabled } }))} /></TabsContent>
        <TabsContent value="skills" className="settings-fields"><OmpSkillsPanel call={call} cwd={project} /></TabsContent>
        <TabsContent value="memory" className="settings-fields"><SharedNotes call={call} project={project} />
          <section className="settings-subsection"><div className="settings-section-heading"><h2>OMP’s own memory</h2><p>Only OMP reads what is below.</p></div><OmpMemoryPanel call={call} cwd={project} /></section></TabsContent>
      </Suspense>
    </SettingsPage>
  );
}
