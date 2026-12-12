export interface SshProfile {
  id: string;
  name: string;
  target: string;
  port?: number;
  identity?: string;
  jump?: string;
  reconnect?: boolean;
}
export type SshDraft = Omit<SshProfile, "id"> & { id?: string };
export interface EnvironmentCatalog { hosts: SshProfile[]; active?: string; connected: boolean }
export interface SshCheck { omp: boolean; git: boolean; node: boolean }
export interface SshPrompt { id: string; text: string; confirm: boolean }
export interface RemoteFolderRequest { id: number; path?: string; readOnly: boolean; kind?: "folder" | "iso" }
export interface RemoteFolderList { path: string; parent: string; folders: string[]; images?: string[]; selected?: string }

export function environmentStorageKey(key: string) {
  const environment = window.ryoni?.currentEnvironment();
  return environment ? `${key}.${environment.id}` : key;
}
