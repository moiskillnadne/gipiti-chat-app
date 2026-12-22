export type ModelPerformance = {
  tokensPerSecond: number;
  firstTokenMs: number;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  isSpeedEstimated: boolean;
};

export type MeterLevel = 0 | 1 | 2 | 3;

export const PERFORMANCE_SNAPSHOT_DATE = "2026-12-13";

/** Tokens of a typical answer. */
const TYPICAL_OUTPUT_TOKENS = 800;
/** Tokens of a typical prompt. */
const TYPICAL_INPUT_TOKENS = 2000;
const TOKENS_PER_MILLION = 1_000_000;

/** Speed: answer time in seconds at or below which a model gets 3, 2, 1 bolts. */
const SPEED_3_MAX_SECONDS = 3;
const SPEED_2_MAX_SECONDS = 5;
const SPEED_1_MAX_SECONDS = 8;

/** Price: typical answer cost in USD below which a model gets 0, 1, 2 coins. */
const PRICE_0_BELOW_USD = 0.001_25;
const PRICE_1_BELOW_USD = 0.0075;
const PRICE_2_BELOW_USD = 0.018_75;

/**
 * Speed and price of text models for the picker's bolts and coins.
 *
 * Snapshot of AI Gateway numbers. 2026-12-13 is the date of the main snapshot;
 * rows added later carry their own date in a comment. `tokensPerSecond` and
 * `firstTokenMs` are p50 over the last hour; `isSpeedEstimated` marks models
 * with no throughput data, whose speed was estimated from similar models.
 * Prices are USD per million tokens (first tier).
 *
 * A new text model needs an entry here (numbers from the AI Gateway model
 * page: p50 throughput and latency, first-tier prices), and a current text
 * model needs a place in `TEXT_MODEL_POPULARITY`.
 */
export const TEXT_MODEL_PERFORMANCE: Readonly<
  Record<string, ModelPerformance>
