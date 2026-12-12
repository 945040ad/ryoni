const hosts = new Set(["user-images.githubusercontent.com", "private-user-images.githubusercontent.com", "github-production-user-asset-6210df.s3.amazonaws.com",
  "camo.githubusercontent.com", "raw.githubusercontent.com", "objects.githubusercontent.com", "media.githubusercontent.com", "avatars.githubusercontent.com"]);

export function githubAssetUrl(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return;
    if (hosts.has(url.hostname) || url.hostname === "github.com" && /^\/(?:user-attachments\/assets\/|assets\/|[^/]+\/[^/]+\/(?:assets|raw)\/)/.test(url.pathname)) return url;
  } catch { /* A malformed link has no preview. */ }
}
