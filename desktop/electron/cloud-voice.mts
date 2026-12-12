// Request formats adapted from T3 Code's CloudSpeech.ts, MIT. See licenses/t3code-MIT.txt.
export type CloudVoiceProvider = "openai" | "grok" | "openrouter" | "elevenlabs";
export type CloudVoiceModel = { id: string; name: string };

const providers = {
  openai: { name: "OpenAI", url: "https://api.openai.com/v1/audio/transcriptions", model: "gpt-transcribe" },
  grok: { name: "Grok Voice", url: "https://api.x.ai/v1/stt", model: "grok-voice-transcribe-2.0" },
  openrouter: { name: "OpenRouter", url: "https://openrouter.ai/api/v1/audio/transcriptions", model: "openai/whisper-large-v3-turbo" },
  elevenlabs: { name: "ElevenLabs", url: "https://api.elevenlabs.io/v1/speech-to-text", model: "scribe_v3" },
};
const openRouterCatalog = "https://openrouter.ai/api/v1/models?output_modalities=transcription&zdr=true";
const modelId = /^[a-z\d][a-z\d._:/-]{0,159}$/i;
let recentModels: { until: number; models: CloudVoiceModel[] } | undefined;

export function isCloudVoiceProvider(value: unknown): value is CloudVoiceProvider {
  return typeof value === "string" && Object.hasOwn(providers, value);
}

export async function responseJson(response: Response, limit: number): Promise<unknown> {
  if (!response.body) return undefined;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error("The speech provider response was too large.");
      }
      body += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally { reader.releaseLock(); }
}

function failed(provider: CloudVoiceProvider, status: number) {
  const name = providers[provider].name;
  if (status === 401 || status === 403) return new Error(`${name} rejected the speech API key. Check Voice settings.`);
  if (status === 402) return new Error(`${name} requires available speech credits.`);
  if (status === 429) return new Error(`${name} is rate limited. Try again in a moment.`);
  if (status === 400 || status === 404 || status === 422) return new Error(`${name} could not use this model or recording.`);
  return new Error(`${name} could not transcribe the recording (HTTP ${status}).`);
}

export async function listCloudVoiceModels(provider: CloudVoiceProvider, request = fetch): Promise<CloudVoiceModel[]> {
  const model = providers[provider].model;
  if (provider === "elevenlabs") return [{ id: model, name: "Scribe v3" }, { id: "scribe_v2", name: "Scribe v2" }];
  if (provider === "openai") return [{ id: model, name: "GPT Transcribe" }];
  if (provider === "grok") return [{ id: model, name: "Grok Voice Transcribe 2.0" }];
  if (recentModels && recentModels.until > Date.now()) return recentModels.models;
  try {
    const response = await request(openRouterCatalog, { redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw failed(provider, response.status);
    const catalog = await responseJson(response, 1024 * 1024) as { data?: { id?: unknown; name?: unknown }[] } | undefined;
    if (!Array.isArray(catalog?.data)) throw new Error("Invalid model catalogue.");
    const models = catalog.data.flatMap(row => typeof row?.id === "string" && modelId.test(row.id)
      ? [{ id: row.id, name: typeof row.name === "string" ? row.name.slice(0, 130).trim() || row.id : row.id }] : []);
    recentModels = { until: Date.now() + 600_000, models };
    return models;
  } catch { throw new Error("Could not load OpenRouter's speech models."); }
}

type CloudRequest = { provider: CloudVoiceProvider; model?: string; language?: string; key: string; wav: Uint8Array; signal: AbortSignal };

export async function transcribeCloud({ provider, key, language, model, wav, signal }: CloudRequest, request = fetch) {
  const info = providers[provider];
  const selected = model || info.model;
  if (typeof selected !== "string" || !modelId.test(selected) || provider !== "openrouter" && selected !== info.model && !(provider === "elevenlabs" && selected === "scribe_v2")) {
    throw new Error("Select an available speech model in Voice settings.");
  }
  const headers = new Headers();
  if (provider === "elevenlabs") headers.set("xi-api-key", key);
  else headers.set("Authorization", `Bearer ${key}`);
  let body: BodyInit;
  if (provider === "openrouter") {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify({ model: selected, input_audio: { data: Buffer.from(wav).toString("base64"), format: "wav" }, language, provider: { zdr: true } });
  } else {
    const form = new FormData();
    form.set(provider === "elevenlabs" ? "model_id" : "model", selected);
    if (language) form.set(provider === "openai" ? "languages[]" : provider === "elevenlabs" ? "language_code" : "language", language);
    if (provider === "elevenlabs") form.set("tag_audio_events", "false");
    if (provider === "grok" && language) form.set("format", "true");
    form.set("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "dictation.wav");
    body = form;
  }
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(125_000)]);
  let response: Response;
  try { response = await request(info.url, { method: "POST", headers, body, redirect: "error", signal: deadline }); }
  catch { throw new Error(`${info.name} is unavailable. Check your connection and try again.`); }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw failed(provider, response.status);
  }
  const result = await responseJson(response, 2 * 1024 * 1024).catch(() => undefined) as { text?: unknown } | undefined;
  if (typeof result?.text !== "string") throw new Error(`${info.name} returned an unreadable transcription.`);
  return result.text.trim();
}
