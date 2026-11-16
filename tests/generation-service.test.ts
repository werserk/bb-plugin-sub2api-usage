import assert from "node:assert/strict";
import test from "node:test";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { registerGenerationService } from "../generation-service.js";

const config = {
  label: "Fixture", baseUrl: "https://gateway.example", keyCommand: "/fixture/key", providerId: "acp-fixture",
  generationProtocol: "anthropic", generationHostId: "host_bound",
};

test("disabled, unbound, invalid and old-core setups do not register generation", () => {
  for (const changes of [{ generationProtocol: "disabled" }, { generationProtocol: "other" }, { generationHostId: "" }, { baseUrl: "http://gateway.example" }]) {
    const { bb, harness } = createFakePluginHost();
    registerGenerationService(bb, { ...config, ...changes });
    assert.equal(harness.registrations.aiServiceRegistrations.length, 0);
  }
  const { bb, harness } = createFakePluginHost();
  Object.defineProperty(bb.experimental_aiServices, "experimental_generate", { value: undefined });
  registerGenerationService(bb, config);
  assert.equal(harness.registrations.aiServiceRegistrations.length, 0);
});

test("generation remains bound to the configured host and rejects mismatched selections", async () => {
  const { bb, harness } = createFakePluginHost({
    sdk: { system: { config: async () => { throw new Error("Primary host must not be consulted"); } } },
    experimental_callHostRpc: (call) => call.method === "generation.models"
      ? [{ id: "claude-haiku-5-5", displayName: "Haiku" }]
      : { text: "ok", model: "claude-haiku-5-5", actualModel: "claude-haiku-5-5", actualServiceTier: null, finishReason: "stop", usage: null },
  });
  registerGenerationService(bb, config);
  const service = harness.registrations.aiServiceRegistrations[0]?.experimental_text;
  assert.ok(service);
  const signal = new AbortController().signal;
  const models = await service.models({ signal });
  const model = models[0];
  assert.ok(model);
  const selected = { ...model, capabilities: { ...model.capabilities, serviceTiers: model.capabilities.serviceTiers ?? [] } };
  assert.equal(model.hostId, "host_bound");
  assert.equal(model.profile, "anthropic:acp-fixture");
  const request = { model: model.id, messages: [{ role: "user" as const, content: "test" }], maxOutputTokens: null, temperature: null, reasoningEffort: null, serviceTier: null, timeoutMs: 1000 };
  await service.generate(request, { signal, model: selected });
  assert.equal(harness.inspection.experimental_hostRpcCalls.at(-1)?.hostId, "host_bound");
  assert.throws(() => service.generate(request, { signal, model: { ...selected, hostId: "host_changed" } }), /binding changed/);
  assert.throws(() => service.generate(request, { signal, model: { ...selected, profile: "other" } }), /binding changed/);
});
