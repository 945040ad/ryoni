// An address by itself is a research request, not permission to open the panel.
// Keep the visible tool out of that turn's catalog; the user can always open a card themselves.
export function asksForPanel(message: string) {
  const words = message.replace(/https?:\/\/\S+/giu, " ");
  if (/\b(?:don['’]t|do not|without|no need to)\b[^.!?\n]*(?:browser|panel|watch|take over|sign in)/iu.test(words)) return false;
  return /\b(?:browser panel|visible browser|side panel|(?:open|show|use)\b[^.!?\n]*(?:in (?:the|a) browser|the browser)|(?:let me|i (?:want|need) to|so i can) (?:watch|take over|sign in|log in))\b/iu.test(words);
}
