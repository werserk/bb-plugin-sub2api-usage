import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { generationContract } from "./generation-contract.js";
import { createGenerationRuntime } from "./generation.js";

const generation = createGenerationRuntime();
export default experimental_defineHostEntry({
  contract: generationContract,
  handlers: {
    "generation.models": (input, context) => generation.models(input, context.signal),
    "generation.generate": (input, context) => generation.generate(input.connection, input.request, context.signal),
  },
});
