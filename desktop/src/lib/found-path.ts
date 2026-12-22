/** A code block that holds one file path and nothing else: what a search answer hands back. */
export function foundPath(text: string): string | undefined {
  const path = text.trim();
  if (!path || path.length > 1024 || /[\s"'`<>|*?]/.test(path) || /[\p{Cc}\p{Cf}]/u.test(path)) return;
  if (!/^(?:\/|\.\.?\/|[\w.-]+\/)/.test(path) && !/^[\w-]+(?:\.[\w-]+)+$/.test(path)) return;
  return /(?:^|\/)[^/]+\.[A-Za-z0-9]{1,12}$/.test(path) ? path : undefined;
}
