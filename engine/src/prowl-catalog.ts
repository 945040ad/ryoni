import type { ProwlField, ProwlGroup, ProwlOperation } from "../../desktop/src/prowl-api";

type Values = Record<string, string | boolean>;
type Command = { args: string[]; stdin?: string; text?: boolean; graph?: boolean };
export interface Operation extends ProwlOperation { command: (values: Values) => Command; agent?: boolean; long?: boolean }

const query: ProwlField = { key: "query", label: "Question or search terms" };
const path: ProwlField = { key: "query", label: "Path in the project" };
const symbol: ProwlField = { key: "query", label: "Symbol name or ID" };
const item = (label: string): ProwlField => ({ key: "query", label });
const folder = (label: string): ProwlField => ({ key: "query", label, kind: "folder" });
const withBody = (label: string): ProwlField => ({ key: "body", label, kind: "body" });
const option = (key: string, label: string): ProwlField => ({ key, label, kind: "check", optional: true });
const optional = (key: string, label: string): ProwlField => ({ key, label, optional: true });
const val = (values: Values, key = "query") => String(values[key] ?? "");
const flags = (values: Values, ...keys: string[]) => keys.flatMap(key => val(values, key) ? [`--${key}=${val(values, key)}`] : []);
const args = (base: string[], fields: ProwlField[]): Operation["command"] => values =>
  ({ args: fields.length ? [...base, "--", val(values)] : [...base] });

function read(id: string, label: string, group: ProwlGroup, base: string[], fields: ProwlField[] = [], project = true, agent = false): Operation {
  return { id, label, group, project, fields, agent, command: args(base, fields) };
}

const code = (id: string, label: string, fields: ProwlField[] = [path], flags: string[] = []) => read(id, label, "Code", [id, ...flags], fields, true, true);
const git = (id: string, label: string, base: string[], fields: ProwlField[] = []) => read(id, label, "Git & review", base, fields);
const docs = (id: string, label: string, base: string[], fields: ProwlField[] = []) => read(id, label, "Docs & knowledge", base, fields);
const memory = (id: string, label: string, base: string[], fields: ProwlField[] = [], project = true) => read(id, label, "Memory & artifacts", base, fields, project);
const model = (id: string, label: string, base: string[], fields: ProwlField[] = [], project = false) => read(id, label, "Models & setup", base, fields, project);

function change(operation: Operation, confirm?: string, long = false): Operation { return { ...operation, confirm, long }; }

const integrations = optional("integrations", "Integrations (comma-separated, auto or all)");
const setupFields: ProwlField[] = [integrations, optional("languages", "Indexed languages (comma-separated or auto)"),
  { ...optional("ai-provider", "Search assistance"), choices: [{ value: "static", label: "Built-in, local" }, { value: "ollama", label: "Ollama" }, { value: "agent", label: "Agent helper" }] },
  { ...optional("tier", "Model tier"), choices: ["fast", "smart", "max"].map(value => ({ value, label: value })) },
  optional("ai-command", "Custom helper command (agent only)")];

function setup(id: string, label: string, mode: string[], fields: ProwlField[], confirmation?: string): Operation {
  return { ...change(model(id, label, ["init"], fields, true), confirmation, true),
    command: values => ({ args: ["init", "--no-input", ...mode, ...flags(values, ...fields.map(field => field.key))] }) };
}

