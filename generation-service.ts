import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { connectionSchema, generationContract } from "./generation-contract.js";

export const generationSettingsSchema = z.object({
  generationProtocol: z.enum(["disabled", "anthropic"]).default("disabled"),
  generationHostId: z.string().trim().max(256).regex(/^[A-Za-z0-9_-]*$/).default(""),
});

export function registerGenerationService(bb: BbPluginApi, config: {
  label: string; baseUrl: string; keyCommand: string; providerId: string;
  generationProtocol: string; generationHostId: string;
}) {
  if (typeof bb.experimental_aiServices?.experimental_generate !== "function") return;
  const settings = generationSettingsSchema.safeParse(config);
  if (!settings.success || settings.data.generationProtocol === "disabled") return;
  const hostId = settings.data.generationHostId;
  const connection = connectionSchema.safeParse({ baseUrl: config.baseUrl.trim(), keyCommand: config.keyCommand.trim() });
  if (!hostId || !connection.success || !config.providerId.trim()) {
    bb.log.warn("Generation requires a valid HTTPS base URL, key command, provider and explicit host binding");
    return;
  }
  const host = bb.hosts.experimental_client({ contract: generationContract });
  const profile = `anthropic:${config.providerId.trim()}`;
  bb.experimental_aiServices.register({
    id: "generation", displayName: `${config.label} · Anthropic`,
    experimental_text: {
      async models({ signal }) {
        const models = await host.call("generation.models", connection.data, { hostId, signal, timeoutMs: 16000 });
        return models.map((model) => ({
          ...model, provider: config.providerId.trim(), hostId, profile,
          capabilities: { maxOutputTokens: false, temperature: false, reasoningEfforts: [], serviceTiers: [] },
        }));
      },
      generate(request, { signal, model }) {
        if (model.hostId !== hostId || model.profile !== profile) throw new Error("Generation host or profile binding changed");
        if (request.maxOutputTokens !== null) throw new Error("Generation output token limits are not supported");
        if (request.serviceTier != null) throw new Error("Generation service tiers are not supported");
        if (request.reasoningEffort !== null) throw new Error("Generation reasoning controls are not supported");
        return host.call("generation.generate", {
          connection: connection.data, request: { ...request, messages: [...request.messages] },
        }, { hostId, signal, timeoutMs: request.timeoutMs + 1000 });
      },
    },
  });
}
