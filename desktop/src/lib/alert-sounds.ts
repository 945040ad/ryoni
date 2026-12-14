export type AlertSound = "finished" | "attention";

/** Frequency in Hz, start and length in seconds. Rising for finished work, two level taps for a question. */
const notes: Record<AlertSound, [number, number, number][]> = {
  finished: [[587, 0, 0.16], [880, 0.11, 0.3]],
  attention: [[784, 0, 0.13], [784, 0.19, 0.24]],
};
const playingUntil: Partial<Record<AlertSound, number>> = {};

const length = (sound: AlertSound) => Math.max(...notes[sound].map(([, start, duration]) => start + duration));

/** Several chats can finish together. The same sound plays once then, not on top of itself. */
export function claimSound(sound: AlertSound, now = Date.now()) {
  if (now < (playingUntil[sound] ?? 0)) return false;
  playingUntil[sound] = now + length(sound) * 1000;
  return true;
}

export function playSound(sound: AlertSound) {
  if (!claimSound(sound)) return;
  // A context holds an audio stream open, so each sound closes its own.
  const context = new AudioContext();
  for (const [frequency, start, duration] of notes[sound]) {
    const tone = context.createOscillator(), level = context.createGain(), at = context.currentTime + 0.02 + start;
    tone.frequency.value = frequency;
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(0.14, at + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    tone.connect(level).connect(context.destination);
    tone.start(at);
    tone.stop(at + duration);
  }
  window.setTimeout(() => void context.close(), length(sound) * 1000 + 200);
}

export function playBoth() {
  playSound("finished");
  window.setTimeout(() => playSound("attention"), 900);
}
