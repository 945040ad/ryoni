import type { AgentProvider } from "../../../../../desktop/src/engine-api";
import { providerName, type ModelSelection } from "../../../../../desktop/src/model";
import type { OmpModelRow } from "../../../../../desktop/src/chat/chat-api";
import { modelKey, openOmp, ompModels, OmpError, type OmpClient, type OmpModel } from "../client";
import { engineHome } from "../../../paths";
import { isHarness } from "../../../../../desktop/src/harness/harness-api";
import { readyModels } from "../../registry";

type LoginChoice = { id: string; name: string; available?: boolean; authenticated?: boolean };

export async function providerCatalog() {
  const client = await openOmp(engineHome, ["--no-session"]);
  try {
    const models = await ompModels(client);
    const { providers: choices = [] } = await client.request<{ providers: LoginChoice[] }>("get_login_providers");
    const providers = new Map<string, AgentProvider>();
    for (const choice of choices) if (choice.available !== false) {
      providers.set(choice.id, { id: choice.id, name: choice.name, connected: !!choice.authenticated, modelCount: 0 });
    }
    for (const model of models) {
      const provider = providers.get(model.provider) ?? { id: model.provider, name: providerName(model.provider), modelCount: 0, connected: true };
      provider.modelCount++;
      provider.connected = true;
      providers.set(model.provider, provider);
    }
    return [...providers.values()].sort((a, b) => +b.connected - +a.connected || a.name.localeCompare(b.name));
  } finally { await client.close(); }
}

export async function providerModels(provider: string) {
  const client = await openOmp(engineHome, ["--no-session"]);
  try { return (await ompModels(client)).filter(model => model.provider === provider).map(model => ({ id: model.id, name: model.name || model.id })); }
  finally { await client.close(); }
}

export async function resolveBotModel(client: OmpClient, selection: ModelSelection) {
  if (selection.provider === "auto") return (await client.request<{ model?: OmpModel }>("get_state")).model;
  return (await ompModels(client)).find(model => model.provider === selection.provider && (!selection.model || model.id === selection.model));
}

export function botModelSelection(bot: ModelSelection, shared: ModelSelection): ModelSelection {
  if (bot.provider !== "auto") return bot;
  return { ...shared, thinkingLevel: bot.thinkingLevel ?? shared.thinkingLevel };
}

export async function modelEffort(client: OmpClient, model: OmpModel) {
  const picker = await client.request<{ rows?: OmpModelRow[] }>("get_model_picker", { query: model.provider + "/" + model.id, limit: 5 });
  return picker.rows?.find(row => row.id === model.id && row.provider === model.provider && !row.role);
}

export async function openBotSession(client: OmpClient, choice: ModelSelection, sessionDir: string) {
  const model = await resolveBotModel(client, choice);
  if (!model?.id || !model.provider) throw new OmpError("Choose an available model in Bot settings or set the default model in Settings › Harnesses.");
  // Opening an existing session restores its old effort even after a model switch.
  const effort = choice.thinkingLevel ?? (await modelEffort(client, model).catch(() => undefined))?.thinkingLevel;
  const session = await client.request<{ resumed: boolean; cancelled?: boolean }>("open_session", { sessionDir, ...modelKey(model) }, 45_000);
  if (session.cancelled) throw new OmpError("OMP canceled opening this bot conversation.");
  if (effort && (session.resumed || choice.thinkingLevel)) {
    const state = await client.request<{ thinkingLevels?: string[]; configuredThinkingLevel?: string; thinkingLevel?: string }>("get_state");
    if (state.thinkingLevels?.includes(effort) && (state.configuredThinkingLevel ?? state.thinkingLevel) !== effort) {
      await client.request("set_thinking_level", { level: effort });
    }
  }
  return { model, resumed: session.resumed };
}

export async function previewBotModel(selection: ModelSelection, cwd = engineHome) {
  if (!selection || typeof selection.provider !== "string" || typeof selection.model !== "string") return;
  if (isHarness(selection.harness) && selection.harness !== "omp") {
    const rows = await readyModels(selection.harness), row = rows.find(row => row.provider === selection.provider && (row.id === selection.model || (selection.harness === "ryoni" && !selection.model)));
    return row && { harness: selection.harness, id: row.id, provider: row.provider, name: row.name };
  }
  try {
    const client = await openOmp(cwd, ["--no-session"]);
    try {
      const model = await resolveBotModel(client, selection);
      if (model) return { id: model.id, provider: model.provider, name: model.name };
    }
    finally { await client.close(); }
  } catch { return undefined; }
}
