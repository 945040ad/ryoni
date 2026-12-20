import { SpeakerHighIcon, SquareIcon } from "@phosphor-icons/react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SpeechProfile } from "../model";
import { speechPassages, speechProfile } from "../lib/read-aloud";
import { Button } from "../ui/button";
import { useVoicePreferences } from "../voice-input";

type Player = { job?: string; audio?: HTMLAudioElement; url?: string };
type Speech = { available: boolean; active?: string; read: (id: string, text: string, preview?: SpeechProfile) => void; stop: () => void };
const Context = createContext<Speech>({ available: false, read: () => {}, stop: () => {} });
export const useSpeech = () => useContext(Context);

/** Only one passage may play. Leaving the conversation cancels synthesis and playback. */
export function SpeechProvider({ scope, voice, notice, children }: { scope: string; voice?: SpeechProfile; notice: (text: string) => void; children: ReactNode }) {
  const [available, setAvailable] = useState(false);
  const [active, setActive] = useState<string>();
  const current = useRef<Player | undefined>(undefined);
  const defaults = useVoicePreferences();
  useEffect(() => {
    void window.ryoni?.speechAvailable?.().then(value => setAvailable(value === true)).catch(() => {});
  }, [scope]);
  const stop = useCallback(() => {
    const player = current.current;
    if (!player) return;
    current.current = undefined;
    if (player.job) void window.ryoni?.voiceCancel(player.job).catch(() => {});
    if (player.audio) { player.audio.onended = player.audio.onerror = null; player.audio.pause(); }
    if (player.url) URL.revokeObjectURL(player.url);
    setActive(undefined);
  }, []);
  useEffect(() => {
    const leave = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", leave);
    return () => { document.removeEventListener("visibilitychange", leave); stop(); };
  }, [stop, scope]);
  const read = useCallback((id: string, text: string, preview?: SpeechProfile) => {
    stop();
    if (!available || document.hidden) return;
    const { speakerLanguage, speakerSpeed, speakerVoice } = speechProfile(preview ?? voice ?? defaults);
    const language = speakerVoice === "standard" ? speakerLanguage : speakerLanguage + "+" + speakerVoice;
    const passages = speechPassages(text);
    if (!passages.length) { notice("There’s no text to read aloud."); return; }
    const player: Player = {};
    current.current = player;
    setActive(id);
    const failed = () => {
      if (current.current !== player) return;
      stop();
      notice("Could not play this reply. Check your audio output and local voice settings.");
    };
    async function next() {
      if (current.current !== player) return;
      const passage = passages.shift();
      if (!passage) { stop(); return; }
      if (player.url) { URL.revokeObjectURL(player.url); player.url = undefined; }
      player.job = crypto.randomUUID();
      try {
        const wave = await window.ryoni?.speechWave(player.job, passage, language, speakerSpeed);
        if (current.current !== player) return;
        player.job = undefined;
        if (!wave) { failed(); return; }
        player.url = URL.createObjectURL(new Blob([wave], { type: "audio/wav" }));
        const audio = player.audio = new Audio(player.url);
        audio.onerror = failed;
        audio.onended = next;
        await audio.play();
      } catch { failed(); }
    }
    void next();
  }, [available, notice, defaults, voice, stop]);
  const value = useMemo(() => ({ available, active, read, stop }), [available, active, read, stop]);
  return <Context value={value}>{children}</Context>;
}

export function ReadReply({ id, text }: { id: string; text: string }) {
  const speech = useSpeech();
  if (!speech.available) return null;
  const playing = id === speech.active;
  const label = playing ? "Stop reading" : "Read aloud";
  return <Button type="button" size="icon-xs" variant="ghost-muted" aria-label={label}
    title={playing ? label : text.length > 12000 ? "Read first 12,000 characters" : "Read aloud on this computer"}
    onClick={() => playing ? speech.stop() : speech.read(id, text)}>
    {playing ? <SquareIcon weight="fill" /> : <SpeakerHighIcon />}
  </Button>;
}
