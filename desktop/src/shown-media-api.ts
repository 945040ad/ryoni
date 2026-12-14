import type { ShownMedia } from "../electron/shown-media-api.mjs";

export { shownType, shownTypes, shownUrl, type ShownKind, type ShownMedia } from "../electron/shown-media-api.mjs";

export type ShownMediaRequest =
  | { op: "shown-text"; id: string }
  // A media file named by its absolute path in an answer. Only files inside that conversation's own folder resolve.
  | { op: "shown-path"; path: string; chatId?: string; threadId?: string };

export interface ShownMediaReply {
  shownText?: string;
  shown?: ShownMedia;
}
