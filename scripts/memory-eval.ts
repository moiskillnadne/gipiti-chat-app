/**
 * Offline quality check of the project memory extraction, against the real AI
 * Gateway (it costs money) and without a database.
 *
 *   pnpm memory:eval
 *   pnpm memory:eval --models gpt-6-luna,haiku-5.5 --concurrency 3
 *
 * Exits with 1 when a model does not meet the thresholds of the plan.
 */
import { config } from "dotenv";

import {
  GATEWAY_MODEL_IDS,
  type GatewayModelShortId,
} from "@/lib/ai/gateway-model-ids";
import { EVAL_CASES } from "./memory-eval/cases";
import { FatalGatewayError } from "./memory-eval/gateway-errors";
import { buildReport } from "./memory-eval/report";
import { mapWithLimit, runCase } from "./memory-eval/run-case";

config({ path: ".env.local" });

const DEFAULT_MODELS = "gpt-6-luna,haiku-5.5";
const DEFAULT_CONCURRENCY = 5;

const readFlag = (name: string): string | undefined => {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
};

const isModelId = (value: string): value is GatewayModelShortId =>
  Object.hasOwn(GATEWAY_MODEL_IDS, value);

const readModels = (): GatewayModelShortId[] => {
  const ids = (readFlag("--models") ?? DEFAULT_MODELS)
    .split(",")
    .map((id) => id.trim());
  const unknown = ids.filter((id) => !isModelId(id));
  if (unknown.length > 0) {
    throw new Error(`Unknown model ids: ${unknown.join(", ")}`);
  }
  return ids.filter(isModelId);
};

const main = async (): Promise<void> => {
  const concurrency = Number(readFlag("--concurrency")) || DEFAULT_CONCURRENCY;
  const abortController = new AbortController();
  let isEveryModelPassed = true;

  for (const modelId of readModels()) {
    console.log(`Running ${EVAL_CASES.length} cases on ${modelId}...`);
    try {
      const runs = await mapWithLimit(EVAL_CASES, concurrency, (evalCase) =>
        runCase(evalCase, modelId, abortController.signal)
      );
      const report = buildReport(modelId, runs);
      console.log(report.text);
      isEveryModelPassed = isEveryModelPassed && report.isPassed;
    } catch (error) {
      // The other calls in flight must not keep running and retrying.
      abortController.abort();
      throw error;
    }
  }

  process.exit(isEveryModelPassed ? 0 : 1);
};

main().catch((error: unknown) => {
  console.error(
    error instanceof FatalGatewayError ? `\n${error.message}` : error
  );
  process.exit(1);
});
