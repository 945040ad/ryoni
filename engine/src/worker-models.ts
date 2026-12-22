import type { ModelSelection } from "../../desktop/src/model";
import type { OmpModelRow } from "../../desktop/src/chat/chat-api";
import { OmpError, openOmp, ompModels, type OmpModel } from "./harness/omp/client";
import { botModelSelection, modelEffort } from "./harness/omp/models/connections";
import { engineHome } from "./paths";
import { knownHarnesses, readyModels, ryoniOpensWith } from "./harness/registry";
import { emberStandsIn, harnessNames, isRyoniDefault, type HarnessId, type HarnessStatus } from "../../desktop/src/harness/harness-api";

interface ModelInfo extends OmpModel {
  harness?: HarnessId;
  input?: string[];
  cost?: { input: number; output: number };
  supportsTools?: boolean;
}

function modelInfo(model: ModelInfo, row?: OmpModelRow) {
  const { harness, provider, id, name, cost } = model;
  // Provider records can include URLs and auth headers. Forward only model metadata.
  const priced = cost && Number.isFinite(cost.input) && Number.isFinite(cost.output) &&
    cost.input >= 0 && cost.output >= 0 && (cost.input > 0 || cost.output > 0);
  const roles = (row?.roles as (string | { role: string })[] | undefined)?.map(r => typeof r === "string" ? r : r.role);
  return {
    ...(harness ? { harness } : {}), provider, id, name, input: model.input, supportsTools: model.supportsTools, roles,
    thinkingLevels: row?.thinking, defaultEffort: row?.thinkingLevel,
    estimatedUsdPerMillionTokens: priced ? { input: cost.input, output: cost.output } : undefined,
  };
}

type Available = ReturnType<typeof modelInfo>;

export function routineModel(models: Available[], current?: Available) {
  if (!current) return;
  const candidates = models.filter(m => m.harness === current.harness && m.provider === current.provider && m.supportsTools !== false &&
    (!m.input || m.input.includes("text")));
  const price = (m: Available) => m.estimatedUsdPerMillionTokens;
  const cheaper = (m: Available) => {
    const cost = price(m), base = price(current);
    return cost && base && cost.input <= base.input && cost.output <= base.output &&
      (cost.input < base.input || cost.output < base.output);
  };
  const small = candidates.find(m => m.roles?.includes("smol"));
  if (small && (!price(small) || !price(current) || cheaper(small))) return small;
  const total = (m: Available) => price(m)!.input + price(m)!.output;
  return candidates.filter(cheaper).sort((a, b) => total(a) - total(b))[0];
}

function otherModels(rows: HarnessStatus[]) {
  return rows.flatMap(({ id: harness, installed, enabled, models }) => harness === "omp" || !installed || !enabled ? []
    : models.map(({ provider, id, name, efforts, effort }) => ({ ...modelInfo({ harness, provider, id, name } as ModelInfo), thinkingLevels: efforts, defaultEffort: effort })));
}

async function ompCatalog(cwd: string, query: string) {
  const client = await openOmp(cwd, ["--no-session"]);
  try {
    const all = await ompModels(client);
    const current = (await client.request<{ model?: OmpModel }>("get_state")).model;
    const picker = await client.request<{ rows?: OmpModelRow[] }>("get_model_picker", { query: all.length > 100 ? query : "", limit: 100 })
      .catch(() => undefined);
    const rows = picker?.rows?.filter(row => !row.role) ?? [];
    return { current, models: all.map(model => modelInfo(model, rows.find(row => row.id === model.id && row.provider === model.provider))) };
  } finally { await client.close(); }
}

export async function workerModels(shared: ModelSelection, cwd = engineHome, query = "", requested?: unknown) {
  // Native model discovery works on a fresh start, including machines without OMP.
  const preferred = shared.harness ?? "omp";
  const desired = requested === "omp" || preferred === "omp";
  await Promise.all([...new Set(["ryoni" as const, preferred])].filter(id => id !== "omp")
    .map(id => readyModels(id).catch(() => [])));
  const opens = isRyoniDefault(shared.provider, shared.model) ? await ryoniOpensWith().catch(() => undefined) : undefined;
  const omp = desired ? await ompCatalog(cwd, query).catch(() => undefined) : undefined;
  const current = omp?.current;
  const models = [...otherModels(knownHarnesses()), ...omp?.models ?? []];
  models.sort((a, b) => Number((b.harness ?? "omp") === preferred) - Number((a.harness ?? "omp") === preferred));
  const resolve = (selection: ModelSelection) => {
    const asked = botModelSelection(selection, shared);
    const choice = opens && isRyoniDefault(asked.provider, asked.model) ? { ...asked, provider: opens.provider, model: opens.id } : asked;
    const provider = choice.provider === "auto" ? current?.provider : choice.provider;
    const id = choice.provider === "auto" ? current?.id : choice.model;
    const row = models.find(m => (m.harness ?? "omp") === (choice.harness ?? "omp") && m.provider === provider && (!id || m.id === id))
      ?? (choice.harness === "ryoni" && emberStandsIn(choice.provider, choice.model) ? models.find(m => m.harness === "ryoni" && m.provider === "ember") : undefined)
      ?? (choice.provider === "auto" && current ? modelInfo(current) : undefined);
    return row && { ...row, thinkingLevel: choice.thinkingLevel ?? row.defaultEffort };
  };
  const defaultModel = resolve(shared);
  return { models, resolve, defaultModel, routine: routineModel(models, defaultModel) };
}

