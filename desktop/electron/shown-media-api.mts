export type ShownKind = "html" | "image" | "audio" | "video" | "pdf" | "markdown" | "csv" | "text";

/** A copy Ryoni keeps of something an agent showed. The id is its content hash and file type. */
export interface ShownMedia {
  id: string;
  kind: ShownKind;
  title: string;
  size: number;
  /** Markdown source relative to the conversation's own folder, for local images. */
  documentPath?: string;
  /** A fixed page height the agent asked for. Other pages fit their content. */
  height?: number;
}

export const shownScheme = "ryoni-show";
const MB = 1024 * 1024;

export const shownTypes: Record<string, { kind: ShownKind; mimeType: string; limit: number }> = {
  html: { kind: "html", mimeType: "text/html; charset=utf-8", limit: 2 * MB },
  png: { kind: "image", mimeType: "image/png", limit: 20 * MB },
  jpg: { kind: "image", mimeType: "image/jpeg", limit: 20 * MB },
  gif: { kind: "image", mimeType: "image/gif", limit: 20 * MB },
  webp: { kind: "image", mimeType: "image/webp", limit: 20 * MB },
  svg: { kind: "image", mimeType: "image/svg+xml", limit: 2 * MB },
  mp3: { kind: "audio", mimeType: "audio/mpeg", limit: 50 * MB },
  wav: { kind: "audio", mimeType: "audio/wav", limit: 50 * MB },
  ogg: { kind: "audio", mimeType: "audio/ogg", limit: 50 * MB },
  m4a: { kind: "audio", mimeType: "audio/mp4", limit: 50 * MB },
  flac: { kind: "audio", mimeType: "audio/flac", limit: 50 * MB },
  mp4: { kind: "video", mimeType: "video/mp4", limit: 200 * MB },
  webm: { kind: "video", mimeType: "video/webm", limit: 200 * MB },
  mov: { kind: "video", mimeType: "video/quicktime", limit: 200 * MB },
  pdf: { kind: "pdf", mimeType: "application/pdf", limit: 30 * MB },
  md: { kind: "markdown", mimeType: "text/plain; charset=utf-8", limit: MB },
  csv: { kind: "csv", mimeType: "text/plain; charset=utf-8", limit: MB },
  txt: { kind: "text", mimeType: "text/plain; charset=utf-8", limit: MB },
};

export function shownType(id: unknown) {
  const extension = typeof id === "string" ? /^[a-f0-9]{64}\.([a-z0-9]{2,4})$/.exec(id)?.[1] : undefined;
  return extension && Object.hasOwn(shownTypes, extension) ? { extension, ...shownTypes[extension] } : undefined;
}

export const shownUrl = (id: string) => `${shownScheme}://media/${id}`;
