/**
 * The words a site uses when it will not serve an automated reader, and the shape of a page that
 * proves it. A long article that happens to mention a captcha is not a wall, so text is only
 * judged when it is short, which is all a challenge page ever holds.
 */
const blockedWords = /verify you are human|just a moment|checking your browser|before you continue|access denied|are you a (?:human|robot)|captcha|unusual traffic|enable javascript and cookies|security check|request blocked|you (?:have been|are) banned|^forbidden[.!]?$/iu;
const blockedUrl = /\/sorry\/|[?&]__cf_chl|captcha|\/cdn-cgi\/challenge/iu;


/** A short challenge is not an article that happens to mention blocking. */
export function blockedText(markdown: string) {
  const words = markdown.replace(/[#*_`>[\]()!-]+/gu, " ").replace(/\s+/gu, " ").trim();
  return words.length < 1200 && blockedWords.test(words);
}

/** What one page reported about itself, from the browser or from a plain read. */
export interface PageSignals { url: string; title?: string; text?: string; frames?: string[] }

/** Whether a site turned the agent away, rather than answering with a page. */
export function blockedPage(page: PageSignals) {
  if (blockedUrl.test(page.url)) return true;
  if (page.frames?.some(src => {
    try {
      const { hostname, pathname } = new URL(src, page.url);
      return hostname === "challenges.cloudflare.com" || hostname.endsWith(".hcaptcha.com") ||
        hostname === "www.google.com" && pathname.startsWith("/recaptcha/");
    } catch { return false; }
  })) return true;
  const text = [page.title, page.text].filter(value => typeof value === "string").join("\n");
  return !!text.trim() && blockedText(text);
}