> = {
  // The rows down to mistral-5-nano: p50 taken 2026-12-22.
  "opus-5.6": {
    tokensPerSecond: 140,
    firstTokenMs: 1591,
    inputUsdPerMillion: 4,
    outputUsdPerMillion: 20,
    isSpeedEstimated: false,
  },
  "sonnet-5.6": {
    tokensPerSecond: 178,
    firstTokenMs: 892,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 10,
    isSpeedEstimated: false,
  },
  "gemini-helium": {
    tokensPerSecond: 213,
    firstTokenMs: 2433,
    inputUsdPerMillion: 1.5,
    outputUsdPerMillion: 7.5,
    isSpeedEstimated: false,
  },
  "deepseek-v4.1-flash-1214": {
    tokensPerSecond: 138,
    firstTokenMs: 494,
    inputUsdPerMillion: 0.25,
    outputUsdPerMillion: 1,
    isSpeedEstimated: false,
  },
  "muse-ember-1.1": {
    tokensPerSecond: 301,
    firstTokenMs: 1083,
    inputUsdPerMillion: 0.07,
    outputUsdPerMillion: 0.35,
    isSpeedEstimated: false,
  },
  "muse-glimmer-1.5": {
    tokensPerSecond: 152,
    firstTokenMs: 2219,
    inputUsdPerMillion: 0.3,
    outputUsdPerMillion: 1.2,
    isSpeedEstimated: false,
  },
  "mistral-5-flash": {
    tokensPerSecond: 120,
    firstTokenMs: 1286,
    inputUsdPerMillion: 0.21,
    outputUsdPerMillion: 0.6,
    isSpeedEstimated: false,
  },
  "mistral-5-nano": {
    tokensPerSecond: 268,
    firstTokenMs: 2402,
    inputUsdPerMillion: 0.105,
    outputUsdPerMillion: 0.3,
    isSpeedEstimated: false,
  },
  "sonnet-5.5": {
    tokensPerSecond: 150,
    firstTokenMs: 493,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 10,
    isSpeedEstimated: false,
  },
  "gpt-6.2-sol": {
    tokensPerSecond: 147,
    firstTokenMs: 1295,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 10,
    isSpeedEstimated: false,
  },
  "gemini-4-hydrogen": {
    tokensPerSecond: 372,
    firstTokenMs: 1758,
    inputUsdPerMillion: 1.5,
    outputUsdPerMillion: 7.5,
    isSpeedEstimated: false,
  },
  "opus-5.5": {
    tokensPerSecond: 296,
    firstTokenMs: 922,
    inputUsdPerMillion: 4,
    outputUsdPerMillion: 20,
    isSpeedEstimated: false,
  },
  "deepseek-v4.1-flash-1017": {
    tokensPerSecond: 603,
    firstTokenMs: 131,
    inputUsdPerMillion: 0.15,
    outputUsdPerMillion: 0.6,
    isSpeedEstimated: false,
  },
  "haiku-5.5": {
    tokensPerSecond: 236,
    firstTokenMs: 518,
    inputUsdPerMillion: 0.1,
    outputUsdPerMillion: 0.5,
    isSpeedEstimated: false,
  },
  "gpt-6-luna": {
    tokensPerSecond: 255,
    firstTokenMs: 357,
    inputUsdPerMillion: 0.1,
    outputUsdPerMillion: 0.5,
    isSpeedEstimated: false,
  },
  "grok-4.7": {
    tokensPerSecond: 180,
    firstTokenMs: 900,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 6,
    isSpeedEstimated: true,
  },
  "fable-5.2": {
    tokensPerSecond: 318,
    firstTokenMs: 1768,
    inputUsdPerMillion: 8,
    outputUsdPerMillion: 40,
    isSpeedEstimated: false,
  },
  "gpt-6.3-astra": {
    tokensPerSecond: 120,
    firstTokenMs: 1140,
    inputUsdPerMillion: 8,
    outputUsdPerMillion: 40,
    isSpeedEstimated: false,
  },
  "gemini-4-neon": {
    tokensPerSecond: 193,
    firstTokenMs: 3421,
    inputUsdPerMillion: 3,
    outputUsdPerMillion: 15,
    isSpeedEstimated: false,
  },
  "gpt-codex-5.3": {
    tokensPerSecond: 150,
    firstTokenMs: 702,
    inputUsdPerMillion: 1.75,
    outputUsdPerMillion: 14,
    isSpeedEstimated: true,
  },
  "gpt-6.1-terra": {
    tokensPerSecond: 162,
    firstTokenMs: 410,
    inputUsdPerMillion: 1,
    outputUsdPerMillion: 5,
    isSpeedEstimated: false,
  },
  "gemini-3.5-flash-lite": {
    tokensPerSecond: 615,
    firstTokenMs: 540,
    inputUsdPerMillion: 0.3,
    outputUsdPerMillion: 2.5,
    isSpeedEstimated: false,
  },
  "deepseek-v4-pro": {
    tokensPerSecond: 214,
    firstTokenMs: 828,
    inputUsdPerMillion: 0.66,
    outputUsdPerMillion: 1.98,
    isSpeedEstimated: false,
  },
  sonar: {
    tokensPerSecond: 266,
    firstTokenMs: 1460,
    inputUsdPerMillion: 0.25,
    outputUsdPerMillion: 2.5,
    isSpeedEstimated: false,
  },
  "glm-5.4": {
    tokensPerSecond: 449,
    firstTokenMs: 261,
    inputUsdPerMillion: 1.4,
    outputUsdPerMillion: 4.4,
    isSpeedEstimated: false,
  },
  "kimi-k3-fast": {
    tokensPerSecond: 441,
    firstTokenMs: 238,
    inputUsdPerMillion: 4.5,
    outputUsdPerMillion: 22.5,
    isSpeedEstimated: false,
  },
  "qwen4-max": {
    tokensPerSecond: 70,
    firstTokenMs: 2721,
    inputUsdPerMillion: 1.5,
    outputUsdPerMillion: 4.5,
    isSpeedEstimated: false,
  },
  "muse-ember": {
    tokensPerSecond: 510,
    firstTokenMs: 1880,
    inputUsdPerMillion: 0.1,
    outputUsdPerMillion: 0.5,
    isSpeedEstimated: false,
  },
  "kimi-k3.1-pro": {
    tokensPerSecond: 242,
    firstTokenMs: 239,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 10,
    isSpeedEstimated: false,
  },
  "gemini-3.8-flash": {
    tokensPerSecond: 250,
    firstTokenMs: 1492,
    inputUsdPerMillion: 0.75,
    outputUsdPerMillion: 3.75,
    isSpeedEstimated: true,
  },
  "gemini-4-carbon": {
    tokensPerSecond: 120,
    firstTokenMs: 5256,
    inputUsdPerMillion: 4,
    outputUsdPerMillion: 20,
    isSpeedEstimated: false,
  },
  "gemini-4-argon": {
    tokensPerSecond: 55,
    firstTokenMs: 3534,
    inputUsdPerMillion: 4,
    outputUsdPerMillion: 20,
    isSpeedEstimated: false,
  },
  "qwen4-35b-a3b": {
    tokensPerSecond: 113,
    firstTokenMs: 1163,
    inputUsdPerMillion: 0.06,
    outputUsdPerMillion: 0.36,
    isSpeedEstimated: false,
  },
  "qwen3.8-flash": {
    tokensPerSecond: 122,
    firstTokenMs: 6969,
    inputUsdPerMillion: 0.15,
    outputUsdPerMillion: 0.47,
    isSpeedEstimated: false,
  },
  "muse-wonder-1.0": {
    tokensPerSecond: 92,
    firstTokenMs: 1980,
    inputUsdPerMillion: 4,
    outputUsdPerMillion: 20,
    isSpeedEstimated: false,
  },
  "muse-spark-1.3": {
    tokensPerSecond: 83,
    firstTokenMs: 1536,
    inputUsdPerMillion: 1.25,
    outputUsdPerMillion: 4.25,
    isSpeedEstimated: false,
  },
  "mistral-large-4": {
    tokensPerSecond: 99,
    firstTokenMs: 1628,
    inputUsdPerMillion: 0.7,
    outputUsdPerMillion: 2.1,
    isSpeedEstimated: false,
  },
  "minimax-m4": {
    tokensPerSecond: 107,
    firstTokenMs: 1296,
    inputUsdPerMillion: 0.8,
    outputUsdPerMillion: 3.1,
    isSpeedEstimated: false,
  },
  "minimax-m3.1-flash": {
    tokensPerSecond: 339,
    firstTokenMs: 274,
    inputUsdPerMillion: 0.15,
    outputUsdPerMillion: 0.6,
    isSpeedEstimated: false,
  },
  "mimo-v2.6-pro": {
    tokensPerSecond: 63,
    firstTokenMs: 497,
    inputUsdPerMillion: 0.387,
    outputUsdPerMillion: 0.783,
    isSpeedEstimated: false,
  },
  "sonnet-5": {
    tokensPerSecond: 119,
    firstTokenMs: 794,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 10,
    isSpeedEstimated: false,
  },
  "sonnet-4.6": {
    tokensPerSecond: 61,
    firstTokenMs: 430,
    inputUsdPerMillion: 3,
    outputUsdPerMillion: 15,
    isSpeedEstimated: false,
  },
  "gpt-6.1-sol": {
    tokensPerSecond: 300,
    firstTokenMs: 618,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 10,
    isSpeedEstimated: false,
  },
  "gpt-6-sol": {
    tokensPerSecond: 208,
    firstTokenMs: 414,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 10,
    isSpeedEstimated: false,
  },
  "gpt-5.6-sol": {
    tokensPerSecond: 380,
    firstTokenMs: 412,
    inputUsdPerMillion: 5,
    outputUsdPerMillion: 30,
    isSpeedEstimated: false,
  },
  "gpt-5.5": {
    tokensPerSecond: 150,
    firstTokenMs: 370,
    inputUsdPerMillion: 5,
    outputUsdPerMillion: 30,
    isSpeedEstimated: true,
  },
  "gemini-3.1-pro": {
    tokensPerSecond: 128,
    firstTokenMs: 3274,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 12,
    isSpeedEstimated: false,
  },
  "opus-5": {
    tokensPerSecond: 238,
    firstTokenMs: 390,
    inputUsdPerMillion: 5,
    outputUsdPerMillion: 25,
    isSpeedEstimated: false,
  },
  "opus-4.8": {
    tokensPerSecond: 79,
    firstTokenMs: 602,
    inputUsdPerMillion: 5,
    outputUsdPerMillion: 25,
    isSpeedEstimated: false,
  },
  "deepseek-v4-flash": {
    tokensPerSecond: 294,
    firstTokenMs: 305,
    inputUsdPerMillion: 0.22,
    outputUsdPerMillion: 0.66,
    isSpeedEstimated: false,
  },
  "haiku-4.5": {
    tokensPerSecond: 175,
    firstTokenMs: 324,
    inputUsdPerMillion: 1,
    outputUsdPerMillion: 5,
    isSpeedEstimated: false,
  },
  "gpt-5.6-luna": {
    tokensPerSecond: 374,
    firstTokenMs: 388,
    inputUsdPerMillion: 0.2,
    outputUsdPerMillion: 1.2,
    isSpeedEstimated: false,
  },
  "gpt-5.4-mini": {
    tokensPerSecond: 200,
    firstTokenMs: 263,
    inputUsdPerMillion: 0.75,
    outputUsdPerMillion: 4.5,
    isSpeedEstimated: true,
  },
  "gpt-5.4-nano": {
    tokensPerSecond: 184,
    firstTokenMs: 466,
    inputUsdPerMillion: 0.2,
    outputUsdPerMillion: 1.25,
    isSpeedEstimated: false,
  },
  "grok-4.6": {
    tokensPerSecond: 180,
    firstTokenMs: 900,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 6,
    isSpeedEstimated: true,
  },
  "grok-4.5": {
    tokensPerSecond: 180,
    firstTokenMs: 900,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 6,
    isSpeedEstimated: true,
  },
  "grok-4.3": {
    tokensPerSecond: 180,
    firstTokenMs: 900,
    inputUsdPerMillion: 1.25,
    outputUsdPerMillion: 2.5,
    isSpeedEstimated: true,
  },
  "fable-5.1": {
    tokensPerSecond: 84,
    firstTokenMs: 760,
    inputUsdPerMillion: 10,
    outputUsdPerMillion: 50,
    isSpeedEstimated: false,
  },
  "gpt-6-astra": {
    tokensPerSecond: 120,
    firstTokenMs: 556,
    inputUsdPerMillion: 10,
    outputUsdPerMillion: 50,
    isSpeedEstimated: true,
  },
  "gpt-5.6-terra": {
    tokensPerSecond: 182,
    firstTokenMs: 418,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 12,
    isSpeedEstimated: false,
  },
  "glm-5.3": {
    tokensPerSecond: 326,
    firstTokenMs: 126,
    inputUsdPerMillion: 1.4,
    outputUsdPerMillion: 4.4,
    isSpeedEstimated: false,
  },
  "qwen3.8-max": {
    tokensPerSecond: 287,
    firstTokenMs: 938,
    inputUsdPerMillion: 2,
    outputUsdPerMillion: 6,
    isSpeedEstimated: false,
  },
  "qwen3.8-max-prime": {
    tokensPerSecond: 120,
    firstTokenMs: 1164,
    inputUsdPerMillion: 4,
    outputUsdPerMillion: 12,
    isSpeedEstimated: true,
  },
  "gemini-3.7-flash": {
    tokensPerSecond: 250,
    firstTokenMs: 1682,
    inputUsdPerMillion: 0.75,
    outputUsdPerMillion: 3.75,
    isSpeedEstimated: true,
  },
  "gemini-3.6-flash": {
    tokensPerSecond: 250,
    firstTokenMs: 1012,
    inputUsdPerMillion: 0.75,
    outputUsdPerMillion: 3.75,
    isSpeedEstimated: true,
  },
  "gemini-3.5-flash": {
    tokensPerSecond: 250,
    firstTokenMs: 1492,
    inputUsdPerMillion: 1.5,
    outputUsdPerMillion: 9,
    isSpeedEstimated: true,
  },
  "qwen3.7-flash": {
    tokensPerSecond: 85,
    firstTokenMs: 1979,
    inputUsdPerMillion: 0.03,
    outputUsdPerMillion: 0.13,
    isSpeedEstimated: false,
  },
  "gpt-6.2-astra": {
    tokensPerSecond: 125,
    firstTokenMs: 748,
    inputUsdPerMillion: 8,
    outputUsdPerMillion: 40,
    isSpeedEstimated: false,
  },
  "deepseek-v4.1-flash": {
    tokensPerSecond: 324,
    firstTokenMs: 185,
    inputUsdPerMillion: 0.15,
    outputUsdPerMillion: 0.6,
    isSpeedEstimated: false,
  },
};

