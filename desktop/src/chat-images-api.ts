export const chatImageMimeTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type ChatImageMimeType = typeof chatImageMimeTypes[number];
export const maxChatImageBytes = 2_000_000;
export const maxChatImages = 2;
export const videoExtension = /\.(mkv|mov|mp4|webm|m4v|avi|ogv|mpeg|mpg)$/i;

export function videoUri(value: string) {
  const uri = value.trim();
  if (/^recent:\/\/\/[\w-]{1,256}$/i.test(uri)) return uri;
  if (/^file:\/\/(?:localhost)?\/[^\r\n?#]+$/i.test(uri) && videoExtension.test(uri)) return uri;
}

export function isChatImageMimeType(value: unknown): value is ChatImageMimeType {
  return chatImageMimeTypes.some(type => type === value);
}

export interface ChatImageRef {
  id: string;
  videoPath?: string;
  name: string;
  mimeType: ChatImageMimeType;
}

export interface OmpImage {
  annotation?: string;
  videoPath?: string;
  name: string;
  mimeType: string;
  data: string;
}
