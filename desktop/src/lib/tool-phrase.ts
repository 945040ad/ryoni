const phrases: Record<string, string> = {
  ryoni_ask_owner: "Asking for your input", ryoni_tasks: "Checking assignments", ryoni_bots: "Managing bots", ryoni_workspace: "Checking Ryoni",
  ryoni_ryoport: "Using Ryoport", ryoni_ryoku: "Using Ryoku desktop controls", ryoni_prowl: "Using Prowl",
  web_search: "Searching the web", web_fetch: "Reading a web page", bash: "Running a command", read: "Reading a file",
  edit: "Editing files", write: "Editing files", grep: "Searching files", find: "Searching files",
};

/** What a running tool is doing, in words. */
export function toolPhrase(name: string, visual?: string) {
  if (visual === "browser") return "Using the browser";
  if (visual === "computer") return "Using the desktop";
  return phrases[name] ?? `Tool · ${name.replaceAll("_", " ")}`;
}
