import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const connectionSchema = z.object({
  baseUrl: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  }, "Generation requires an HTTPS gateway URL without credentials, query or fragment"),
  keyCommand: z.string().min(1).max(4096),
}).strict();
export const generationRequestSchema = z.object({
  model: z.string().min(1).max(512),
  messages: z.array(z.object({ role: z.enum(["system", "user", "assistant"]), content: z.string().max(262144) }).strict()).min(1).max(256),
  maxOutputTokens: z.number().int().positive().max(131072).nullable(),
  temperature: z.number().min(0).max(1).nullable(),
  reasoningEffort: z.string().nullable(),
  serviceTier: z.string().nullable().optional(),
  timeoutMs: z.number().int().positive().max(60000),
}).strict();
export const generationResultSchema = z.object({
  text: z.string(), model: z.string(), actualModel: z.string().nullable(),
  actualServiceTier: z.string().nullable(), finishReason: z.enum(["stop", "length"]),
  usage: z.object({ inputTokens: z.number(), outputTokens: z.number(), cachedInputTokens: z.number().nullable() }).strict().nullable(),
}).strict();
export const generationContract = defineRpcContract({
  "generation.models": {
    input: connectionSchema,
    output: z.array(z.object({ id: z.string(), displayName: z.string() }).strict()),
  },
  "generation.generate": {
    input: z.object({ connection: connectionSchema, request: generationRequestSchema }).strict(),
    output: generationResultSchema,
  },
});
export type GenerationConnection = z.infer<typeof connectionSchema>;
export type GenerationRequest = z.infer<typeof generationRequestSchema>;
export type GenerationResult = z.infer<typeof generationResultSchema>;