export const prowlOperations: Operation[] = [
  read("context", "Find cited context", "Code", ["context", "search", "--budget-tokens", "1200", "--response-bytes", "8192"], [query], true, true),
  code("search", "Search code", [query], ["--limit", "8"]), code("find", "Find symbols", [symbol], ["--limit", "12"]),
  code("def", "Read a definition", [symbol]), code("outline", "Outline a file"), code("peek", "Read a cited line range", [item("Citation such as src/app.ts:40-64")]),
  code("brief", "Brief a subsystem", [path], ["--limit", "8"]),
  change(read("overview", "Refresh the project map", "Code", ["overview"]), "Refresh the Prowl map in this project’s AGENTS.md when it has opted in?"),
  code("orient", "Orient in the project", []), code("relations", "File relations"),
  code("traverse", "Traverse dependencies", [path], ["--response-bytes", "8192"]),
  code("callers", "Find callers"), code("callees", "Find dependencies"), code("references", "Find references", [symbol], ["--limit", "12"]),
  code("impact", "Inspect blast radius"), code("tests", "Find related tests"), code("sketch", "Sketch a UI"),
  code("clusters", "Browse subsystems", []), code("entrypoints", "Find entrypoints", []), code("hotspots", "Show hotspots", []),
  code("violations", "Check code consistency", [], ["--limit", "12"]), code("doctor", "Diagnose the project", []),
  code("span", "Identify a source span", [symbol]),
  { ...read("context-get", "Retrieve selected context IDs", "Code", ["context", "get"], [withBody("Context IDs, one per line")]),
    command: values => ({ args: ["context", "get", "--budget-tokens", "1200", "--", ...val(values, "body").split(/\s+/).filter(Boolean).slice(0, 30)] }) },
  read("context-traces", "Inspect recent context requests", "Code", ["context", "traces"]),
  { ...read("batch", "Run a shared-budget context batch", "Code", ["batch"], [withBody("Request array JSON")]),
    command: values => ({ args: ["batch", "--response-bytes", "16384"], stdin: val(values, "body") }) },
  { ...read("explore", "Explore a folder in a scratch index", "Code", ["explore"], [folder("Folder to explore"), { key: "question", label: "Question" }], false), long: true,
    command: values => ({ args: ["explore", "--question", val(values, "question"), "--budget-tokens", "1200", "--", val(values)] }) },
  change(read("bench", "Benchmark token savings", "Code", ["bench", "--budget-tokens", "1200"], [query]), undefined, true),
  { ...read("graph", "Export dependency graph", "Code", ["graph"]), long: true, command: () => ({ args: ["graph"], text: true, graph: true }) },
  git("git-status", "Inspect Git state", ["git", "status"]), git("history", "Trace symbol history", ["history", "--limit", "10"], [symbol]),
  { ...git("git-preflight", "Validate a staged commit candidate", ["git", "preflight"], [item("Candidate ID from Git state"), withBody("Owned paths, one per line")]),
    command: values => ({ args: ["git", "preflight", "--action=commit", "--expect", val(values),
      ...val(values, "body").split("\n").map(path => path.trim()).filter(Boolean).slice(0, 500).flatMap(path => ["--owned", path])] }) },
  { ...git("publication-preflight", "Validate a publication candidate", ["git", "preflight"], [item("Full source commit ID"),
    { key: "remote", label: "Remote alias" }, { key: "target", label: "Destination ref such as refs/heads/main" }]),
    command: values => ({ args: ["git", "preflight", "--action=publish", "--source", val(values), "--remote", val(values, "remote"), "--target", val(values, "target")] }) },
  git("changed", "Map changed files", ["changed"]), git("wip", "Inspect work in progress", ["wip"]),
  change(git("review-plan", "Create a local review plan", ["review", "plan"]), undefined, true),
  { ...git("review-commit", "Plan a review of a commit", ["review", "plan"], [{ key: "commit", label: "Commit ref" }]), long: true,
    command: values => ({ args: ["review", "plan", ...flags(values, "commit")] }) },
  { ...git("review-range", "Plan a review of a branch range", ["review", "plan"], [{ key: "base", label: "Base ref" }, optional("head", "Head ref (defaults to HEAD)")]), long: true,
    command: values => ({ args: ["review", "plan", ...flags(values, "base", "head")] }) },
  git("review-unit", "Open a review unit", ["review", "unit"], [item("Review ID / unit ID")]),
  { ...git("review-check", "Validate a review report", ["review", "check"], [item("Review ID"), withBody("Report JSON")]),
    command: values => ({ args: ["review", "check", "--review", val(values), "--report", "-"], stdin: val(values, "body") }) },
  docs("docs-list", "Documentation sources", ["docs", "list"], []),
  read("docs-search", "Search indexed documentation", "Docs & knowledge", ["docs", "search", "--budget-tokens", "1000"], [query], true, true),
  { ...docs("docs-add", "Add documentation source", ["docs", "add"], [item("HTTPS URL or absolute Markdown folder"), option("local", "Local folder")]), long: true,
    command: values => ({ args: ["docs", "add", ...(values.local ? ["--local"] : ["--max-pages", "80"]), "--", val(values)] }) },
  change(docs("docs-remove", "Remove a documentation source", ["docs", "remove"], [item("Source name")]), "Remove this source from the Prowl index?"),
  docs("knowledge-list", "Browse accepted knowledge", ["knowledge", "list"]),
  docs("knowledge-show", "Open an accepted document", ["knowledge", "show"], [item("Document path or ID")]),
  docs("knowledge-lint", "Validate knowledge and citations", ["knowledge", "lint"]),
  docs("knowledge-export", "Export reviewed knowledge", ["knowledge", "export"], [folder("Export directory")]),
  change(docs("knowledge-init", "Initialize reviewed knowledge", ["knowledge", "init"]), "Create the trackable Prowl knowledge bundle in this project?"),
  { ...docs("knowledge-propose", "Propose a knowledge document", ["knowledge", "propose"],
    [{ key: "query", label: "Bundle-relative target" }, { key: "title", label: "Title" }, { key: "type", label: "Document type" }, withBody("Proposal")]),
    command: values => ({ args: ["knowledge", "propose", "--target", val(values), "--title", val(values, "title"), "--type", val(values, "type"),
      "--body", val(values, "body")] }) },
  change(docs("knowledge-accept", "Accept a reviewed proposal", ["knowledge", "accept"], [item("Proposal ID")]), "Accept this proposal into the project’s reviewed knowledge?"),
  change(docs("knowledge-reject", "Reject a proposal", ["knowledge", "reject"], [item("Proposal ID")]), "Reject this pending proposal?"),
  memory("brain-status", "Notebook status", ["brain", "status"], [], false),
  memory("brain-policy", "Project privacy policy", ["brain", "policy"]),
  { ...memory("brain-policy-set", "Change project privacy", ["brain", "policy"],
    [option("memory-enabled", "Retain project memory"), option("sensitive", "Mark project sensitive"),
      option("share-reusable", "Share reusable observations"), option("excluded", "Exclude from automatic indexing")]),
    confirm: "Apply these project-wide Prowl privacy choices?",
    command: values => ({ args: ["brain", "policy", ...Object.entries(values).map(([key, value]) => `--${key}=${value}`)] }) },
  memory("brain-recall", "Recall project memory", ["brain", "recall", "--response-bytes", "8192"], [query]),
  memory("brain-show", "Open a memory reference", ["brain", "show"], [item("Canonical brain reference")]),
  memory("vault-status", "Show notebook vault binding", ["brain", "vault", "status"]),
  memory("vault-preview", "Preview a notebook vault binding", ["brain", "vault", "preview"], [folder("Vault subtree")]),
  change(memory("vault-bind", "Bind the notebook to a vault", ["brain", "vault", "bind", "--yes"], [folder("Dedicated vault subtree")]),
    "Move the canonical Prowl notebook into this vault subtree?"),
  change(memory("vault-unbind", "Restore the default notebook location", ["brain", "vault", "unbind", "--yes"]),
    "Move the canonical notebook back to Prowl’s default location?"),
  { ...memory("brain-feedback", "Record memory feedback", ["brain", "feedback"], [item("Canonical brain reference"), { key: "outcome", label: "Outcome: helpful, confirmed, wrong or outdated" }]),
    command: values => ({ args: ["brain", "feedback", "--outcome", val(values, "outcome"), "--", val(values)] }) },
  { ...memory("brain-export", "Export selected memory", ["brain", "export"], [folder("Export directory"), { key: "reference", label: "Canonical brain reference" }]),
    command: values => ({ args: ["brain", "export", "--", val(values), val(values, "reference")] }) },
  { ...memory("learn-ingest", "Import a Prowl observation", ["learn", "ingest"], [withBody("Event-v1 JSON or JSONL")]),
    command: values => ({ args: ["learn", "ingest"], stdin: val(values, "body") }) },
  { ...memory("brain-note", "Save a durable note", ["brain", "note", "put"], [item("Note path such as notes/summary.md"), { key: "title", label: "Title" }, withBody("Note")]),
    command: values => ({ args: ["brain", "note", "put", "--title", val(values, "title"), "--file", "-", "--", val(values)], stdin: val(values, "body") }) },
  change(memory("brain-forget", "Forget a memory reference", ["brain", "forget"], [item("Canonical brain reference")]), "Permanently forget this memory?"),
  { ...memory("brain-reenable", "Allow fresh observations after forgetting", ["brain", "reenable"], [item("Canonical brain reference"),
    { key: "generation", label: "Barrier generation" }, withBody("Owner instruction JSON")]), confirm: "Allow fresh observations for this memory reference?",
    command: values => ({ args: ["brain", "reenable", "--yes", ...flags(values, "generation"), "--file", "-", "--", val(values)], stdin: val(values, "body") }) },
  { ...memory("brain-relocate", "Relocate a registered workspace", ["brain", "relocate"], [folder("New workspace folder"),
    { key: "project", label: "Prowl project ID" }, { key: "worktree", label: "Prowl worktree ID" }], false), confirm: "Relocate this registered worktree and its memory to the selected folder?",
    command: values => ({ args: ["brain", "relocate", "--yes", ...flags(values, "project", "worktree"), "--", val(values)] }) },
  memory("brain-projects", "View registered project and worktree IDs", ["brain", "projects", "--limit", "100", "--response-bytes", "1048576"], [], false),
  change(memory("brain-maintain", "Maintain local memory", ["brain", "maintain"]), undefined, true),
  memory("artifact-search", "Search retained outputs", ["artifacts", "search"], [query]),
  memory("artifact-open", "Recover retained output", ["artifacts", "get", "--bytes", "4096"], [item("Artifact handle")]),
  { ...memory("artifact-save", "Retain an output", ["artifacts", "ingest"], [item("Output label"), withBody("Output")]),
    command: values => ({ args: ["artifacts", "ingest", "--title", val(values)], stdin: val(values, "body") }) },
  change(memory("artifact-prune", "Prune expired output", ["artifacts", "prune"]), "Purge expired retained output?"),
  model("models-list", "Model catalog and licenses", ["models", "list"]),
  model("models-status", "Installed local models", ["models", "status"]),
  model("model-info", "Inspect a model", ["models", "info"], [item("Model catalog name")]),
  change(model("model-verify", "Verify model files", ["models", "verify"], [item("Model catalog name")]), undefined, true),
  change(model("model-install", "Install a local model", ["models", "install", "--accept-license"], [item("Model catalog name")]),
    "Download the selected model and accept its catalog license?", true),
  change(model("model-remove", "Remove an optional model", ["models", "remove"], [item("Model catalog name")]), "Remove this local model’s files?"),
  change(model("models-evaluate", "Evaluate bundled models", ["models", "evaluate"]), undefined, true),
  change(model("index", "Build or refresh project index", ["init", "--no-input", "--integrations", "none"], [], true), undefined, true),
  model("attach", "Attach an existing project", ["brain", "projects", "attach"], [folder("Absolute project folder")]),
  change(model("restart", "Rebuild the project index", ["restart"], [], true), "Rebuild the derived index and restart Prowl servers for this project?", true),
  setup("setup-preview", "Preview project integrations", ["--dry-run"], [integrations]),
  setup("setup-configure", "Configure indexing and integrations", ["--reconfigure", "--yes"], setupFields, "Apply these Prowl indexing and integration settings?"),
  setup("setup-remove", "Remove Prowl integration entries", ["--remove-integrations", "--yes"], [integrations], "Remove the selected Prowl-owned integration entries?"),
  model("workflow", "Inspect a native workflow", ["capabilities", "get"], [item("Workflow identifier")]),
  model("discovery", "Discover native workflows", ["capabilities", "search"], [query]),
  model("bootstrap", "Inspect agent bootstrap", ["agent", "boot", "--response-bytes", "8192"], [], true),
  model("version", "Engine version", ["version"]),
  change(model("update", "Update the installed engine", ["update"]), "Run Prowl’s updater and restart its running servers?", true),
  model("skills-preview", "Preview OMP skills installation", ["skills", "--clients", "omp"]),
  change(model("skills-install", "Install Prowl skills for OMP", ["skills", "--clients", "omp", "--yes"]),
    "Install Prowl’s release-matched skills into the OMP profile on this device?"),
];
