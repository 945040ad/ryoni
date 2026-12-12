export const detailNames = {
  goal: "Goal", tasks: "Tasks", agents: "Subagents", servers: "Servers", lineage: "Lineage",
  questions: "Side chats", project: "Project and Git", usage: "Usage and context", limits: "Provider limits", schedule: "Automations", load: "Machine load",
};
export type DetailBlock = keyof typeof detailNames;

// The current goal, tasks and running agents stay available even when they need to scroll.
const collapseOrder: DetailBlock[] = ["load", "limits", "usage", "schedule", "lineage", "questions", "project", "servers"];

export function fitDetails(heights: Partial<Record<DetailBlock, number>>, room: number) {
  const hidden: DetailBlock[] = [];
  let needed = Object.values(heights).reduce((total, height) => total + height, 0);
  for (const key of collapseOrder) {
    if (needed <= room) break;
    const height = heights[key];
    if (!height || height === needed) continue;
    hidden.push(key);
    needed -= height;
  }
  return hidden;
}
