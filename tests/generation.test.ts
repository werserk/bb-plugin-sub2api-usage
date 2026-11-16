import assert from "node:assert/strict";
import test from "node:test";
import { createGenerationRuntime } from "../generation.js";
import type { GenerationRequest } from "../generation-contract.js";

const connection = { baseUrl: "https://gateway.example", keyCommand: "/fixture/key" };
const request: GenerationRequest = {
  model: "claude-haiku-5-5", messages: [{ role: "system", content: "Suggest one follow-up." }, { role: "user", content: "The checks passed." }],
  maxOutputTokens: null, temperature: null, reasoningEffort: null, serviceTier: null, timeoutMs: 1000,
};
const signal = () => new AbortController().signal;

test("native request is tool-free and returns actual model, stop and cache accounting", async () => {
  const runtime = createGenerationRuntime({
    key: async () => "fixture-key",
    fetch: async (url, init) => {
      assert.equal(url, "https://gateway.example/v1/messages");
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer fixture-key");
      assert.equal(init?.redirect, "error");
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.messages, [{ role: "user", content: "The checks passed." }]);
      assert.equal(body.system, "Suggest one follow-up.");
      assert.equal(body.tools, undefined);
      assert.equal(body.max_tokens, 1024);
      return Response.json({ model: "claude-haiku-5-5-actual", content: [{ type: "text", text: "Ship it." }], stop_reason: "max_tokens", usage: { input_tokens: 12, output_tokens: 4, cache_read_input_tokens: 8, cache_creation_input_tokens: 2 } });
    },
  });
  assert.deepEqual(await runtime.generate(connection, request, signal()), {
    text: "Ship it.", model: request.model, actualModel: "claude-haiku-5-5-actual", actualServiceTier: null,
    finishReason: "length", usage: { inputTokens: 22, outputTokens: 4, cachedInputTokens: 8 },
  });
});

test("unsupported controls fail before resolving credentials", async () => {
  let keys = 0;
  const runtime = createGenerationRuntime({ key: async () => { keys++; return "fixture"; } });
  await assert.rejects(runtime.generate(connection, { ...request, serviceTier: "fast" }, signal()), /service tiers/);
  await assert.rejects(runtime.generate(connection, { ...request, reasoningEffort: "low" }, signal()), /reasoning controls/);
  await assert.rejects(runtime.generate(connection, { ...request, temperature: 0.2 }, signal()), /temperature controls/);
  await assert.rejects(runtime.generate(connection, { ...request, maxOutputTokens: 64 }, signal()), /output token limits/);
  assert.equal(keys, 0);
});

test("catalog filters models that cannot use this Anthropic transport", async () => {
  const runtime = createGenerationRuntime({ key: async () => "fixture", fetch: async () => Response.json({ data: [{ id: "claude-haiku-5-5" }, { id: "gpt-test" }] }) });
  assert.deepEqual(await runtime.models(connection, signal()), [{ id: "claude-haiku-5-5", displayName: "claude-haiku-5-5" }]);
});

test("provider errors, tool responses and oversized output fail safely", async () => {
  for (const response of [
    new Response("SECRET upstream detail", { status: 401 }),
    Response.json({ model: request.model, content: [{ type: "tool_use", id: "x", name: "run" }], stop_reason: "tool_use" }),
    new Response("x".repeat(1024 * 1024 + 1)),
  ]) {
    const runtime = createGenerationRuntime({ key: async () => "fixture", fetch: async () => response });
    await assert.rejects(runtime.generate(connection, request, signal()), (error: Error) => {
      assert.doesNotMatch(error.message, /SECRET|upstream detail/);
      return true;
    });
  }
});

test("missing cache and usage counts remain unknown", async () => {
  const runtime = createGenerationRuntime({ key: async () => "fixture", fetch: async () => Response.json({ model: request.model, content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage: { input_tokens: 2, output_tokens: 1 } }) });
  assert.equal((await runtime.generate(connection, request, signal())).usage?.cachedInputTokens, null);
});

test("cancellation reaches the host fetch", async () => {
  const runtime = createGenerationRuntime({ key: async () => "fixture", fetch: async (_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("upstream detail")), { once: true });
  }) });
  const controller = new AbortController();
  const pending = runtime.generate(connection, request, controller.signal);
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.abort();
  await assert.rejects(pending, /cancelled or timed out/);
});
