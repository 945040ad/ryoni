import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OmpError } from "./harness/omp/client";
import { engineHome } from "./paths";

const version = "ryoni-vault-v1";
const lifetime = 15 * 60_000;
const file = join(engineHome, "agent-vault.enc");
const locked = () => new OmpError("Unlock your vault in Settings › Secrets to continue.");

function derive(passphrase: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(passphrase, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(key));
  });
}

function readEnvelope() {
  const bytes = readFileSync(file);
  if (bytes.length < 45 || bytes.length > 8 * 1024 * 1024) throw new Error();
  return { salt: bytes.subarray(0, 16), nonce: bytes.subarray(16, 28), tag: bytes.subarray(28, 44), ciphertext: bytes.subarray(44) };
}

function persist<T>(value: T, key: Buffer, salt: Buffer) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(version));
  const plain = Buffer.from(JSON.stringify(value));
  const temporary = file + "." + randomBytes(12).toString("hex");
  try {
    if (plain.length > 8 * 1024 * 1024 - 44) throw new Error();
    const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
    writeFileSync(temporary, Buffer.concat([salt, nonce, cipher.getAuthTag(), ciphertext]), { flag: "wx", mode: 0o600, flush: true });
    renameSync(temporary, file);
  } catch {
    throw new OmpError("Could not save Agent Vault. Check available disk space and file permissions.");
  } finally {
    plain.fill(0);
    rmSync(temporary, { force: true });
  }
}

export function vaultStore<T>(empty: () => T) {
  let session: { owner: string; key: Buffer; salt: Buffer; value: T; controller: AbortController } | undefined;
  let busy = false;
  let timer: NodeJS.Timeout | undefined;
  let expiresAt = 0;
  function lock() {
    clearTimeout(timer);
    const prior = session;
    session = undefined;
    prior?.key.fill(0);
    prior?.controller.abort();
  }
  function current() {
    if (session && Date.now() >= expiresAt) lock();
    return session;
  }
  function touch() {
    clearTimeout(timer);
    expiresAt = Date.now() + lifetime;
    timer = setTimeout(lock, lifetime).unref();
  }
  function requireOwner(owner?: string) {
    if (!owner || current()?.owner !== owner) throw locked();
  }
  async function open(owner: string, passphrase: string, create: boolean) {
    if (!owner || owner.length < 32) throw locked();
    if (busy) throw new OmpError("A vault request is already in progress.");
    if (typeof passphrase !== "string" || passphrase.length < 12 || passphrase.length > 512)
      throw new OmpError("Use a passphrase between 12 and 512 characters.");
    if (existsSync(file) === create) throw new OmpError(create ? "A vault already exists. Unlock it instead." : "Create a vault first.");
    busy = true;
    let key: Buffer | undefined;
    try {
      const salt = create ? randomBytes(16) : readEnvelope().salt;
      key = await derive(passphrase, salt);
      let value: T;
      if (!create) {
        const envelope = readEnvelope();
        const decipher = createDecipheriv("aes-256-gcm", key, envelope.nonce);
        decipher.setAAD(Buffer.from(version));
        decipher.setAuthTag(envelope.tag);
        const plain = Buffer.concat([decipher.update(envelope.ciphertext), decipher.final()]);
        try { value = JSON.parse(plain.toString("utf8")) as T; }
        finally { plain.fill(0); }
      } else {
        if (existsSync(file)) throw new Error();
        value = empty();
        persist(value, key, salt);
      }
      lock();
      session = { owner, key, salt, value, controller: new AbortController() };
      touch();
    } catch {
      key?.fill(0);
      throw new OmpError(create ? "Could not create the vault." : "Could not unlock the vault. Check the passphrase and vault file.");
    } finally { busy = false; }
  }
  return {
    open, lock, requireOwner,
    state(owner: string) {
      if (!owner || current()?.owner !== owner) return { status: existsSync(file) ? "locked" as const : "new" as const };
      return { status: "open" as const, expiresAt };
    },
    peek: () => current()?.value,
    signal() {
      const live = current();
      if (!live) throw locked();
      return live.controller.signal;
    },
    update(change: (value: T) => T, renew = true) {
      const live = current();
      if (!live) throw locked();
      const next = change(live.value);
      persist(next, live.key, live.salt);
      live.value = next;
      if (renew) touch();
    },
  };
}
