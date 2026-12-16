import { strict as assert } from "node:assert";
import test from "node:test";
import { createModels, fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { Agent } from "@earendil-works/pi-agent-core";
import { computerChoice, computerTask, keepNewestImages } from "./src/computer";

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
  const result = await computerTask("Open Track 47", { models: models as any, model: faux.getModel(), hands, Agent, usageLog: false });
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


// The agent uses Ryoni's own providers, set in Ryoni's settings, never the
// pi TUI's sign-ins: the fastest model of the first one connected.
test("the computer model follows Ryoni's connected providers", () => {
  assert.deepEqual(computerChoice(["openai", "anthropic"]), { provider: "anthropic", id: "claude-haiku-5-5" });
  assert.deepEqual(computerChoice(["charm", "openai"]), { provider: "charm", id: "prism-flash" });
  assert.deepEqual(computerChoice(["openai"]), { provider: "openai", id: "gpt-6-luna" });
  assert.deepEqual(computerChoice(["openai", "charm"], "charm/prism-core"), { provider: "charm", id: "prism-core" });
  assert.equal(computerChoice(["mistral"]), undefined);
  // Ember works the desktop when nothing the owner connected can, and never ahead of it
  assert.deepEqual(computerChoice(["ember"]), { provider: "ember", id: "ember" });
  assert.deepEqual(computerChoice(["ember", "anthropic"]), { provider: "anthropic", id: "claude-haiku-5-5" });
});