export type WorkerModels = Awaited<ReturnType<typeof workerModels>>;

export function modelOptions(catalog: WorkerModels, input: Record<string, unknown>) {
  const { defaultModel, routine } = catalog;
  const query = typeof input.query === "string" ? input.query.trim().toLowerCase() : "";
  const terms = query ? query.split(/\s+/) : [];
  const offset = typeof input.offset === "number" && Number.isSafeInteger(input.offset) && input.offset > 0 ? input.offset : 0;
  const matches = catalog.models.filter(m => {
    if (input.provider && input.provider !== m.provider || input.harness && input.harness !== (m.harness ?? "omp")) return false;
    const label = ((m.harness ? `${m.harness} ${harnessNames[m.harness]} ` : "") + m.provider + "/" + m.id + " " + (m.name ?? "")).toLowerCase();
    // A version typed separately ("Luna 6") should not match part of "5.6".
    return terms.every(term => /^\d+(?:\.\d+)*$/.test(term)
      ? label.match(/\d+(?:\.\d+)*/g)?.includes(term) : label.includes(term));
  });
  if (query) {
    const rank = (m: Available) => (m.id.toLowerCase() === query ? 2 : 0) + (m.provider === defaultModel?.provider ? 1 : 0);
    matches.sort((a, b) => rank(b) - rank(a) || a.id.length - b.id.length);
  }
  const models = matches.slice(offset, offset + 30);
  return { defaultModel: defaultModel ?? null, routineCandidate: routine, models,
    total: matches.length, nextOffset: offset + models.length < matches.length ? offset + models.length : undefined };
}

export async function workerSelection(prior: ModelSelection, input: Record<string, unknown>, catalog: WorkerModels, cwd = engineHome) {
  const next: ModelSelection = { harness: prior.harness, provider: prior.provider, model: prior.model, thinkingLevel: prior.thinkingLevel };
  const explicit = input.provider !== undefined || input.model !== undefined || input.harness !== undefined;
  if (explicit) {
    if ((input.provider !== undefined && typeof input.provider !== "string") || (input.model !== undefined && typeof input.model !== "string")) {
      throw new OmpError("Provide the exact provider and model IDs from ryoni_bots models.");
    }
    const provider = typeof input.provider === "string" ? input.provider.trim() : "";
    const model = typeof input.model === "string" ? input.model.trim() : "";
    if (provider === "auto" && !model) {
      next.harness = undefined;
      next.provider = "auto";
      next.model = "";
    } else {
      const candidates = catalog.models.filter(m => m.id === model && (!provider || m.provider === provider));
      const harness = input.harness ?? (candidates.length === 1 ? candidates[0].harness : catalog.defaultModel?.harness);
      const matches = candidates.filter(m => (m.harness ?? "omp") === (harness ?? "omp"));
      if (!model || matches.length !== 1 || (input.provider !== undefined && !provider)) {
        throw new OmpError("Choose the exact harness, provider and model IDs from ryoni_bots models, or provider auto to follow the bot default.");
      }
      next.harness = matches[0].harness;
      next.provider = matches[0].provider;
      next.model = matches[0].id;
    }
  } else if (input.workload === "routine" && catalog.routine) {
    next.harness = catalog.routine.harness;
    next.provider = catalog.routine.provider;
    next.model = catalog.routine.id;
  }
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(next.provider) || next.model.length > 240) {
    throw new OmpError("This model ID cannot be saved in Bot settings. Choose another model.");
  }
  if (next.harness !== prior.harness || next.provider !== prior.provider || next.model !== prior.model) next.thinkingLevel = undefined;
  if (input.thinkingLevel !== undefined) {
    const level = input.thinkingLevel;
    if (level === "default") next.thinkingLevel = undefined;
    else {
      const model = catalog.resolve(next);
      if (!model) throw new OmpError("Choose an available model before setting reasoning effort.");
      let levels = model.thinkingLevels;
      if (!levels && !next.harness) {
        const client = await openOmp(cwd, ["--no-session"]);
        try { levels = (await modelEffort(client, model))?.thinking; }
        finally { await client.close(); }
      }
      if (typeof level !== "string" || !levels?.includes(level)) {
        throw new OmpError("Choose supported reasoning effort for this model. Available levels include " + (levels?.join(", ") || "default") + ".");
      }
      next.thinkingLevel = level;
    }
  }
  return next;
}
