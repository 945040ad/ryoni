import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { app, safeStorage } from "electron";
import type { CloudVoiceProvider } from "./cloud-voice.mjs";

export type CloudVoiceCredential = { available: boolean; storage: "encrypted" | "session" | "none"; canPersist: boolean };
const sessionKeys = new Map<CloudVoiceProvider, string>();
const directory = () => join(app.getPath("userData"), "voice-credentials");
const filename = (provider: CloudVoiceProvider) => join(directory(), `${provider}.key`);

function canPersist() {
  try { return safeStorage.isEncryptionAvailable() && (process.platform !== "linux" || !["basic_text", "unknown"].includes(safeStorage.getSelectedStorageBackend())); }
  catch { return false; }
}

async function readSaved(provider: CloudVoiceProvider) {
  if (!canPersist()) return undefined;
  try { return safeStorage.decryptString(await readFile(filename(provider))); }
  catch { return undefined; }
}

export async function getCloudVoiceKey(provider: CloudVoiceProvider) {
  return sessionKeys.get(provider) ?? readSaved(provider);
}

export async function cloudVoiceCredential(provider: CloudVoiceProvider): Promise<CloudVoiceCredential> {
  const storage = sessionKeys.has(provider) ? "session" : await readSaved(provider) ? "encrypted" : "none";
  return { available: storage !== "none", storage, canPersist: canPersist() };
}

export async function setCloudVoiceCredential(provider: CloudVoiceProvider, key: string | null, persist: boolean) {
  if (key === null) {
    await rm(filename(provider), { force: true });
    sessionKeys.delete(provider);
    return cloudVoiceCredential(provider);
  }
  if (typeof key !== "string" || !/^[\x21-\x7e]{1,4096}$/.test(key.trim())) throw new Error("Enter a valid speech API key.");
  const value = key.trim();
  if (!persist) {
    await rm(filename(provider), { force: true });
    sessionKeys.set(provider, value);
    return cloudVoiceCredential(provider);
  }
  if (!canPersist()) throw new Error("Encrypted storage is unavailable. Use this key for the current Ryoni session.");
  const encrypted = safeStorage.encryptString(value);
  await mkdir(directory(), { recursive: true, mode: 0o700 });
  const temporary = join(directory(), `.${provider}-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, encrypted, { flag: "wx", mode: 0o600 });
    await rename(temporary, filename(provider));
    sessionKeys.delete(provider);
  } finally { await rm(temporary, { force: true }); }
  return cloudVoiceCredential(provider);
}
