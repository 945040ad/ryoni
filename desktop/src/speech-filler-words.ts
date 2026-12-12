// Adapted from T3 Code's fillerWords.ts, MIT. See licenses/t3code-MIT.txt.
const universal = ["uh", "uhm", "umm", "uhh", "uhhh", "ehh", "ehm", "ahm", "hmm", "hm", "mmm", "хм", "ммм"];
const byLanguage: Readonly<Record<string, readonly string[]>> = {
  en: ["um", "ah", "eh"],
  de: ["äh", "ähm"],
  fr: ["euh"],
};

export function removeSpeechFillerWords(text: string, language?: string) {
  const base = language?.split(/[-_]/, 1)[0]?.toLowerCase();
  const words = [...universal, ...(base ? byLanguage[base] ?? [] : [])];
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${words.join("|")})(?![\\p{L}\\p{N}_])[,.]?`, "giu");
  return text.replace(pattern, "")
    .replace(/[^\S\r\n]{2,}/g, " ")
    .replace(/[^\S\r\n]*([\r\n])[^\S\r\n]*/g, "$1")
    .trim();
}
