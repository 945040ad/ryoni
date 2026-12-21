import { newController } from "./src/fixtures";
import { newBot, defaultPreferences, type Bot, type Workspace } from "./src/model";
const diskId = "demo:disk";
const diskThread = "storage-review";
const diskTask = "downloads-pass";

export function initialWorkspace(): Workspace {
  const bots: Bot[] = [
    {
      ...newBot(), id: diskId, name: "Disk steward", icon: "disk",
      purpose: "Review storage and flag files worth a closer look.",
      instructions: "Start with a storage summary. Group candidates by location and explain why each one needs review.",
      systemPrompt: "You are Disk steward, a Ryoku assistant. Review storage usage and propose changes for the owner to approve.",
      memory: "Start with Downloads. The owner reviews candidates before taking action.",
      capabilities: ["system", "storage", "knowledge"],
    },
    {
      ...newBot(), id: "demo:memory", name: "Memory watch", icon: "memory",
      purpose: "Explain memory pressure and keep track of recurring spikes.",
    },
    {
      ...newBot(), id: "demo:updates", name: "Update scout", icon: "radar",
      purpose: "Review pending updates and summarize what needs attention.",
      capabilities: ["system", "packages", "knowledge"],
    },
    {
      ...newBot(), id: "demo:focus", name: "Focus companion", icon: "focus",
      purpose: "Help plan a focused session and identify interruptions.",
    },
    newController(),
  ];
  return {
    version: 2, bots, selectedBot: diskId, selectedThreads: { [diskId]: diskThread }, theme: "dark", preferences: defaultPreferences,
    threads: [{ id: diskThread, botId: diskId, title: "Storage review", messages: [], draft: "", files: [] }],
    tasks: [{ id: diskTask, botId: diskId, title: "Review Downloads", detail: "Measure file types and available space.", status: "planned", threadId: diskThread, action: "storage-review" }],
    routines: [],
    runs: [],
    approvals: [],
  };
}
