import type { AvatarStateDefinition } from "open-bot-avatar";
import type { AvatarOptions, MountedAvatar } from "open-bot-avatar/dom";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { botCharacters, characterIds, type BotCharacter } from "../bot-characters";
import type { IconName } from "../model";
import { useRyokuHost } from "../use-ryoku-native";
import { Tooltip } from "./tooltip";
import { Avatar } from "./avatar";
import "./bot-portrait.css";

export { characterOf } from "../bot-characters";

const portraits = import.meta.glob<string>("../assets/team/portraits/*.webp", { eager: true, query: "?url", import: "default" });
let canAnimate: boolean | undefined;
function hasRenderer() {
  if (canAnimate === undefined) {
    const probe = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    canAnimate = !!probe;
    probe?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return canAnimate;
}

// The cached pose has no idle sway. Let the renderer ease the body and gaze back to it.
const resting: AvatarStateDefinition = { id: "resting", pose: ({ base }) => base };
const settleMs = 850;

function LivePortrait({ character, animate, working, retain }: {
  character: BotCharacter; animate: boolean; working: boolean; retain: (live: boolean) => void;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const portrait = useRef<MountedAvatar | null>(null);
  const motion = useRef<Pick<AvatarOptions, "state" | "followPointer">>({});
  const reduced = useRyokuHost().status?.look?.reduceMotion;
  useLayoutEffect(() => {
    motion.current = { state: working ? "working" : animate ? "idle" : resting, followPointer: animate };
    portrait.current?.update(motion.current);
    if (animate || working) return;
    const timer = window.setTimeout(() => retain(false), settleMs);
    return () => window.clearTimeout(timer);
  }, [animate, working, retain]);

  useEffect(() => {
    if (reduced) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    const canPlay = () => visible && !media.matches && !document.hidden;
    async function refresh() {
      if (!canPlay()) {
        portrait.current?.destroy();
        portrait.current = null;
        retain(false);
        return;
      }
      if (!hasRenderer() || portrait.current || motion.current.state === resting) return;
      try {
        const { renderPortrait } = await import("./portrait-renderer");
        if (host.current && !portrait.current && canPlay() && motion.current.state !== resting) {
          portrait.current = renderPortrait(host.current, character, motion.current);
          retain(true);
        }
      } catch {
        // Keep the cached pose when a GPU context or the optional renderer is unavailable.
        host.current?.replaceChildren();
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      void refresh();
    });
    observer.observe(host.current!);
    media.addEventListener("change", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      visible = false;
      observer.disconnect();
      portrait.current?.destroy();
      portrait.current = null;
      media.removeEventListener("change", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [character, reduced, retain]);
  return <span className="bot-portrait-live" ref={host} />;
}

export const BotPortrait = memo(function BotPortrait({ character, icon, animate = false, working = false }: {
  character: BotCharacter; icon?: IconName; animate?: boolean; working?: boolean;
}) {
  const [retained, retain] = useState(false);
  return <span className="bot-portrait" data-character={character} data-animate={animate || undefined}
    data-working={working || undefined} aria-hidden="true">
    <img src={portraits[`../assets/team/portraits/${character}.webp`]} alt="" draggable={false} />
    {(animate || working || retained) && <LivePortrait character={character} animate={animate} working={working} retain={retain} />}
    {icon && <Avatar icon={icon} size="small" />}
  </span>;
});

export function CharacterPicker({ value, choose }: { value: BotCharacter; choose: (value: BotCharacter) => void }) {
  const [hovered, setHovered] = useState<BotCharacter>();
  return <fieldset className="character-picker">
    <legend>Character <span>{botCharacters[value][0]}</span></legend>
    <div className="character-grid">
      {characterIds.map(id => (
        <Tooltip key={id} label={botCharacters[id][0]} target={<label className="character-option"
          onPointerEnter={() => setHovered(id)} onPointerLeave={() => setHovered(undefined)}>
          <input type="radio" name="bot-character" value={id} aria-label={botCharacters[id][0]} checked={value === id} onChange={() => choose(id)} />
          <BotPortrait character={id} animate={hovered === id} />
        </label>} />
      ))}
    </div>
  </fieldset>;
}
