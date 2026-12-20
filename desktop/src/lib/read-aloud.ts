import type { SpeechProfile } from "../model";

export const voices = [
  ["en-us", "English (US)", "Here is how I’ll read your replies."], ["en-gb", "English (UK)", "Here is how I’ll read your replies."],
  ["es", "Spanish", "Así leeré tus respuestas."], ["fr-fr", "French", "Voici comment je lirai vos réponses."],
  ["de", "German", "So lese ich deine Antworten vor."], ["it", "Italian", "Ecco come leggerò le risposte."],
  ["pt-br", "Portuguese (Brazil)", "É assim que vou ler suas respostas."], ["ja", "Japanese", "この声でお返事を読みます。"],
  ["cmn", "Mandarin Chinese", "我会用这个声音朗读回复。"], ["ko", "Korean", "이 목소리로 답변을 읽어 드릴게요."],
];

export function speechProfile(prefs: Partial<SpeechProfile>): SpeechProfile {
  const { speakerLanguage, speakerSpeed, speakerVoice } = prefs;
  return {
    speakerLanguage: speakerLanguage && voices.some(([id]) => id === speakerLanguage) ? speakerLanguage : "en-us",
    speakerSpeed: speakerSpeed && [140, 165, 195, 220].includes(speakerSpeed) ? speakerSpeed : 165,
    speakerVoice: speakerVoice === "f3" || speakerVoice === "m3" ? speakerVoice : "standard",
  };
}

/** Read the prose of an answer. Keep code, URLs and Markdown syntax on screen. */
export function speechPassages(text: string) {
  const lines: string[] = [];
  let fence = "";
  for (const line of text.slice(0, 12000).split(/\r?\n/)) {
    if (fence) {
      if (line.trim().startsWith(fence) && /^[`~]+$/.test(line.trim())) fence = "";
      continue;
    }
    const start = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (start) { fence = start[1]; lines.push("Code in chat."); continue; }
    lines.push(line.replace(/^\s*(?:#{1,6}|>|[-+*])\s*/, "")
      .replace(/!?\[([^\]\n]*)\]\([^)]*\)/g, "$1").replace(/(?:https?|ryoni):\/\/\S+/gi, "")
      .replace(/[`*_|~]+/g, " ").replace(/\s+/g, " ").replace(/ ([,.;:!?])/g, "$1").trim());
  }
  if (text.length > 12000) lines.push("The rest of the reply is in chat.");
  const passages: string[] = [];
  let remaining = lines.filter(Boolean).join("\n");
  while (remaining.length > 620) {
    const part = remaining.slice(0, 620);
    const sentence = Math.max(part.lastIndexOf(". "), part.lastIndexOf("\n"), part.lastIndexOf("。"));
    const end = sentence > 240 ? sentence + 1 : part.lastIndexOf(" ") > 240 ? part.lastIndexOf(" ") : part.length;
    passages.push(part.slice(0, end).trim());
    remaining = remaining.slice(end).trimStart();
  }
  if (remaining) passages.push(remaining);
  return passages;
}
