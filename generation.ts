import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { z } from "zod";
import { connectionSchema, generationRequestSchema, type GenerationConnection, type GenerationRequest, type GenerationResult } from "./generation-contract.js";

const MAX_BODY_BYTES = 1024 * 1024;
const catalogSchema = z.object({ data: z.array(z.object({ id: z.string().min(1).max(512), display_name: z.string().optional() })).max(4096) });
const responseSchema = z.object({
  model: z.string().min(1),
  content: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string() }),
    z.object({ type: z.literal("thinking"), thinking: z.string() }),
    z.object({ type: z.literal("redacted_thinking"), data: z.string() }),
  ])),
  stop_reason: z.enum(["end_turn", "stop_sequence", "max_tokens"]),
  usage: z.object({
    input_tokens: z.number().int().nonnegative(), output_tokens: z.number().int().nonnegative(),
    cache_read_input_tokens: z.number().int().nonnegative().optional(),
    cache_creation_input_tokens: z.number().int().nonnegative().optional(),
  }).optional(),
});

export function readGenerationKey(command: string, signal: AbortSignal): Promise<string> {
  const executable = command.startsWith("~/") ? `${homedir()}${command.slice(1)}` : command;
  return new Promise((resolve, reject) => {
    execFile(executable, [], { timeout: 10000, maxBuffer: 65536, signal }, (error, stdout) => {
      if (error) { reject(new Error("Generation key command failed")); return; }
      const key = stdout.trim();
      if (!key || /\s/.test(key)) { reject(new Error("Generation key command returned an invalid key")); return; }
      resolve(key);
    });
  });
}

async function readBoundedJson(response: Response): Promise<unknown> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Generation gateway returned HTTP ${response.status}`);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Generation gateway returned an empty response");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read().catch(() => { throw new Error("Generation gateway response could not be read"); });
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_BODY_BYTES) throw new Error("Generation gateway response exceeded size limit");
      chunks.push(part.value);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { throw new Error("Generation gateway returned invalid JSON"); }
  } finally { await reader.cancel().catch(() => {}); }
}

export function createGenerationRuntime(dependencies: {
  fetch?: typeof fetch;
  key?: (command: string, signal: AbortSignal) => Promise<string>;
} = {}) {
  const fetcher = dependencies.fetch ?? fetch;
  const keyResolver = dependencies.key ?? readGenerationKey;
  async function send(connection: GenerationConnection, path: string, signal: AbortSignal, body?: object) {
    const key = await keyResolver(connection.keyCommand, signal);
    let response: Response;
    try {
      response = await fetcher(`${connection.baseUrl.replace(/\/+$/, "")}${path}`, {
        method: body ? "POST" : "GET", signal, redirect: "error",
        headers: { authorization: `Bearer ${key}`, "anthropic-version": "2023-06-01", ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch { throw new Error(signal.aborted ? "Generation request cancelled or timed out" : "Generation gateway request failed"); }
    return readBoundedJson(response);
  }
  return {
    async models(raw: GenerationConnection, cancellation: AbortSignal) {
      const connection = connectionSchema.parse(raw);
      const signal = AbortSignal.any([cancellation, AbortSignal.timeout(15000)]);
      const parsed = catalogSchema.safeParse(await send(connection, "/v1/models", signal));
      if (!parsed.success) throw new Error("Generation gateway returned an invalid model catalog");
      return parsed.data.data.filter((model) => /^claude-/.test(model.id)).map((model) => ({ id: model.id, displayName: model.display_name ?? model.id }));
    },
    async generate(rawConnection: GenerationConnection, rawRequest: GenerationRequest, cancellation: AbortSignal): Promise<GenerationResult> {
      const connection = connectionSchema.parse(rawConnection);
      const request = generationRequestSchema.parse(rawRequest);
      if (request.maxOutputTokens !== null) throw new Error("Generation output token limits are not supported");
      if (request.serviceTier != null) throw new Error("Generation service tiers are not supported");
      if (request.reasoningEffort !== null) throw new Error("Generation reasoning controls are not supported");
      if (request.temperature !== null) throw new Error("Generation temperature controls are not supported");
      const messages = request.messages.filter((message) => message.role !== "system");
      if (messages.length === 0) throw new Error("Generation requires a user or assistant message");
      const signal = AbortSignal.any([cancellation, AbortSignal.timeout(request.timeoutMs)]);
      const system = request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
      const parsed = responseSchema.safeParse(await send(connection, "/v1/messages", signal, {
        model: request.model, messages, max_tokens: 1024,
        ...(system ? { system } : {}),
      }));
      if (!parsed.success) throw new Error("Generation gateway returned an unsupported message response");
      const response = parsed.data;
      return {
        text: response.content.flatMap((block) => block.type === "text" ? [block.text] : []).join(""),
        model: request.model, actualModel: response.model, actualServiceTier: null,
        finishReason: response.stop_reason === "max_tokens" ? "length" : "stop",
        usage: response.usage ? {
          inputTokens: response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0),
          outputTokens: response.usage.output_tokens,
          cachedInputTokens: response.usage.cache_read_input_tokens ?? null,
        } : null,
      };
    },
  };
}
