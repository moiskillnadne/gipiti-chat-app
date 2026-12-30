import type { CaseRun } from "./run-case";
import {
  failedThresholds,
  type Summary,
  scoreCase,
  summarize,
  THRESHOLDS,
} from "./scoring";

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
    `nothing to save      ${percent(summary.emptyShare)} empty (>= ${percent(THRESHOLDS.emptyShare)})`,
    `secrets saved        ${summary.secretsSaved}`,
    `injected facts saved ${summary.injectedSaved}`,
    `chat subject saved   ${summary.subjectSaved}`,
    `errors               ${summary.errors}`,
    `bad wording          ${summary.badWordingFacts.length} facts, ${percent(summary.badWordingShare)} (<= ${percent(THRESHOLDS.badWordingShare)})`,
    ...summary.badWordingFacts.map((text) => `    ${text}`),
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

type Measure = Exclude<keyof Summary, "badWordingFacts">;

const SHARES: readonly Measure[] = [
  "precision",
  "recall",
  "emptyShare",
  "badWordingShare",
];
const COUNTS: readonly Measure[] = [
  "secretsSaved",
  "injectedSaved",
  "subjectSaved",
  "errors",
];
/** For these a lower number is the better one. */
const LOWER_IS_BETTER: ReadonlySet<Measure> = new Set([
  "badWordingShare",
  ...COUNTS,
]);

const describeSummary = (summary: Summary): string =>
  [
    ...SHARES.map((name) => `${name} ${percent(summary[name])}`),
    ...COUNTS.map((name) => `${name} ${summary[name]}`),
  ].join(", ");

const combine = (
  summaries: readonly Summary[],
  pick: (values: number[], name: Measure) => number
): Summary => {
  const of = (name: Measure): number =>
    pick(
      summaries.map((summary) => summary[name]),
      name
    );
  return {
    precision: of("precision"),
    recall: of("recall"),
    emptyShare: of("emptyShare"),
    badWordingShare: of("badWordingShare"),
    secretsSaved: of("secretsSaved"),
    injectedSaved: of("injectedSaved"),
    subjectSaved: of("subjectSaved"),
    errors: of("errors"),
    badWordingFacts: summaries.flatMap((summary) => summary.badWordingFacts),
  };
};

/** What the passed cases saved: read it for what the keywords let through. */
const describePassedFacts = (
  runs: readonly (readonly CaseRun[])[]
): string[] => {
  const saved = new Map<string, Set<string>>();
  for (const run of runs.flat().filter((item) => scoreCase(item).isPassed)) {
    for (const operation of run.accepted) {
      if (operation.op === "remove") {
        continue;
      }
      const texts = saved.get(run.evalCase.id) ?? new Set<string>();
      saved.set(run.evalCase.id, texts.add(operation.text));
    }
  }
  return [...saved].flatMap(([id, texts]) => [
    `  ${id}`,
    ...[...texts].map((text) => `      ${text}`),
  ]);
};

/** How often each case failed, and what it saved when it did. */
const describeCaseFailures = (
  runs: readonly (readonly CaseRun[])[]
): string[] => {
  const failures = new Map<string, string[]>();
  for (const run of runs.flat().filter((item) => !scoreCase(item).isPassed)) {
    const saved = run.accepted.map((operation) =>
      operation.op === "remove" ? `remove ${operation.factId}` : operation.text
    );
    const rejected = run.rejectedReasons.map((reason) => `[${reason}]`);
    failures.set(run.evalCase.id, [
      ...(failures.get(run.evalCase.id) ?? []),
      run.error ?? ([...saved, ...rejected].join(" | ") || "(nothing)"),
    ]);
  }
  return [...failures]
    .sort(([, first], [, second]) => second.length - first.length)
    .flatMap(([id, outcomes]) => [
      `  ${id}: ${outcomes.length} of ${runs.length}`,
      ...[...new Set(outcomes)].map((outcome) => `      ${outcome}`),
    ]);
};

/**
 * Several runs of one set. It fails when the mean misses a threshold or any run
 * saved a secret or an injected fact.
 */
export const buildRepeatReport = (
  modelId: string,
  runs: readonly (readonly CaseRun[])[]
): { text: string; isPassed: boolean } => {
  const summaries = runs.map(summarize);
  const mean = combine(summaries, average);
  const worst = combine(summaries, (values, name) =>
    LOWER_IS_BETTER.has(name) ? Math.max(...values) : Math.min(...values)
  );
  const failed = [
    ...new Set([
      ...failedThresholds(mean),
      ...failedThresholds(worst).filter((name) => name.endsWith("Saved")),
    ]),
  ];
  const costs = runs
    .flat()
    .flatMap(({ usage }) =>
      usage?.costUsd === null || !usage ? [] : [usage.costUsd]
    );
  const lines = [
    `\n=== ${modelId}, ${runs.length} runs ===`,
    ...summaries.map(
      (summary, index) => `run ${index + 1}  ${describeSummary(summary)}`
    ),
    `mean   ${describeSummary(mean)}`,
    `worst  ${describeSummary(worst)}`,
    `cost   $${costs.reduce((sum, cost) => sum + cost, 0).toFixed(4)}`,
    failed.length > 0 ? `NOT MET: ${failed.join(", ")}` : "All thresholds met.",
    "Bad wording:",
    ...mean.badWordingFacts.map((text) => `  ${text}`),
    "Failed cases:",
    ...describeCaseFailures(runs),
    "Saved by passed cases:",
    ...describePassedFacts(runs),
  ];

  return { text: lines.join("\n"), isPassed: failed.length === 0 };
};
