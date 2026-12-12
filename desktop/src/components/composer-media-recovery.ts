import { maxChatImages } from "../chat-images-api";
import { readRecovery, writeRecovery } from "../chat-recovery";
import type { DraftImage } from "./composer-document";

type ImagePosition = { id: string; offset: number };

export function readDraftMedia(identity: string) {
  try {
    const positions: ImagePosition[] = JSON.parse(readRecovery(`positions.${identity}`) ?? "[]");
    if (!Array.isArray(positions) || !positions.length) return [];
    const images: DraftImage[] = JSON.parse(readRecovery(`media.${identity}`) ?? "[]");
    if (!Array.isArray(images)) return [];
    return positions.slice(0, maxChatImages).flatMap(position => {
      if (!position || !Number.isSafeInteger(position.offset) || position.offset < 0) return [];
      const image = images.find(item => item?.id === position.id && typeof item.data === "string");
      return image ? [{ image, offset: position.offset }] : [];
    });
  } catch { return []; }
}

export function writeDraftMedia(identity: string, positions: ImagePosition[], changedImages?: DraftImage[]) {
  if (changedImages) writeRecovery(`media.${identity}`, changedImages.length ? JSON.stringify(changedImages) : null);
  writeRecovery(`positions.${identity}`, positions.length ? JSON.stringify(positions) : null);
}
