import { ArrowSquareOutIcon, ImageSquareIcon } from "@phosphor-icons/react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { EngineCall } from "../engine-api";
import { OmpAnswerBody } from "./chat/transcript";

const loadContext = createContext<EngineCall | undefined>(undefined);

function tagAttribute(tag: string, name: "src" | "alt") {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'<>]+))`, "i").exec(tag);
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").replaceAll("&amp;", "&");
}

function githubImages(body: string) {
  // GitHub's editor pastes image uploads as HTML. Convert only the inert image fields.
  return body.replace(/<img\s[^<>]*>/gi, tag => {
    const src = tagAttribute(tag, "src").trim();
    const alt = tagAttribute(tag, "alt").replace(/[\[\]\\\r\n]/g, " ");
    if (!/^https:\/\//i.test(src) || /[\s<>]/.test(src)) return "";
    return `![${alt}](<${src}>)`;
  });
}

function ForgeImage({ src, alt }: { src?: string; alt?: string }) {
  const call = useContext(loadContext);
  const target = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const [value, setValue] = useState<{ src: string; data?: string }>();
  const detail = value?.src === src ? value : undefined;
  const title = alt?.trim() || "Attached image";
  useEffect(() => {
    const node = target.current;
    if (!node || !src || visible) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setVisible(true); }, { rootMargin: "200px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [src, visible]);
  useEffect(() => {
    if (!src || !visible || !call) return;
    let live = true;
    void call({ op: "forge-image", url: src }).then(reply => { if (live) setValue({ src, data: reply?.forgeImage }); });
    return () => { live = false; };
  }, [call, src, visible]);

  async function openImage(source: string) {
    if (!await window.ryoni?.openGitHubPage(source)) await window.ryoni?.copyText(source);
  }

  if (!src) return <span>{title}</span>;
  if (!detail?.data) return <button type="button" ref={target} className="forge-image-placeholder"
    onClick={() => void openImage(src)} title="Open image in browser">
    <ImageSquareIcon size={14} />{title}
  </button>;
  return <button className="forge-image-preview" type="button" aria-label={`Open ${title} in browser`} onClick={() => void openImage(src)}>
    <img src={detail.data} alt={title} /><span className="forge-image-link" aria-hidden="true"><ArrowSquareOutIcon size={14} /></span>
  </button>;
}

export function ForgeMarkdown({ body, call }: { body: string; call: EngineCall }) {
  return <loadContext.Provider value={call}><OmpAnswerBody text={githubImages(body)} image={ForgeImage} /></loadContext.Provider>;
}
