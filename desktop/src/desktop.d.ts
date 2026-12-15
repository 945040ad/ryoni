import "vite/client";
import type { UpdateAction, UpdateState } from "../electron/desktop-updates.mjs";
import type { EngineRequest, EngineResponse } from "./engine-api";
import type { OmpLiveState } from "./chat/chat-api";
import type { RyoniLaunchTarget } from "./chat-links-api";
import type { BotFilesReply } from "./bot-files-api";
import type { VisualBrowserReply } from "./visual-browser-api";
import type { RyoportConsole } from "./ryoku-native-api";
import type { TerminalFrame } from "./workspace-tools-api";
import type { RemoteVoiceStatus, VoiceOptions, VoiceStatus } from "../electron/voice.mjs";
import type { CloudVoiceModel, CloudVoiceProvider } from "../electron/cloud-voice.mjs";
import type { CloudVoiceCredential } from "../electron/voice-credentials.mjs";

import type { EnvironmentCatalog, RemoteFolderList, RemoteFolderRequest, SshCheck, SshDraft, SshProfile, SshPrompt } from "./ssh-environment-api";

declare global {
  interface Window {
    ryoni?: {
      isFirstLaunch: boolean;
      desktopUpdate(action: UpdateAction): Promise<UpdateState>;
      onDesktopUpdate(receive: (value: UpdateState) => void): () => void;
      runtime(action: "read" | "set" | "check", enabled?: boolean): Promise<import("./components/release-settings").RuntimeInfo>;
      currentEnvironment(): SshProfile | null;
      environment(action: "list" | "local", data?: undefined): Promise<EnvironmentCatalog>;
      environment(action: "connect" | "remove", data: string): Promise<EnvironmentCatalog>;
      environment(action: "save", data: SshDraft): Promise<EnvironmentCatalog>;
      environment(action: "test", data: SshDraft): Promise<SshCheck>;
      environment(action: "aliases"): Promise<string[]>;
      onSshPrompt(receive: (prompt: SshPrompt) => void): () => void;
      sshAnswer(id: string, answer: string | null): void;
      sshIdentity(): Promise<string | undefined>;
      remoteFolders(path?: string, kind?: "iso"): Promise<RemoteFolderList | undefined>;
      remoteFolderResult(id: number, path?: string): void;
      onRemoteFolder(receive: (value: RemoteFolderRequest) => void): () => void;
      initialTarget(): Promise<RyoniLaunchTarget | undefined>;
      oniHelper(action: "preferences" | "configure" | "summon", patch?: import("../electron/oni-helper.mjs").OniChange): Promise<import("../electron/oni-helper.mjs").OniReply>;
      onTarget(receive: (target: RyoniLaunchTarget) => void): () => void;
      desktopRecovery(key: string, value?: string | null): string | null | boolean;
      engine(request: EngineRequest): Promise<EngineResponse>;
      watchOmpChat(chatId: string, receive: (state?: OmpLiveState) => void, kind?: "bot"): () => void;
      watchWorkspace(receive: (state?: import("./task-flow-api").WorkspacePulse) => void): () => void;
      watchVisualBrowser(scope: string, receive: (state?: VisualBrowserReply & { error?: string }) => void): () => void;
      watchMachine(name: string, receive: (state?: { screen?: RyoportConsole; error?: string }) => void): () => void;
      watchTerminal(id: string, receive: (frame?: TerminalFrame) => void): () => void;
      saveBrowserShot(data: string): Promise<string | undefined>;
      revealBrowserShot(path: string): Promise<boolean>;
      copyText(text: string): Promise<boolean>;
      readClipboardImage(): Promise<Uint8Array | undefined>;
      filePath(file: File): string;
      videoFrames(file: File | string | null): Promise<import("../electron/video-frames.mjs").VideoPreview | undefined>;
      voiceStatus(): Promise<VoiceStatus>;
      voiceRemoteStatus(modelPath?: string): Promise<RemoteVoiceStatus>;
      voiceRemoteInstall(id: string): Promise<RemoteVoiceStatus | undefined>;
      voiceCloudCredential(provider: CloudVoiceProvider): Promise<CloudVoiceCredential>;
      voiceCloudKey(provider: CloudVoiceProvider, key: string | null, persist: boolean): Promise<CloudVoiceCredential>;
      voiceCloudModels(provider: CloudVoiceProvider): Promise<CloudVoiceModel[]>;
      voiceOpenRouterSignIn(id: string, persist: boolean): Promise<CloudVoiceCredential | undefined>;
      voiceTranscribe(id: string, bytes: ArrayBuffer, options: VoiceOptions): Promise<string | undefined>;
      voiceCancel(id: string): Promise<void>;
      voiceInstall(id: string, model: string): Promise<VoiceStatus | undefined>;
      onVoiceDownload(receive: (id: string, progress: number) => void): () => void;
      openGitHubPage(url: string): Promise<boolean>;
      saveShown(id: string, title: string): Promise<boolean | undefined>;
      openDocumentLink(url: string): Promise<boolean>;
      workspaceEditors(): Promise<string[]>;
      editWorkspace(name: string, path: string): Promise<boolean>;
      revealWorkspace(path: string): Promise<boolean>;
      openWorkspacePort(port: number): Promise<boolean>;
      openAuthLink(flowId: string): Promise<boolean>;
      openConnectorLink(botId: string | undefined, flowId: string): Promise<boolean>;
      openOmpLink(chatId: string, dialogId: string): Promise<boolean>;
      exportOmpChat(chatId: string): Promise<boolean | undefined>;
      selectOmpDirectory(purpose?: "ryoku-source"): Promise<string | undefined>;
      selectIso(): Promise<string | undefined>;
      importBotFiles(botId: string): Promise<BotFilesReply | undefined>;
      backgroundRuntime(action: "status" | "enable" | "disable"): Promise<{ available: boolean; enabled: boolean; running: boolean } | undefined>;
    };
  }
}