/** Current text models, most popular first. */
export const TEXT_MODEL_POPULARITY: readonly string[] = [
  "sonnet-5.5",
  "sonnet-5.6",
  "gpt-6.2-sol",
  "gemini-helium",
  "opus-5.6",
  "deepseek-v4.1-flash-1214",
  "haiku-5.5",
  "gpt-6-luna",
  "grok-4.7",
  "fable-5.2",
  "gpt-6.3-astra",
  "gemini-4-neon",
  "gpt-codex-5.3",
  "gpt-6.1-terra",
  "gemini-3.5-flash-lite",
  "deepseek-v4-pro",
  "sonar",
  "glm-5.4",
  "kimi-k3-fast",
  "qwen4-max",
  "muse-ember-1.1",
  "muse-glimmer-1.5",
  "kimi-k3.1-pro",
  "gemini-3.8-flash",
  "gemini-4-carbon",
  "gemini-4-argon",
  "qwen4-35b-a3b",
  "qwen3.8-flash",
  "muse-wonder-1.0",
  "muse-spark-1.3",
  "mistral-5-flash",
  "mistral-5-nano",
  "mistral-large-4",
  "minimax-m4",
  "minimax-m3.1-flash",
  "mimo-v2.6-pro",
];

export function getModelPerformance(
  modelId: string
): ModelPerformance | undefined {
  return Object.hasOwn(TEXT_MODEL_PERFORMANCE, modelId)
    ? TEXT_MODEL_PERFORMANCE[modelId]
    : undefined;
}

