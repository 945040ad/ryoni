import { ClipboardIcon } from "@phosphor-icons/react";
import { Suspense, lazy, isValidElement, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Components } from "react-markdown";
import type { EngineCall } from "../engine-api";
import { Button } from "../ui/button";

const Markdown = lazy(async () => {
  const [{ default: Reader, defaultUrlTransform }, { default: gfm }] = await Promise.all([import("react-markdown"), import("remark-gfm")]);
  return { default: ({ text, components }: { text: string; components: Components }) =>
    <Reader skipHtml remarkPlugins={[[gfm, { singleTilde: false }]]} components={components} urlTransform={defaultUrlTransform}>{text}</Reader> };
});

function plain(children: ReactNode): string {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(plain).join("");
  if (isValidElement<{ children?: ReactNode }>(children)) return plain(children.props.children);
  return "";
}

function headingId(children: ReactNode) {
  return plain(children).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s+/g, "-");
}

function imagePath(path: string, link: string) {
  try {
    const document = new URL("/" + path.split("/").map(encodeURIComponent).join("/"), "https://workspace.invalid");
    const target = new URL(link, document);
    if (target.origin !== document.origin) return undefined;
    const file = target.pathname.slice(1).split("/").map(decodeURIComponent).join("/");
    return file || undefined;
  } catch { return undefined; }
}

function LocalImage({ botId, path, label, call }: { botId: string; path: string; label: string; call: EngineCall }) {
  const [image, setImage] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let open = true;
    void call({ op: "bot-file-image", botId, path }).then(reply => {
      if (open) { setImage(reply?.botFileImage); setLoaded(true); }
    });
    return () => { open = false; };
  }, [botId, call, path]);
  return image ? <img src={image} alt={label} /> : <span className="document-placeholder">{loaded ? label || "Image unavailable" : "Loading image…"}</span>;
}

export function DocumentMarkdown({ body, botId, path, call, openFile, outline }: {
  body: string; botId?: string; path?: string; call?: EngineCall; openFile?: (path: string) => void; outline?: boolean;
}) {
  const article = useRef<HTMLElement>(null);
  const [headings, setHeadings] = useState<{ label: string; id: string }[]>([]);
  const components = useMemo<Components>(() => {
    const section = (Tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6") =>
      ({ children }: { children?: ReactNode }) => <Tag data-heading={headingId(children)}>{children}</Tag>;
    return {
      h1: section("h1"), h2: section("h2"), h3: section("h3"), h4: section("h4"), h5: section("h5"), h6: section("h6"),
      table: ({ children }) => <div className="document-table"><table>{children}</table></div>,
      input: ({ type, checked }) => type === "checkbox" ? <input type="checkbox" checked={checked === true} disabled aria-label="Task status" /> : null,
      a: ({ href, children }) => {
        if (!href) return <>{children}</>;
        return <a href={href} onClick={event => {
          event.preventDefault();
          if (href.startsWith("#")) {
            let id = href.slice(1);
            try { id = decodeURIComponent(id); } catch { return; }
            article.current?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "start" });
          } else if (/^https?:\/\//i.test(href)) void window.ryoni?.openDocumentLink(href);
          else if (path && openFile) {
            const target = imagePath(path, href);
            if (target) openFile(target);
          }
        }}>{children}</a>;
      },
      img: ({ src, alt }) => {
        const image = path && src && imagePath(path, src);
        return image && botId && call ? <LocalImage key={image} botId={botId} path={image} call={call} label={alt ?? ""} /> : <span className="document-placeholder">{alt || "Image"}</span>;
      },
      pre: ({ children }) => {
        const code = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children.props : undefined;
        const text = plain(code?.children);
        const language = /^language-([a-z0-9_+#.-]{1,30})$/i.exec(code?.className ?? "")?.[1];
        return <div className="document-code">
          <header><span>{language ?? "Code"}</span>{text && <Button variant="ghost-muted" size="xs" onClick={() => void window.ryoni?.copyText(text)}><ClipboardIcon /> Copy</Button>}</header>
          <pre>{children}</pre>
        </div>;
      },
    };
  }, [botId, call, openFile, path]);

  useEffect(() => {
    const current = article.current;
    if (!current) return;
    function collect() {
      const counts = new Map<string, number>();
      const rows: { label: string; id: string }[] = [];
      for (const node of current!.querySelectorAll<HTMLElement>("[data-heading]")) {
        const key = node.dataset.heading || "section";
        const count = counts.get(key) ?? 0;
        counts.set(key, count + 1);
        const id = count ? `${key}-${count}` : key;
        if (node.id !== id) node.id = id;
        rows.push({ label: node.textContent ?? key, id });
      }
      if (outline) setHeadings(rows);
    }
    collect();
    const observer = new MutationObserver(collect);
    observer.observe(current, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [body, outline]);

  const frontMatter = /^(---|\+\+\+)\r?\n([\s\S]*?)\r?\n\1(?:\r?\n|$)/.exec(body);
  const content = frontMatter ? body.slice(frontMatter[0].length) : body;
  return <div className="document-reading" data-outline={outline && headings.length > 1 || undefined}>
    <article className="document-markdown" ref={article}>
      {frontMatter && <details className="document-front-matter"><summary>Front matter</summary><pre className="document-source">{frontMatter[2]}</pre></details>}
      {content.trim() ? <Suspense fallback={<p className="document-placeholder">Rendering Markdown…</p>}><Markdown text={content} components={components} /></Suspense> :
        !frontMatter && <p className="document-placeholder">This document is empty.</p>}
    </article>
    {outline && headings.length > 1 && <nav className="document-outline" aria-label="Document outline">
      <strong>On this page</strong>
      {headings.map(heading => <button type="button" key={heading.id} onClick={() =>
        article.current?.querySelector<HTMLElement>(`[id="${CSS.escape(heading.id)}"]`)?.scrollIntoView({ block: "start" })}>{heading.label}</button>)}
    </nav>}
  </div>;
}
