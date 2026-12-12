import { Fragment, Schema, type Node } from "prosemirror-model";
import type { OmpImage } from "../chat-images-api";

export type DraftImage = OmpImage & { id: string; size: number; mediaLabel?: string };
export type ComposerSelection = { start: number; end: number };

export const composerSchema = new Schema({ nodes: {
  doc: { content: "paragraph" },
  paragraph: { content: "inline*", parseDOM: [{ tag: "p" }], toDOM: () => ["p", 0] },
  text: { group: "inline" },
  hard_break: { inline: true, group: "inline", selectable: false, parseDOM: [{ tag: "br" }], toDOM: () => ["br"] },
  attachment: {
    inline: true, group: "inline", atom: true, attrs: { image: {} },
    toDOM: node => ["span", node.attrs.image.name],
  },
} });

export function composerContent(text: string) {
  return Fragment.fromArray(text.split("\n").flatMap((line, index) => [
    ...(index ? [composerSchema.nodes.hard_break.create()] : []),
    ...(line ? [composerSchema.text(line)] : []),
  ]));
}

export function composerText(document: Node, end = document.content.size - 1) {
  return document.textBetween(1, end, "", node => node.type.name === "hard_break" ? "\n" : "");
}

export function composerPosition(document: Node, offset: number) {
  let position = 1;
  let remaining = Math.max(0, offset);
  const paragraph = document.firstChild!;
  for (let index = 0; index < paragraph.childCount; index++) {
    const node = paragraph.child(index);
    if (remaining === 0 || (node.isText && remaining <= node.nodeSize)) return position + remaining;
    if (node.type.name !== "attachment") remaining -= node.nodeSize;
    position += node.nodeSize;
  }
  return position;
}

export function composerImages(document: Node) {
  const images: DraftImage[] = [];
  document.firstChild?.forEach(node => { if (node.type.name === "attachment") images.push(node.attrs.image as DraftImage); });
  return images;
}
