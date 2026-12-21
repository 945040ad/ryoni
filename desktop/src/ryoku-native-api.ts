export interface RyokuPreferences {
  native: boolean;
  machines: boolean;
  agentDesktop: boolean;
  isoSource?: string;
}

export const ryokuDesktopConsent = "Chats see your look, displays, workspace number and up to four apps open on that workspace, with no window titles. They can read window titles when they need them.";
export const ryoportConsent = "Chats can read your Ryoport machines when they need them.";
export const ryokuChangeConsent = "Every change asks first.";
export const defaultRyokuPreferences: RyokuPreferences = { native: true, machines: true, agentDesktop: true };
// Ryoku's style and colours are the base look of every Ryoku app, so only a stored "off" stops it.
export const followsDesktop = (preferences?: Partial<RyokuPreferences>) => preferences?.native !== false;

type RyokuChoices = { preferences: { ryoku?: RyokuPreferences }; ryokuDefaults?: number; ryokuInvite?: number };

export function patchRyokuPreferences<T extends RyokuChoices>(state: T, patch: Partial<RyokuPreferences>): T {
  const ryoku = state.preferences.ryoku;
  return { ...state, ryokuDefaults: 1, ...("agentDesktop" in patch || "machines" in patch ? { ryokuInvite: 1 } : {}),
    preferences: { ...state.preferences, ryoku: {
      machines: false, agentDesktop: false, ...ryoku, native: state.ryokuDefaults === undefined || followsDesktop(ryoku), ...patch,
  } } };
}

export function ryokuCompanionOffer(state: RyokuChoices, host: { shell?: boolean; desktop?: boolean; ryoport?: string }) {
  const ryoku = state.preferences.ryoku;
  const eligible = !!host.shell && state.ryokuInvite !== 1;
  return { agentDesktop: eligible && host.desktop === true && ryoku?.agentDesktop !== true,
    machines: eligible && !!host.ryoport && ryoku?.machines !== true };
}

/** Only a machine that really runs the shell is worth asking often; a default switch is not. */
export const nativePollMs = (host: { shell: boolean; follow: boolean }) =>
  host.shell && host.follow ? 1_500 : 18_000;

export interface RyokuLook {
  design: "lithic" | "material" | "adwaita" | "fluent";
  dark: boolean;
  reduceMotion: boolean;
  variables: Record<string, string>;
}

export interface RyokuNativeStatus {
  shell: boolean;
  ryoport?: string;
  look?: RyokuLook;
}

export interface RyoportMachine {
  name: string;
  os: string;
  running: boolean;
  instant: boolean;
  installed: boolean;
  disposable: boolean;
  ram: string;
  cores: string;
  display: string;
  spice: boolean;
  disk?: string;
  tpm?: boolean;
  secureboot?: boolean;
}

export interface RyoportImage { os: string; name: string; size: string }
export interface RyoportInstaller { os: string; name: string; release: string; edition?: string }
export const machineFields = {
  cores: "CPU cores", ram: "Memory", tpm: "TPM", secureBoot: "Secure Boot", sshUser: "SSH username", iso: "Boot ISO",
} as const;
export type RyoportMachineField = keyof typeof machineFields;

export interface RyoportGuest {
  username?: string;
  factoryPassword?: string;
  authentication: "ryoport-key" | "key-or-factory-password" | "guest-configured";
  sshReady: boolean;
  sshForwarded: boolean;
  hint: string;
}
export interface RyoportBuild {
  available: boolean;
  reason?: string;
  directory?: string;
}

export type RyoportOperation =
  | { action: "instant"; name: string; os: string; disposable?: boolean }
  | { action: "install"; os: string; release: string; edition?: string }
  | { action: "import"; name: string; path: string }
  | { action: "edit"; name: string; field: RyoportMachineField; value: string }
  | { action: "rename"; name: string; newName: string }
  | { action: "resize"; name: string; size: string }
  | { action: "build"; variant: "plain" | "cachyos" }
  | { action: "start" | "stop" | "console" | "remove"; name: string };

export interface RyoportJob {
  id: string;
  title: string;
  state: "running" | "done" | "error";
  stage?: string;
  progress?: number;
  transfer?: { received: number; total?: number; rate?: number };
  failure?: string;
  name?: string;
  iso?: string;
  log?: string;
}

export interface RyoportConsole {
  image: string;
  width: number;
  height: number;
  pointer: boolean;
}

export type RyoportInput = { key: string } | { x: number; y: number };

export interface RyoportServer {
  alias: string;
  group?: string;
  pinned: boolean;
  port: number;
  tags: string[];
}

export interface RyoportContainer {
  name: string;
  image: string;
  state: string;
  health?: string;
  restarts: number;
  project?: string;
  ports: string[];
}

export interface RyoportInventory {
  servers: RyoportServer[];
  containers: RyoportContainer[];
  serverError?: string;
  containerError?: string;
}

export type RyoportTargetAction = "ping" | "connect" | "server" | "container" | "servers" | "containers";
export interface RyoportPreview {
  id: string;
  action: RyoportTargetAction;
  name: string;
  command: string;
  description: string;
}

export interface RyoportResult {
  message: string;
  up?: boolean;
  sshUp?: boolean;
  rttMs?: number;
}

export const ryokuPages = {
  style: "Style", displays: "Displays", keyboard: "Keyboard", shortcuts: "Shortcuts",
  "ryoku-apps": "Ryoku apps", "voice-typing": "Voice and typing", "system-check": "System check",
  updates: "Updates", "oni-helper": "Oni Helper", ryostore: "Ryostore",
} as const;
export type RyokuPage = keyof typeof ryokuPages;
export const isRyokuPage = (value: unknown): value is RyokuPage => typeof value === "string" && Object.hasOwn(ryokuPages, value);
export function ryokuSettingsLink(url?: string) {
  const page = url?.startsWith("ryoku-settings:") ? url.slice(15) : undefined;
  return isRyokuPage(page) ? page : undefined;
}

export type RyoportRequest =
  | { op: "ryoku-native"; look?: boolean }
  | { op: "ryoku-settings"; page: RyokuPage }
  | { op: "ryoport-fleet" }
  | { op: "ryoport-inventory" }
  | { op: "ryoport-preview"; action: RyoportTargetAction; name?: string }
  | { op: "ryoport-confirm"; id: string }
  | { op: "ryoport-open"; name?: string }
  | ({ op: "ryoport-run" } & RyoportOperation)
  | { op: "ryoport-screen"; name: string }
  | { op: "ryoport-ports"; name: string }
  | { op: "ryoport-installers" }
  | { op: "ryoport-guest"; name: string }
  | ({ op: "ryoport-input"; name: string } & RyoportInput);

export interface RyoportReply {
  ryokuNative?: RyokuNativeStatus;
  ryoportFleet?: {
    ready: boolean;
    reason?: string;
    machines: RyoportMachine[];
    images: RyoportImage[];
    jobs: RyoportJob[];
    build: RyoportBuild;
  };
  ryoportInventory?: RyoportInventory;
  ryoportPreview?: RyoportPreview;
  ryoportResult?: RyoportResult;
  ryoportJob?: RyoportJob;
  ryoportScreen?: RyoportConsole;
  ryoportInstallers?: RyoportInstaller[];
  ryoportGuest?: RyoportGuest;
  ryoportPorts?: { host: number; guest: number }[];
}
