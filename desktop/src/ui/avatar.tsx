import {
  BookOpenIcon as BookOpen, RobotIcon as Bot, CompassIcon as Compass, FlameIcon as Flame,
  CrosshairIcon as Focus, HardDriveIcon as HardDrive, MemoryIcon as MemoryStick,
  TreeStructureIcon as Network, TargetIcon as Radar, ShieldIcon as Shield, TerminalWindowIcon as Terminal,
  WrenchIcon as Wrench,
} from "@phosphor-icons/react";
import type { IconName } from "../model";

export const iconSet = {
  bot: Bot, disk: HardDrive, memory: MemoryStick, radar: Radar, focus: Focus, shield: Shield,
  terminal: Terminal, wrench: Wrench, network: Network, book: BookOpen, flame: Flame, compass: Compass,
};

export function Avatar({ icon, size = "normal" }: { icon: IconName; size?: "small" | "normal" | "large" }) {
  const Glyph = iconSet[icon] ?? Bot;
  return <span className="avatar" data-size={size} aria-hidden="true"><Glyph weight="fill" /></span>;
}
