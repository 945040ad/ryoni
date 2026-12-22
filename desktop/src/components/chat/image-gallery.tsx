import { ImageIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { isChatImageMimeType, type ChatImageRef } from "../../chat-images-api";
import { ompSourceUrl, type OmpActivity, type OmpPicture } from "../../chat/transcript-api";
import type { EngineRequest, EngineResponse } from "../../engine-api";
import { Overlay } from "../../ui/overlay";
import { SourceLink } from "./message-link";
import { hostOf, useLocalPicture } from "./transcript";
import "./image-gallery.css";

type FullPictureEngine = (request: Extract<EngineRequest, { op: "web-image-full" }>) => Promise<Pick<EngineResponse, "chatImage" | "image">>;

export async function loadFullPicture(thumb: ChatImageRef, engine: FullPictureEngine | undefined = globalThis.window?.ryoni?.engine) {
  try {
    const reply = await engine?.({ op: "web-image-full", image: thumb });
    if (reply?.chatImage && isChatImageMimeType(reply.image?.mimeType)) return `data:${reply.image.mimeType};base64,${reply.chatImage}`;
  } catch { /* The thumbnail remains usable if the full-size request fails. */ }
}

const pictureHost = (picture: OmpPicture) => picture.site || hostOf(picture.page);
function pictureDimensions({ width, height }: OmpPicture) {
  if (width && height && Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && width <= 20000 && height <= 20000) {
    return { ratio: `${width} / ${height}`, size: `${width} × ${height}` };
  }
  return { ratio: "4 / 3" };
}

function GalleryImage({ source, title, onError }: { source?: string; title: string; onError?: () => void }) {
  return source ? <img src={source} alt={title} decoding="async" onError={onError} /> : <ImageIcon size={20} aria-hidden="true" />;
}

function PictureTile({ picture, open }: { picture: OmpPicture; open: (source?: string) => void }) {
  const { source } = useLocalPicture(picture.thumb);
  const { ratio, size } = pictureDimensions(picture);
  return <li className="omp-gallery-tile">
    <button type="button" className="omp-gallery-thumb" style={{ aspectRatio: ratio }}
      aria-label={`Open ${picture.title}`} aria-haspopup="dialog" onClick={() => open(source)}>
      <GalleryImage source={source} title={picture.title} />
    </button>
    <span className="omp-gallery-title" title={picture.title}>{picture.title}</span>
    <small className="omp-gallery-meta"><span>{pictureHost(picture)}</span>{size && <span>{size}</span>}</small>
  </li>;
}

export function ImageViewerContent({ picture, source, unavailable, onError }: { picture: OmpPicture; source?: string; unavailable: boolean; onError?: () => void }) {
  const { size } = pictureDimensions(picture);
  return <div className="omp-gallery-viewer">
    <div className="omp-gallery-viewer-image">
      <GalleryImage source={source} title={picture.title} onError={onError} />
    </div>
    <div className="omp-gallery-viewer-details">
      <span>{[pictureHost(picture), size].filter(Boolean).join(" · ")}</span>
      <div className="omp-gallery-page"><SourceLink url={picture.page} title="page">Open page</SourceLink></div>
    </div>
    <p role="status">{unavailable && "Full size is not available. Open the page to see it."}</p>
  </div>;
}

type Viewer = { picture: OmpPicture; thumbnail?: string; full?: string | null };

function PictureViewer({ viewer, close, fullFailed }: { viewer: Viewer; close: () => void; fullFailed: () => void }) {
  const { picture, full, thumbnail } = viewer;
  const { source } = useLocalPicture(thumbnail ? undefined : picture.thumb);
  return <Overlay open title={picture.title} close={close}>
    <ImageViewerContent picture={picture} source={full ?? thumbnail ?? source} unavailable={full === null} onError={full ? fullFailed : undefined} />
  </Overlay>;
}

export function ImageGallery({ row }: { row: OmpActivity }) {
  const [viewer, setViewer] = useState<Viewer>();
  const pictures = (row.gallery ?? []).flatMap(picture => {
    const page = ompSourceUrl(picture?.page);
    return page && typeof picture.title === "string" && picture.title.trim() && /^[a-f0-9]{64}$/u.test(picture.thumb?.id) && isChatImageMimeType(picture.thumb?.mimeType)
      ? [{ ...picture, page }] : [];
  });
  if (!pictures.length) return null;
  // One picture from one address is named for itself, not for the search that found it.
  const title = pictures.length === 1 ? pictures[0].title : row.summary ? `Pictures of ${row.summary}` : "Pictures";
  function open(picture: OmpPicture, thumbnail?: string) {
    const opened = { picture, thumbnail };
    setViewer(opened);
    void loadFullPicture(picture.thumb).then(full => setViewer(current => current === opened ? { ...opened, full: full ?? null } : current));
  }
  return <li className="omp-activity-item omp-gallery">
    <div className="omp-picks-head">
      <strong title={title}>{title}</strong>
      <small>{pictures.length} {pictures.length === 1 ? "picture" : "pictures"}</small>
    </div>
    <ul className="omp-gallery-grid" aria-label={title}>
      {pictures.map((picture, index) => <PictureTile key={`${picture.thumb.id}:${index}`} picture={picture} open={source => open(picture, source)} />)}
    </ul>
    {viewer && <PictureViewer viewer={viewer} close={() => setViewer(undefined)}
      fullFailed={() => setViewer(current => current === viewer ? { ...viewer, full: null } : current)} />}
  </li>;
}
