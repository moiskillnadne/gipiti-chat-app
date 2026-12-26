export type ExtractionUsage = { inputTokens: number; outputTokens: number };

/**
 * The model's answer could not be read. The SDK's error carries that answer,
 * with the text of facts and quotes, so none of it is kept here: no message of
 * the model and no `cause`. Safe to log whole.
 */
export class MemoryExtractionError extends Error {
  readonly finishReason: string;
  readonly usage: ExtractionUsage | null;
  readonly costUsd: number | null;

  constructor(details: {
    finishReason: string;
    usage: ExtractionUsage | null;
    costUsd: number | null;
  }) {
    super(`Unreadable model output (finish reason: ${details.finishReason})`);
    this.name = "MemoryExtractionError";
    this.finishReason = details.finishReason;
    this.usage = details.usage;
    this.costUsd = details.costUsd;
  }
}
