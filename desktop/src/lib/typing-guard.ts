// The 1.5 second rule follows T3 Code's composer typing guard, MIT. See licenses/t3code-MIT.txt.
export const typingPause = 1500;
let lastKey = -Infinity;

if (typeof window !== "undefined") window.addEventListener("keydown", event => {
  if (event.target instanceof Element && event.target.closest(".composer")) noteTyping();
}, true);

export function noteTyping(at = Date.now()) { lastKey = at; }

/** A question that appears now would land under keys meant for the composer. */
export const justTyped = (now = Date.now()) => now - lastKey < typingPause;

/**
 * Whether a click on a question may count. The next question takes the place of the last one, so a double click must not answer it,
 * and a question that interrupted typing ignores the keyboard (`detail` is 0) until the user has had time to look up.
 */
export function mayAnswer(shown: { at: number; typing: boolean }, event: { detail: number }, now = Date.now()) {
  return now - shown.at >= (shown.typing && !event.detail ? typingPause : 450);
}
