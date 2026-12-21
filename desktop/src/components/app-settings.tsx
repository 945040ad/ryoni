import { About, OmpRuntime } from "./release-settings";
import { ChatSettings } from "./chat-settings";
import { ChatsCircleIcon, ChatTeardropTextIcon, FlowArrowIcon, InfoIcon, VaultIcon } from "@phosphor-icons/react";
import {
  BrainIcon as Brain, BrowserIcon, DesktopTowerIcon, HardDrivesIcon, MicrophoneIcon, PlugsIcon, PuzzlePieceIcon as Puzzle, ScanIcon as ScanSearch,
  PlayIcon, StackIcon, SlidersHorizontalIcon as SlidersHorizontal, TerminalWindowIcon as Terminal,
} from "@phosphor-icons/react";
import { lazy, Suspense, useEffect, useState } from "react";
import type { EngineCall } from "../engine-api";
import { HarnessSettings } from "../harness/harness-settings";
import { useHarnesses } from "../harness/use-harnesses";
import { SharedNotes } from "./shared-notes";
import { ProviderConnections } from "./provider-connections";
import { VoiceSettings } from "./voice-settings";
import { OniHelperSettings } from "./oni-helper-settings";
import { EnvironmentSettings } from "./environment-settings";
import { BackgroundSettings } from "./background-settings";
import type { Workspace } from "../model";
import { defaultAutoSettleDays } from "../chat/thread-state";
import { SettingsGroup } from "../ui/settings-group";
import { SettingsSkeleton } from "../ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { SettingsPage, type SettingsDestination } from "./settings-page";
import { BrowserSettings, type BrowserView } from "./browser-settings";
import { defaultVisualBrowser } from "../visual-browser-api";
import { AgentVault } from "./agent-vault";
import { WorkspaceConnectors } from "./workspace-connectors";
import { followsDesktop, patchRyokuPreferences, ryokuChangeConsent, ryoportConsent, type RyokuPage, type RyokuPreferences } from "../ryoku-native-api";
import { useRyokuHost } from "../use-ryoku-native";
import { Switch } from "../ui/switch";
import { alertMode, setAlertMode, type AlertMode } from "../use-notifications";
import { playBoth } from "../lib/alert-sounds";
import { ChoiceSelect } from "../ui/choice-select";
import { Button } from "../ui/button";
import { RyokuAgentSettings } from "./ryoku-agent-settings";
import { RecentlyDeleted } from "./recently-deleted";

const OmpSettingsPanel = lazy(() => import("../harness/omp/settings-page").then(module => ({ default: module.OmpSettingsPanel })));
const OmpSkillsPanel = lazy(() => import("../harness/omp/library").then(module => ({ default: module.OmpSkillsPanel })));
const OmpMemoryPanel = lazy(() => import("../harness/omp/library").then(module => ({ default: module.OmpMemoryPanel })));
const ModelPool = lazy(() => import("./model-pool").then(module => ({ default: module.ModelPool })));
const ProwlSettings = lazy(() => import("./prowl-settings").then(module => ({ default: module.ProwlSettings })));

