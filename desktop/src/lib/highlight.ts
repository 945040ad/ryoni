import hljs from "highlight.js/lib/common";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import nix from "highlight.js/lib/languages/nix";
import qml from "highlight.js/lib/languages/qml";

hljs.registerLanguage("dockerfile", dockerfile);
hljs.registerLanguage("nix", nix);
hljs.registerLanguage("qml", qml);

const extensions: Record<string, string> = {
  tsx: "typescript", mts: "typescript", cts: "typescript", mjs: "javascript", cjs: "javascript", jsx: "javascript", jsonc: "json", jsonl: "json",
  toml: "ini", conf: "ini", service: "ini", desktop: "ini", vue: "xml", svelte: "xml", svg: "xml", fish: "bash", zsh: "bash", pkgbuild: "bash", h: "cpp", hpp: "cpp",
};

export function languageOf(name: string) {
  const file = name.split("/").at(-1)!.toLowerCase();
  const key = file.split(".").at(-1)!;
  const language = extensions[key] ?? key;
  return hljs.getLanguage(language) ? language : undefined;
}

/** Highlighted HTML for each line. A span that crosses a line break is closed and opened again. */
export function highlightLines(text: string, language?: string): string[] {
  if (!language || text.length > 400_000) return text.split("\n").map(escapeHtml);
  const open: string[] = [];
  return hljs.highlight(text, { language, ignoreIllegals: true }).value.split("\n").map(line => {
    const before = open.join("");
    for (const tag of line.match(/<span[^>]*>|<\/span>/g) ?? []) if (tag === "</span>") open.pop(); else open.push(tag);
    return before + line + "</span>".repeat(open.length);
  });
}

function escapeHtml(text: string) {
  return text.replace(/[&<>]/g, value => value === "&" ? "&amp;" : value === "<" ? "&lt;" : "&gt;");
}
