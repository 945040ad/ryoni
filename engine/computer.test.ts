import { strict as assert } from "node:assert";
import test from "node:test";
import { createModels, fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { computerTask, keepNewestImages, piCredentials } from "./src/computer";

const image = { type: "image", data: "AAAA", mimeType: "image/png" };

test("a computer task looks, acts and answers through Ryoku's tools", async () => {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  faux.setResponses([
    fauxAssistantMessage([fauxToolCall("screenshot", {})], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxToolCall("click", { x: 10, y: 20 })], { stopReason: "toolUse" }),
    fauxAssistantMessage([fauxText("Track 47 is playing.")]),
  ]);
  const ran: string[] = [];
  const hands = {
    guide: async () => "Ryoku guide",
    tools: async () => ["screenshot", "click"].map(name => ({
      name, label: name, description: name, parameters: { type: "object", properties: {} },
      execute: async (_id: string, params: unknown) => {
        ran.push(`${name} ${JSON.stringify(params)}`);
        return { content: name === "screenshot" ? [image] : [{ type: "text", text: "clicked" }], details: undefined };
      },
    })),
  };
  const result = await computerTask("Open Track 47", { models, model: faux.getModel(), hands, usageLog: false });
  assert.equal(result.reply, "Track 47 is playing.");
  assert.deepEqual(ran, ["screenshot {}", 'click {"x":10,"y":20}']);
  assert.equal(result.steps, 2);
  assert.equal(result.usage.turns, 3);
});

test("only the two newest screenshots stay in what the model reads", () => {
  const shot = (n: number) => ({ role: "toolResult", content: [{ type: "text", text: `shot ${n}` }, image] });
  const kept = keepNewestImages([shot(1), shot(2), { role: "user", content: "hi" }, shot(3)]);
  const images = kept.map((m: any) => Array.isArray(m.content) ? m.content.filter((c: any) => c.type === "image").length : 0);
  assert.deepEqual(images, [0, 1, 0, 1]);
  assert.equal((kept[0] as any).content[1].text, "(older screenshot removed)");
});

test("Ryoni reads and refreshes the pi TUI's sign-ins in pi's own auth.json", async () => {
  const { mkdtemp, stat, readFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { existsSync } = await import("node:fs");
  const dir = await mkdtemp(join(tmpdir(), "ryoni-auth-"));
  const path = join(dir, "auth.json");
  const store = piCredentials(path);
  assert.equal(await store.read("anthropic"), undefined);
  await store.modify("anthropic", async () => ({ type: "api_key", key: "sk-test" }) as any);
  assert.deepEqual(await store.read("anthropic"), { type: "api_key", key: "sk-test" });
  assert.deepEqual(await store.list(), [{ providerId: "anthropic", type: "api_key" }]);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.equal(existsSync(path + ".lock"), false);
  await store.delete("anthropic");
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), {});
});