const sections: SettingsDestination[] = [
  { id: "general", label: "General", icon: SlidersHorizontal, group: "Ryoni", heading: "General",
    keywords: "theme dark light color mode daemon background startup autostart notifications sound privacy keys security access permissions agent",
    rows: [["color-mode", "Color mode", "theme dark light appearance"], ["chat-alerts", "Chat alerts", "notifications sound finish needs you"],
      ["start-at-sign-in", "Start at sign-in", "daemon background startup autostart"], ["service-status", "Service status", "background running"],
      ["privacy-keys", "Your model keys", "provider key token secret sign in stored file folder keyring permissions"],
      ["privacy-access", "What an agent may do", "access permissions read only ask approval full files commands shell browser desktop"],
      ["privacy-network", "What leaves this computer", "network internet search duckduckgo exa telemetry page fetch privacy"] ] },
  { id: "chat", label: "Chat", icon: ChatsCircleIcon, group: "Ryoni", heading: "Chat appearance",
    description: "Adjust how you read project and bot conversations.", keywords: "size font type zoom compact text message spacing code wrap lines tools activity steps work summary quiet expanded hide threads settle inactive inactivity",
    rows: [["chat-text", "Text and spacing", "font size zoom compact large composer"], ["completed-work", "Completed work", "tools activity steps summary quiet expanded"],
      ["wrap-code", "Wrap code lines", "line breaks horizontal scroll"], ["settle-chats", "Settle inactive chats", "archive idle history threads days"],
      ["recently-deleted", "Recently deleted", "trash deleted chats restore delete now 30 days"]] },
  { id: "voice", label: "Voice", icon: MicrophoneIcon, group: "Ryoni", keywords: "microphone dictation speech to text transcription translation read aloud speak replies text to speech espeak playback project dictionary vocabulary",
    rows: [["dictation", "Dictation in chat", "speech to text enable microphone"], ["transcription", "Transcribe with", "local device remote cloud"],
      ["voice-language", "Language", "transcription locale"], ["voice-input", "Input device", "microphone audio recording"],
      ["test-microphone", "Test microphone", "mic input level"]] },
  { id: "models", label: "Models", icon: FlowArrowIcon, group: "Ryoni", heading: "Models and providers",
    keywords: "Ember Ryoku account API key subscription sign in Claude ChatGPT Copilot OpenAI Anthropic Google Gemini OpenRouter Mistral DeepSeek xAI Groq Cerebras NVIDIA local server custom server endpoint base URL fetch models OpenAI-compatible vLLM llama.cpp free models pool gateway router fallback failover passthrough quota rate limit usage left Ryoni Free Auto Paid",
    description: "Connect a local server, API key or subscription to Ryoni. For other agents, sign in under Other agents.",
    rows: [["ryoni-auto", "Ryoni Auto", "model pool fallback free paid default"], ["provider-add", "Add a provider", "API key free plan paid subscription custom server local ollama"]] },
  { id: "ryoku", label: "Ryoku", icon: DesktopTowerIcon, group: "Desktop",
    keywords: "computer control voice model appearance native shell ryoport ryossh ssh servers containers instant virtual machine iso installer testing agent desktop control CLI prompt harness",
    rows: [["ryoku-look", "Follow Ryoku appearance", "style design colors motion theme look"], ["ryoport", "Ryoport integration", "machines SSH servers containers"],
      ["ryoku-desktop-control", "Agent desktop control", "approval permission local commands"], ["computer-model", "Model for computer use", "voice tasks automatic model"]] },
  { id: "oni-helper", label: "Oni Helper", icon: ChatTeardropTextIcon, group: "Desktop",
    description: "Ask about selected text without leaving the app you’re using.",
    keywords: "system assistant floating bubble selection browser extension Chrome shortcut Super install service model" },
  { id: "browser-computer", label: "Browser and computer", icon: BrowserIcon, group: "Desktop", keywords: "web access control agent permissions screenshot desktop computer screen sharing viewport automation headless",
    rows: [["agent-browser", "Agent browser", "obscura chromium engine headless read pages"],
      ["browser-access", "Agent access", "browser control permissions"], ["browser-panel", "Open panel on use", "show activity sidebar"],
      ["browser-viewport", "Default viewport", "browser size fit resolution"], ["web-appearance", "Web appearance", "page colors color mode dark light"]] },
  { id: "agents", label: "Other agents", icon: StackIcon, group: "Agents",
    keywords: "Ryoni OMP harnesses Claude Code Codex OpenCode Pi little-coder ACP Gemini Kimi Kiro Qwen Goose install sign in login account ChatGPT Copilot default model bots agents programs",
    description: "Choose which agents can run your chats and manage their sign-ins.",
    rows: [["new-chat-agent", "New chats use", "default agent harness"], ["default-bot-model", "Default for bots", "shared fallback model"]] },
  { id: "memory", label: "Memory", icon: Brain, group: "Agents", heading: "Shared notes",
    description: "Project chats share these notes. For a bot’s own notes, choose Memory in Bot home.", keywords: "memory shared notes about me user instructions learned hindsight mnemopi agents.md" },
  { id: "skills", label: "Skills", icon: Puzzle, group: "Agents", keywords: "skill management installed excluded project user skill.md ponytail debug review",
    description: "Skills in your profile work with every agent." },
  { id: "connectors", label: "Connectors", icon: PlugsIcon, group: "Agents", keywords: "apps plugins MCP tools integrations permissions bot grants" },
  { id: "secrets", label: "Secrets", heading: "Secrets in Agent Vault", icon: VaultIcon, group: "Agents", keywords: "agent vault security keys Composio Infisical API credentials access permissions Varlock project MCP commands" },
  { id: "code-search", label: "Code search", heading: "Code search with Prowl", icon: ScanSearch, group: "Advanced",
    keywords: "prowl code intelligence index context savings projects structural search semantics local models tokens docs memory terminal install" },
  { id: "remote-machines", label: "Remote machines", icon: HardDrivesIcon, group: "Advanced", keywords: "environments remote SSH devices servers workspaces host port identity" },
  { id: "omp", label: "OMP", icon: Terminal, group: "Advanced", description: "Manage accounts, preferences and notes for Oh My Pi.",
    keywords: "update automatically version runtime goals accounts credentials providers memory" },
  { id: "about", label: "About", icon: InfoIcon, group: "Advanced", keywords: "version update RTK token savings shell release welcome credits licenses sponsor GitHub neur0map" },
];
const renamed: Record<string, string> = {
  pool: "models", providers: "models", harnesses: "agents", browser: "browser-computer", vault: "secrets",
  prowl: "code-search", environments: "remote-machines", credentials: "omp", "omp-memory": "omp",
};
const ompTabs: Partial<Record<string, string>> = { credentials: "accounts", omp: "settings", "omp-memory": "memory" };