/** Seconds to a typical 800-token answer: first token + 800 / tokensPerSecond. */
export function getAnswerSeconds(performance: ModelPerformance): number {
  return (
    performance.firstTokenMs / 1000 +
    TYPICAL_OUTPUT_TOKENS / performance.tokensPerSecond
  );
}

/** USD for a typical answer: 2000 input + 800 output tokens. */
export function getTypicalAnswerUsd(performance: ModelPerformance): number {
  return (
    (TYPICAL_INPUT_TOKENS * performance.inputUsdPerMillion +
      TYPICAL_OUTPUT_TOKENS * performance.outputUsdPerMillion) /
    TOKENS_PER_MILLION
  );
}

/** t ≤ 3 → 3, t ≤ 5 → 2, t ≤ 8 → 1, else 0. */
export function getSpeedLevel(answerSeconds: number): MeterLevel {
  if (answerSeconds <= SPEED_3_MAX_SECONDS) {
    return 3;
  }
  if (answerSeconds <= SPEED_2_MAX_SECONDS) {
    return 2;
  }
  return answerSeconds <= SPEED_1_MAX_SECONDS ? 1 : 0;
}

/** usd < 0.00125 → 0, < 0.0075 → 1, < 0.01875 → 2, else 3. */
export function getPriceLevel(typicalAnswerUsd: number): MeterLevel {
  if (typicalAnswerUsd < PRICE_0_BELOW_USD) {
    return 0;
  }
  if (typicalAnswerUsd < PRICE_1_BELOW_USD) {
    return 1;
  }
  return typicalAnswerUsd < PRICE_2_BELOW_USD ? 2 : 3;
}
