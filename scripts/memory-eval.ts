/**
 * Offline quality check of the memory extraction, against the real AI Gateway
 * (it costs money) and without a database. The project and the account prompt
 * each have their own cases and are reported apart.
 *
 *   pnpm memory:eval
 *   pnpm memory:eval --scope account --models haiku-5.5 --concurrency 3
 *   pnpm memory:eval --repeat 5                 # mean, worst run, failures per case
 *   pnpm memory:eval --scope account --holdout skip   # or `only`
 *
 * Exits with 1 when a model does not meet the thresholds of the plan on a set.
 */
import { config } from "dotenv";

import {
  GATEWAY_MODEL_IDS,
  type GatewayModelShortId,
} from "@/lib/ai/gateway-model-ids";
import {
  ACCOUNT_HOLDOUT_CASES,
  EVAL_SETS,
  type EvalScope,
} from "./memory-eval/cases";
import {
  FlagError,
  readFlag,
  readHoldout,
  readRepeat,
} from "./memory-eval/flags";
import { FatalGatewayError } from "./memory-eval/gateway-errors";
import { buildRepeatReport, buildReport } from "./memory-eval/report";
import { type CaseRun, mapWithLimit, runCase } from "./memory-eval/run-case";
import type { EvalCase } from "./memory-eval/types";

config({ path: ".env.local" });

const DEFAULT_MODELS = "gpt-6-luna,haiku-5.5";
const DEFAULT_CONCURRENCY = 5;

const isModelId = (value: string): value is GatewayModelShortId =>
  Object.hasOwn(GATEWAY_MODEL_IDS, value);

const readModels = (): GatewayModelShortId[] => {
  const ids = (readFlag(process.argv, "--models") ?? DEFAULT_MODELS)
    .split(",")
    .map((id) => id.trim());
  const unknown = ids.filter((id) => !isModelId(id));
  if (unknown.length > 0) {
    throw new Error(`Unknown model ids: ${unknown.join(", ")}`);
  }
  return ids.filter(isModelId);
};

const isScope = (value: string): value is EvalScope =>
  Object.hasOwn(EVAL_SETS, value);

/** Both sets unless one is named. */
const readScopes = (): EvalScope[] => {
  const scope = readFlag(process.argv, "--scope");
  if (scope === undefined) {
    return Object.keys(EVAL_SETS).filter(isScope);
  }
  if (!isScope(scope)) {
    throw new Error(`Unknown scope: ${scope}`);
  }
  return [scope];
};

/** `--holdout skip` leaves the hold-out cases out, `only` runs just them. */
const readCases = (scope: EvalScope): readonly EvalCase[] => {
  const holdout = readHoldout(process.argv);
  if (holdout === undefined) {
    return EVAL_SETS[scope];
  }
  const heldOut = new Set(ACCOUNT_HOLDOUT_CASES.map(({ id }) => id));
  return EVAL_SETS[scope].filter(
    ({ id }) => heldOut.has(id) === (holdout === "only")
  );
};

const main = async (): Promise<void> => {
  const concurrency =
    Number(readFlag(process.argv, "--concurrency")) || DEFAULT_CONCURRENCY;
  const repeat = readRepeat(process.argv);
  // A bad flag fails here, before any call is paid for.
  readHoldout(process.argv);
  const abortController = new AbortController();
  let isEveryModelPassed = true;

  const scopes = readScopes();
  for (const modelId of readModels()) {
    for (const scope of scopes) {
      const cases = readCases(scope);
      console.log(`Running ${cases.length} ${scope} cases on ${modelId}...`);
      try {
        const runs: CaseRun[][] = [];
        for (let index = 0; index < repeat; index += 1) {
          runs.push(
            await mapWithLimit(cases, concurrency, (evalCase) =>
              runCase(evalCase, modelId, abortController.signal)
            )
          );
        }
        const title = `${modelId}, ${scope}`;
        const report =
          repeat === 1
            ? buildReport(title, runs[0] ?? [])
            : buildRepeatReport(title, runs);
        console.log(report.text);
        isEveryModelPassed = isEveryModelPassed && report.isPassed;
      } catch (error) {
        // The other calls in flight must not keep running and retrying.
        abortController.abort();
        throw error;
      }
    }
  }

  process.exit(isEveryModelPassed ? 0 : 1);
};

main().catch((error: unknown) => {
  const isExpected =
    error instanceof FatalGatewayError || error instanceof FlagError;
  console.error(isExpected ? `\n${error.message}` : error);
  process.exit(1);
});