type AppPreferences = Pick<Workspace, "theme" | "preferences" | "ryokuDefaults" | "ryokuInvite">;

export function AppSettings({ welcome, workspace, close, change, call, project, credentialsChanged, initialSection }: {
  workspace: AppPreferences & Pick<Workspace, "bots" | "ompProjects" | "hiddenOmpProjects">;
  welcome: () => void;
  close: () => void;
  call: EngineCall;
  project?: string;
  initialSection?: string;
  credentialsChanged: () => void;
  change: (update: (value: AppPreferences) => AppPreferences) => void;
}) {
  const [wanted, wantedRow] = (initialSection ?? "").split("#");
  // Keep it undefined with no page asked for: the caller's default section depends on it.
  const [picked, selectSection] = useState(initialSection && (renamed[wanted] ?? wanted));
  const [ompTab, setOmpTab] = useState((wanted && ompTabs[wanted]) || "accounts");
  const [browserView, setBrowserView] = useState<BrowserView>("visual");
  /** A link from inside the app or an old deep link names the OMP page it wants. */
  function setSection(id: string) {
    const tab = ompTabs[id];
    if (tab) setOmpTab(tab);
    selectSection(renamed[id] ?? id);
  }
  /** The sidebar and the search pass the page the owner chose, so it keeps its state. */
  function choose(id: string, row?: string) {
    // Every row the search offers here sits in the Browser page's first sub-view.
    if (row && id === "browser-computer") setBrowserView("visual");
    selectSection(renamed[id] ?? id);
  }
  const notify = workspace.preferences.chatAlerts ?? alertMode();
  const [launchError, setLaunchError] = useState(false);
  const host = useRyokuHost();
  const section = picked === "ryoku" && !host.status?.shell ? "general" : picked ?? (host.status?.shell ? "ryoku" : "general");
  const ryokuOpen = section === "ryoku" && !!host.status?.shell;
  const { harnesses, request } = useHarnesses(call, false);
  useEffect(() => {
    if (ryokuOpen) void request({ op: "harnesses" }).catch(() => false);
  }, [request, ryokuOpen]);
  const ryoni = harnesses.find(row => row.id === "ryoni");
  const ember = ryoni?.connections?.includes("ember");
  const ryoku = workspace.preferences.ryoku;
  const follow = followsDesktop(ryoku);
  const setRyoku = (patch: Partial<RyokuPreferences>) => change(value => patchRyokuPreferences(value, patch));
  const destinations = host.status?.shell
    ? sections.map(row => row.group === "Desktop" ? { ...row, group: "Ryoku" } : row)
    : sections.filter(row => row.id !== "ryoku");
  const { theme, preferences: { sharedModel, ompAutoSettleDays } } = workspace;
  const openSettings = (page: RyokuPage) => {
    void window.ryoni?.engine({ op: "ryoku-settings", page }).then(() => setLaunchError(false), () => setLaunchError(true));
  };

  return (
    <SettingsPage title="Settings" sections={destinations} selected={section} change={choose} close={close}
      initialRow={wantedRow && picked ? { id: picked, row: wantedRow } : undefined}>
      <TabsContent value="about" className="settings-fields"><About welcome={welcome} preferRtk={workspace.preferences.preferRtk !== false}
        setRtk={preferRtk => change(value => ({ ...value, preferences: { ...value.preferences, preferRtk } }))} /></TabsContent>
      <TabsContent value="general" className="settings-fields">
        <h2 className="settings-subtitle">Appearance</h2>
        {follow && host.status?.shell && host.status.look ? <SettingsGroup>
          <div className="field settings-row" data-setting="color-mode"><span>Following Ryoku<small>Style, colors and motion come from the desktop.</small></span>
            <Button size="sm" variant="outline" onClick={() => setSection("ryoku")}>Open Ryoku page</Button></div>
        </SettingsGroup> : <SettingsGroup>
          <label className="field settings-row" data-setting="color-mode">
            <span>Color mode<small>Applies to this device.</small></span>
            <ChoiceSelect aria-label="Color mode" value={theme} onValueChange={selectedValue => {
              const nextTheme = selectedValue === "light" ? "light" : "dark";
              change(value => ({ ...value, theme: nextTheme }));
            }}>
              <option value="dark">Dark</option><option value="light">Light</option>
            </ChoiceSelect>
          </label>
        </SettingsGroup>}
        <h2 className="settings-subtitle">Notifications</h2>
        <SettingsGroup title="Notifications">
          <div className="field settings-row" data-setting="chat-alerts"><span>When a chat finishes or needs you<small>Receive alerts while you’re in another chat or app.</small></span>
            <span className="settings-alerts">
              <Button type="button" size="sm" variant="ghost-muted" aria-label="Play both sounds" onClick={playBoth}><PlayIcon weight="fill" /> Play</Button>
              <ChoiceSelect aria-label="When a chat finishes or needs you" value={notify} onValueChange={value => {
                const chatAlerts = value as AlertMode;
                setAlertMode(chatAlerts);
                change(state => ({ ...state, preferences: { ...state.preferences, chatAlerts } }));
              }}>
                <option value="off">Off</option><option value="notifications">Notifications</option><option value="sound">Sound</option><option value="both">Both</option>
              </ChoiceSelect>
            </span></div>
        </SettingsGroup>
        <h2 className="settings-subtitle">Privacy and access</h2>
        <SettingsGroup>
          <div className="field settings-row" data-setting="privacy-keys"><span>Your model keys<small>Plain files on this computer, never a cloud vault. Ryoni does not use an OS keyring for them.</small></span></div>
          <div className="field settings-row"><span>Keys folder<small>~/.local/state/ryoku/ryoni-engine/harness/ryoni (under XDG_STATE_HOME when you set it), or your RYONI_ENGINE_HOME. Files 600; a folder Ryoni makes is 700.</small></span></div>
          <div className="field settings-row" data-setting="privacy-access"><span>What an agent may do<small>Read-only cannot change files. Ask for approval cards every change. Full access works without asking.</small></span></div>
          <div className="field settings-row"><span>Always asks first<small>Desktop and screen changes, a password you type, and anything a connector or the vault touches.</small></span></div>
          <div className="field settings-row" data-setting="privacy-network"><span>What leaves this computer<small>The chat and what the agent read, to the model providers it uses (Ryoni Free and Auto may try several). Searches to DuckDuckGo, then Exa. Update checks to GitHub and the OMP build server. Voice and connectors, once you turn them on, to their own services.</small></span></div>
          <div className="field settings-row"><span>What stays here<small>Pages are fetched from this computer by Ryoni itself. Ryoni sends no usage or crash reports.</small></span></div>
        </SettingsGroup>
        <h2 className="settings-subtitle">Background service</h2>
        <BackgroundSettings />
      </TabsContent>
      <TabsContent value="chat" className="settings-fields">
        <ChatSettings reading={workspace.preferences.reading} change={patch => change(value => ({
          ...value, preferences: { ...value.preferences, reading: { ...value.preferences.reading, ...patch } },
        }))} />
        <h2 className="settings-subtitle">Project history</h2>
        <SettingsGroup title="Chats">
          <label className="field settings-row" data-setting="settle-chats">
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
          <RecentlyDeleted call={call} hiddenProjects={workspace.hiddenOmpProjects} />
        </SettingsGroup>
      </TabsContent>
      <TabsContent value="oni-helper" className="settings-fields"><OniHelperSettings call={call} navigate={setSection} /></TabsContent>
      <TabsContent value="remote-machines" className="settings-fields"><EnvironmentSettings /></TabsContent>
      <TabsContent value="voice" className="settings-fields"><VoiceSettings project={project} projects={workspace.ompProjects} /></TabsContent>
      {host.status?.shell && <TabsContent value="ryoku" className="settings-fields">
        <SettingsGroup aria-label="Ryoku status">
          <div className="field settings-row" data-setting="ryoku-look"><label htmlFor="ryoku-look">Follow Ryoku appearance<small>{!follow
            ? "Ryoni uses its own look." : host.status.look ? "Ryoni follows the desktop’s style, colors and motion." : "On. The desktop look is not available yet."}</small></label>
            <Switch id="ryoku-look" checked={follow} onCheckedChange={native => setRyoku({ native })} /></div>
          <div className="field settings-row"><span>Ryoku Ember<small>{!ryoni ? "Connection status unavailable." : ember ? "Connected to Ryoni." : "Not connected to Ryoni."}</small></span>
            <Button size="sm" variant="outline" onClick={() => setSection("models")}>Models and providers</Button></div>
          {window.ryoni && <div className="field settings-row"><span>Ryoku Settings</span>
            <div className="row-actions">
              <Button type="button" size="sm" variant="outline" onClick={() => openSettings("style")}>Style</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => openSettings("displays")}>Displays</Button>
            </div></div>}
        </SettingsGroup>
        <RyokuAgentSettings call={call} enabled={ryoku?.agentDesktop === true} change={agentDesktop => setRyoku({ agentDesktop })}
          models={() => setSection("models")} check={() => openSettings("system-check")} />
        <SettingsGroup>
          <div className="field settings-row" data-setting="ryoport"><label htmlFor="ryoport-integration">Ryoport integration<small>{host.status.ryoport
            ? `Ryoport ${host.status.ryoport} · ${ryoportConsent} The Ryoport panel manages them. ${ryokuChangeConsent}`
            : "Ryoport is unavailable on this machine."}</small></label>
            <Switch id="ryoport-integration" checked={ryoku?.machines === true && !!host.status.ryoport} disabled={!host.status.ryoport} onCheckedChange={machines => setRyoku({ machines })} /></div>
          {host.machines && <div className="field settings-row ryoku-source-row"><span>ISO source checkout<small title={ryoku?.isoSource}>{ryoku?.isoSource ?? "Use the current Ryoku checkout when available."}</small></span>
            <div className="row-actions">
              {ryoku?.isoSource && <Button type="button" size="sm" variant="ghost-muted" onClick={() => setRyoku({ isoSource: undefined })}>Use default</Button>}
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
      <TabsContent value="secrets" className="settings-fields"><AgentVault call={call} bots={workspace.bots}
        projects={[...new Set([...(project ? [project] : []), ...(workspace.ompProjects ?? [])])]} /></TabsContent>
      <TabsContent value="connectors" className="settings-fields"><WorkspaceConnectors openVault={() => setSection("vault")} call={call} bots={workspace.bots} /></TabsContent>
      <TabsContent value="browser-computer" className="settings-fields"><BrowserSettings call={call} ryoku={host.status?.shell ? () => setSection("ryoku") : undefined}
        view={browserView} onView={setBrowserView}
        value={workspace.preferences.visualBrowser ?? defaultVisualBrowser} change={patch => change(settings => ({
          ...settings, preferences: { ...settings.preferences, visualBrowser: { ...defaultVisualBrowser, ...settings.preferences.visualBrowser, ...patch } },
        }))} /></TabsContent>
      <TabsContent value="models" className="settings-fields"><Suspense fallback={<SettingsSkeleton />}><ModelPool call={call} /></Suspense></TabsContent>
      <TabsContent value="agents" className="settings-fields"><HarnessSettings call={call} shared={sharedModel} openAccounts={() => setSection("credentials")} openOmp={() => setSection("omp")} openProviders={() => setSection("providers")}
        changeShared={patch => change(value => ({ ...value, preferences: { ...value.preferences, sharedModel: { ...value.preferences.sharedModel, ...patch } } }))} /></TabsContent>
      <TabsContent value="omp" className="settings-fields">
        <Tabs value={ompTab} onValueChange={setOmpTab}>
          <TabsList className="settings-subtabs" aria-label="OMP pages">
            <TabsTrigger value="accounts">Accounts</TabsTrigger>
            <TabsTrigger value="settings">Settings</TabsTrigger>
            <TabsTrigger value="memory">Memory</TabsTrigger>
          </TabsList>
          <TabsContent value="accounts" className="settings-fields"><ProviderConnections call={call} credentialsChanged={credentialsChanged} /></TabsContent>
          <TabsContent value="settings" className="settings-fields"><OmpRuntime />
            <Suspense fallback={<SettingsSkeleton />}><OmpSettingsPanel call={call} project={project} /></Suspense>
          </TabsContent>
          <TabsContent value="memory" className="settings-fields"><Suspense fallback={<SettingsSkeleton />}>
            <OmpMemoryPanel call={call} cwd={project} />
          </Suspense></TabsContent>
        </Tabs>
      </TabsContent>
      <Suspense fallback={<SettingsSkeleton />}>
        <TabsContent value="code-search" className="settings-fields"><ProwlSettings call={call} project={project} enabled={workspace.preferences.prowlEnabled !== false}
          change={prowlEnabled => change(value => ({ ...value, preferences: { ...value.preferences, prowlEnabled } }))} /></TabsContent>
        <TabsContent value="skills" className="settings-fields"><OmpSkillsPanel call={call} cwd={project} /></TabsContent>
        <TabsContent value="memory" className="settings-fields"><SharedNotes call={call} project={project} /></TabsContent>
      </Suspense>
    </SettingsPage>
  );
}
