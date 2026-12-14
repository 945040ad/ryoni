import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isChatImageMimeType, maxChatImageBytes, maxChatImages, type ChatImageMimeType, type ChatImageRef, type OmpImage } from "../../desktop/src/chat-images-api";
import type { Message } from "../../desktop/src/model";
import { OmpError } from "./harness/omp/client";
import { engineHome } from "./paths";
import { attachmentData, localAttachmentPath } from "./attachment-context";

export interface ChatImageBlock {
  type: "image";
  mimeType: ChatImageMimeType;
  data: string;
}

const root = join(engineHome, "chat-images");
const chatImageId = /^[a-f0-9]{64}$/;
const base64 = /^[a-z0-9+/]+={0,2}$/i;
const saving = new Map<string, Promise<void>>();
export const maxToolImageBytes = 8_000_000;

export function chatImageBlock(value: unknown, maxBytes = maxChatImageBytes): ChatImageBlock | undefined {
  if (!value || typeof value !== "object") return;
  const { data, mimeType } = value as Partial<ChatImageBlock>;
  if (!isChatImageMimeType(mimeType) || typeof data !== "string" || data.length > Math.ceil(maxBytes / 3) * 4 ||
    data.length % 4 !== 0 || !base64.test(data) || Buffer.byteLength(data, "base64") > maxBytes) return;
  return { type: "image", mimeType, data };
}

export function chatImageReference(block: ChatImageBlock, name: string): ChatImageRef {
  return { id: createHash("sha256").update(block.mimeType).update("\0").update(block.data).digest("hex"), mimeType: block.mimeType, name };
}

export function messageTextWithImages(message: Pick<Message, "text" | "images" | "files">) {
  const previews = message.images?.map(image => image.videoPath ? "[Video attachment: " + attachmentData(image.videoPath, image.name) + "]"
    : `[Image attachment: ${image.name}]`) ?? [];
  const files = message.files?.map(file => file.path ? "[File attachment: " + attachmentData(file.path, file.name) + "]" : "") ?? [];
  return [...previews, ...files, message.text].filter(Boolean).join("\n");
}

function filename({ id, mimeType }: ChatImageRef) {
  return join(root, `${id}.${mimeType.slice(6)}`);
}

export function cacheChatImage(block: ChatImageBlock, ref: ChatImageRef) {
  const current = saving.get(ref.id);
  if (current) return current;
  const write = (async () => {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const path = filename(ref);
    const temporary = `${path}.${randomUUID()}.new`;
    try {
      await writeFile(temporary, block.data, { encoding: "base64", mode: 0o600, flag: "wx" });
      await rename(temporary, path);
    } finally { await rm(temporary, { force: true }); }
  })().finally(() => saving.delete(ref.id));
  saving.set(ref.id, write);
  return write;
}

export async function saveChatImages(images: OmpImage[] = []) {
  if (!Array.isArray(images) || images.length > maxChatImages) throw new OmpError(`Attach up to ${maxChatImages} images.`);
  const attachments = images.map((image, index) => {
    const block = chatImageBlock(image);
    if (!block) throw new OmpError("Choose a PNG, JPEG, WebP or GIF image up to 2 MB.");
    const name = typeof image.name === "string" ? image.name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 120) : "";
    const ref = chatImageReference(block, name || `Image ${index + 1}`);
    if (localAttachmentPath(image.videoPath)) ref.videoPath = image.videoPath;
    return { block, ref };
  });
  await Promise.all(attachments.map(({ block, ref }) => cacheChatImage(block, ref)));
  return attachments;
}

export function isChatImageReference(value: unknown): value is ChatImageRef {
  const ref = value as Partial<ChatImageRef> | null;
  return !!ref && typeof ref.id === "string" && chatImageId.test(ref.id) && isChatImageMimeType(ref.mimeType);
}

export async function savedChatImage(ref: ChatImageRef) {
  await saving.get(ref.id)?.catch(() => undefined);
  const handle = await open(filename(ref), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => undefined);
  if (!handle) return;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maxToolImageBytes) return;
    return await handle.readFile({ encoding: "base64" });
  } finally { await handle.close(); }
}
