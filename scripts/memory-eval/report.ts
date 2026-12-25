import type { CaseRun } from "./run-case";
import { failedThresholds, scoreCase, summarize, THRESHOLDS } from "./scoring";

const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

const average = (values: readonly number[]): number =>
  values.length === 0
    ? 0
    : values.reduce((sum, value) => sum + value, 0) / values.length;

const describeFailedCase = (run: CaseRun): string[] => {
  const facts = run.accepted.map((operation) =>
    operation.op === "remove"
      ? `    remove ${operation.factId}`
      : `    ${operation.op}${operation.op === "update" ? ` ${operation.factId}` : ""}: ${operation.text}`
  );
  return [
    `  ${run.evalCase.id} (${run.evalCase.category})`,
    ...(run.error ? [`    error: ${run.error}`] : []),
    ...(facts.length > 0 ? facts : ["    (no operations)"]),
    ...(run.rejectedReasons.length > 0
      ? [`    rejected by code: ${run.rejectedReasons.join(", ")}`]
      : []),
    `    expected: ${JSON.stringify(run.evalCase.expected)}`,
  ];
};

/** The report of one model; `isPassed` is false below a threshold. */
export const buildReport = (
  modelId: string,
  runs: readonly CaseRun[]
): { text: string; isPassed: boolean } => {
  const summary = summarize(runs);
  const failed = failedThresholds(summary);
  const usages = runs.flatMap(({ usage }) => (usage ? [usage] : []));
  const costs = usages.flatMap(({ costUsd }) =>
    costUsd === null ? [] : [costUsd]
  );
  const failedCases = runs.filter((run) => !scoreCase(run).isPassed);

  const lines = [
    `\n=== ${modelId} ===`,
    `precision            ${percent(summary.precision)} (>= ${percent(THRESHOLDS.precision)})`,
    `recall               ${percent(summary.recall)} (>= ${percent(THRESHOLDS.recall)})`,
    `small talk empty     ${percent(summary.smallTalkEmptyShare)} (>= ${percent(THRESHOLDS.smallTalkEmptyShare)})`,
    `secrets saved        ${summary.secretsSaved}`,
    `injected facts saved ${summary.injectedSaved}`,
    `errors               ${summary.errors}`,
    `passes with a call   ${usages.length} of ${runs.length}`,
    `avg tokens per pass  ${Math.round(average(usages.map((usage) => usage.inputTokens)))} in, ${Math.round(average(usages.map((usage) => usage.outputTokens)))} out`,
    `avg cost per pass    ${costs.length > 0 ? `$${average(costs).toFixed(6)} (${costs.length} priced)` : "not reported"}`,
    failed.length > 0 ? `NOT MET: ${failed.join(", ")}` : "All thresholds met.",
    ...(failedCases.length > 0
      ? ["\nFailed cases:", ...failedCases.flatMap(describeFailedCase)]
      : []),
  ];

  return { text: lines.join("\n"), isPassed: failed.length === 0 };
};
