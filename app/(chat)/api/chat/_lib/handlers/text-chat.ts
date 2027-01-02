import type { SharedV2ProviderOptions } from "@ai-sdk/provider";
import {
  isStepCount,
  type LanguageModelUsage,
  type ModelMessage,
  streamText,
  toUIMessageStream,
} from "ai";
import { listChatImages } from "@/lib/ai/chat-images";
import {
  getChatRequestOptions,
  isAutoReasoning,
  isCertainlyNonReasoningModel,
  isGoogleModel,
  isReasoningModelId,
  supportsThinkingConfig,
} from "@/lib/ai/models";
import { systemPrompt } from "@/lib/ai/prompts";
import { myProvider } from "@/lib/ai/providers";
import { resolveLatestTemplate } from "@/lib/ai/resolve-latest-template";
import { CHAT_TURN_MAX_RETRIES } from "@/lib/ai/sdk-retries";
import { hasPrivateToolData } from "@/lib/messages/integration-data";
import type { AppUsage } from "@/lib/usage";
import { isGeminiSignatureDebugEnabled } from "@/server/env";
import { appendBalanceCutNotice, isCutByBalance } from "../balance-cut-notice";
import { chargeUsageSafe } from "../charge";
import { buildChatTools } from "../chat-tools";
import type { ChatTurnContext, StreamWriter } from "../context";
import {
  keepsToolsOnFinalStep,
  LOW_BALANCE_FINAL_NOTE,
  prepareFinalStep,
} from "../final-step";
import { hasAskedUser } from "../has-asked-user";
import { hasInlineFileData } from "../inline-file-data";
import { adaptUiChunksForClients } from "../legacy-ui-chunks";
import { buildModelMessages } from "../model-messages";
import { toStreamErrorCode } from "../stream-error-code";
import { buildTextTurnTelemetry } from "../text-turn-telemetry";
import {
  type ToolCallsNotRunStep,
  warnIfToolCallsNotRun,
} from "../tool-calls-not-run";
import {
  closeStreamOnForcedAbort,
  createTurnLifecycle,
  getLiveStopMark,
} from "../turn-lifecycle";
import {
  createTurnWatchdog,
  STALL_FIRST_CHUNK_MS,
  selectWatchdogMode,
} from "../turn-watchdog";
import {
  type AbortedTurnStep,
  type CacheBreakdownStep,
  type CacheUsageSummary,
  computeAbortedTurnUsage,
  computeErroredTurnUsage,
  createInFlightStepTracker,
  getTokenlensCatalog,
  mergeUsage,
  readGatewayRouting,
  sumGatewayCostUsd,
  summarizeCacheUsage,
  summarizeCacheUsageBySteps,
  usageChargeUsd,
} from "../usage";

/**
 * Options of the text turn's UI stream. `onError` makes the stream-level
 * `error` chunk carry a machine code, never the provider's text. Tool errors
 * are NOT redacted by the SDK (`redactToolErrors: false`, set explicitly so the
 * app does not rely on the SDK default): the model and the saved UI message
 * must hold the same text, or the history sent back later differs from what
 * the model reasoned on. The text is safe because every tool is wrapped by
 * `withSafeToolErrors`, which throws only a static message with our tool name.
 * An invalid tool input (`tool-input-error`) carries the SDK's validation
 * text, which includes the model's own input; it holds no provider text.
 */
export const TEXT_UI_STREAM_OPTIONS = {
  sendReasoning: true,
  sendSources: true,
  onError: toStreamErrorCode,
  redactToolErrors: false,
} as const;

type GooglePayloadPartSummary = {
  type: string;
  signatureProvider?: string;
  signatureLength?: number;
};

type GooglePayloadMessageSummary = {
  index: number;
  role: ModelMessage["role"];
  parts: GooglePayloadPartSummary[];
};

/**
 * Locate a Gemini `thoughtSignature` under any provider key (it lands under
 * `vertex` or `google` depending on which backend the Gateway routed to) and
 * report only its provider + length — never the raw base64.
 */
function findThoughtSignature(
  providerOptions: SharedV2ProviderOptions | undefined
): { provider: string; length: number } | null {
  if (!providerOptions) {
    return null;
  }

  for (const [provider, values] of Object.entries(providerOptions)) {
    const signature = (values as { thoughtSignature?: unknown })
      ?.thoughtSignature;
    if (typeof signature === "string") {
      return { provider, length: signature.length };
    }
  }

  return null;
}

/**
 * Build a value-free summary of the model messages bound for Google: per part,
 * which provider key (if any) still carries a thought signature and its length.
 * After the GIPITI-82 fix this should report no signatures on historical parts —
 * confirming they were stripped before replay — without leaking them into logs.
 */
function summarizeGoogleSignaturePayload(
  messages: ModelMessage[]
): GooglePayloadMessageSummary[] {
  return messages.map((message, index) => {
    const { content } = message;

    if (!Array.isArray(content)) {
      return { index, role: message.role, parts: [] };
    }

    const parts = content.map((part): GooglePayloadPartSummary => {
      const providerOptions = (
        part as { providerOptions?: SharedV2ProviderOptions }
      ).providerOptions;
      const signature = findThoughtSignature(providerOptions);

      if (signature) {
        return {
          type: part.type,
          signatureProvider: signature.provider,
          signatureLength: signature.length,
        };
      }

      return { type: part.type };
    });

    return { index, role: message.role, parts };
  });
}

/**
 * Flatten the text the model was sent (system prompt + message text, tool
 * calls and results as JSON; files are skipped) so a stop during the first step
 * can estimate that step's input tokens.
 */
function extractPromptText(system: string, messages: ModelMessage[]): string {
  const chunks = [system];
  for (const { content } of messages) {
    if (typeof content === "string") {
      chunks.push(content);
      continue;
    }
    for (const part of content) {
      if (part.type === "text" || part.type === "reasoning") {
        chunks.push(part.text);
      } else if (part.type === "tool-call") {
        chunks.push(JSON.stringify(part.input) ?? "");
      } else if (part.type === "tool-result") {
        chunks.push(JSON.stringify(part.output) ?? "");
      }
    }
  }
  return chunks.join("\n");
}

const hasMemoryFacts = (memory: ChatTurnContext["memory"]): boolean =>
  Boolean(memory && memory.account.count + memory.project.count > 0);

/** The turn's cache summary, or undefined when it cannot be built. Never throws. */
function summarizeCacheUsageSafely(
  steps: readonly { usage: LanguageModelUsage }[]
): CacheUsageSummary | undefined {
  try {
    return summarizeCacheUsage(steps.map((step) => step.usage));
  } catch (error) {
    console.warn("[chat-cache] summary failed", error);
    return;
  }
}

type CacheLogInput = {
  ctx: ChatTurnContext;
  modelId: string;
  cacheUsage: CacheUsageSummary;
  stepCount: number;
  steps: readonly CacheBreakdownStep[];
  lastStepProviderMetadata: unknown;
  /** The balance, not the step limit, made a step the last one. */
  isBalanceForced: boolean;
};

/**
 * One `[chat-cache]` line per turn: how the provider's prompt cache served the
 * turn's prompt tokens, summed over all steps. Ids, model names, booleans and
 * numbers only, never message text. It must never break the stream.
 */
function logCacheUsage({
  ctx,
  modelId,
  cacheUsage,
  stepCount,
  steps,
  lastStepProviderMetadata,
  isBalanceForced,
}: CacheLogInput): void {
  try {
    const routing = readGatewayRouting(lastStepProviderMetadata);
    const { thinkingSetting } = ctx;
    console.info("[chat-cache]", {
      chatId: ctx.chatId,
      userId: ctx.userId,
      modelId,
      steps: stepCount,
      ...cacheUsage,
      ...summarizeCacheUsageBySteps(steps),
      finalProvider: routing.finalProvider,
      clientSessionIdSource: routing.clientSessionIdSource,
      isAffinityPinned: routing.isAffinityPinned,
      pinnedProvider: routing.affinityPinnedProvider,
      isResend: ctx.isResend ?? false,
      secondsSincePreviousTurn: ctx.secondsSincePreviousTurn ?? null,
      thinking: thinkingSetting
        ? `${thinkingSetting.type}:${thinkingSetting.value}`
        : null,
      isFinalStepForced: stepCount >= ctx.stepLimit,
      isBalanceForced,
      ...(ctx.memory && {
        accountFactCount: ctx.memory.account.count,
        projectFactCount: ctx.memory.project.count,
        isMemorySnapshotReused: ctx.memory.isSnapshotReused,
      }),
    });
  } catch (error) {
    console.warn("[chat-cache] log failed", error);
  }
}

/**
 * Run a standard text-chat turn via streamText: build the system prompt, expose
 * the tool set (it depends on the model only; the web-search toggle changes
 * what `webSearch` does when called), stream the reply, and on finish enrich usage via TokenLens and charge the cost. The
 * merged usage is stashed on ctx for last-context persistence.
 *
 * When the user stops the turn (`ctx.turnAbort`), the provider request is
 * aborted and the turn is settled once by the turn lifecycle: finished steps are
 * charged at their real cost plus an estimate for the step that was running.
 * A stream that fails without a stop is settled the same way, once, but only
 * the finished steps (and image-tool cost already spent) are charged.
 * `ctx.turnSettlement` resolves on every terminal path (the SDK awaits
 * `onAbort`, but a disconnect cancels the response before it runs); the route
 * awaits it before persisting the message.
 */
export async function runTextChat(
  ctx: ChatTurnContext,
  writer: StreamWriter
): Promise<void> {
  // The settlement follows the charge on every terminal path: only then is the
  // money the turn claimed off the balance.
  ctx.turnSettlement.promise.finally(() => ctx.turnBudget?.release());
  try {
    await streamTextTurn(ctx, writer);
  } catch (error) {
    // Nothing will bill this turn: do not leave the route waiting for it.
    ctx.turnSettlement.resolve();
    throw error;
  }
}

async function streamTextTurn(
  ctx: ChatTurnContext,
  writer: StreamWriter
): Promise<void> {
  const { model, thinkingSetting, stepLimit } = ctx;

  const requestOptions = getChatRequestOptions(model, thinkingSetting, {
    isThoughtTitlesEnabled: ctx.isThoughtTitlesEnabled === true,
  });

  const isThinkingEnabled =
    supportsThinkingConfig(model) &&
    thinkingSetting &&
    !(thinkingSetting.type === "effort" && thinkingSetting.value === "none") &&
    !(thinkingSetting.type === "budget" && thinkingSetting.value === 0);

  const chatMessages = await buildModelMessages({
    uiMessages: ctx.uiMessages,
    model,
    chatId: ctx.chatId,
    requestHints: ctx.requestHints,
    projectContext: ctx.projectContext,
    memory: ctx.memory,
    abortSignal: ctx.turnAbort.signal,
  });

  // The pictures the generateImage tool can edit or combine.
  const chatImages = listChatImages(ctx.uiMessages);

  if (isGeminiSignatureDebugEnabled && isGoogleModel(model)) {
    console.info(
      "[gemini-signatures] model payload",
      JSON.stringify({
        chatId: ctx.chatId,
        model,
        messages: summarizeGoogleSignaturePayload(chatMessages),
      })
    );
  }

  // Models without function calling (Perplexity Sonar — search is built into
  // the model and tool definitions are rejected) run without the app tool set.
  const chatTools = buildChatTools(
    ctx,
    chatImages,
    resolveLatestTemplate(ctx.uiMessages)
  );

  // The user stopped before any request was made (e.g. during the preparation
  // above): there is nothing to abort and nothing to bill.
  if (ctx.turnAbort.signal.aborted) {
    ctx.turnOutcome = "skipped";
    ctx.turnSettlement.resolve();
    return;
  }

  const system = systemPrompt({ selectedChatModel: model });
  const tracker = createInFlightStepTracker();
  const resolvedModelId = myProvider.languageModel(model).modelId;

  /** Charge a turn settled by the stop or error path; returns the USD charged. */
  const chargeSettledTurn = async (
    merged: AppUsage,
    description: string
  ): Promise<number> => {
    ctx.lastUsage.value = merged;
    const chargeUsd = usageChargeUsd(merged);
    if (chargeUsd > 0) {
      await chargeUsageSafe({
        userId: ctx.userId,
        usdCost: chargeUsd,
        modelId: resolvedModelId,
        chatId: ctx.chatId,
        description,
      });
    }
    return chargeUsd;
  };

  /**
   * Charge the finished steps (and image-tool cost already spent) only, with
   * no estimate for a step that did not finish.
   */
  const billFinishedSteps = async (
    steps: AbortedTurnStep[],
    description: string,
    label: string
  ) => {
    // Nothing finished and no tool cost: nothing was spent.
    if (steps.length === 0 && ctx.imageUsageAccumulator.totalCost === 0) {
      return;
    }
    const catalog = await getTokenlensCatalog();
    const merged = computeErroredTurnUsage({
      steps,
      accumulator: ctx.imageUsageAccumulator,
      modelId: resolvedModelId,
      catalog,
    });
    const chargeUsd = await chargeSettledTurn(merged, description);
    console.info(`[chat-stream] ${label} turn charged`, {
      chatId: ctx.chatId,
      usd: chargeUsd,
      steps: steps.length,
    });
  };

  const watchdog = createTurnWatchdog({
    mode: selectWatchdogMode({
      hasTools: chatTools !== undefined,
      isCertainlyNonReasoning: isCertainlyNonReasoningModel(model),
    }),
    firstChunkMs: STALL_FIRST_CHUNK_MS,
    onStall: () => {
      console.warn("[chat-stall] stalled", {
        chatId: ctx.chatId,
        turnId: ctx.turnId,
        model,
      });
      ctx.turnAbort.requestStop("stalled");
    },
    onWouldStall: (info) => {
      console.warn("[chat-stall] would stall", {
        chatId: ctx.chatId,
        turnId: ctx.turnId,
        model,
        ...info,
      });
    },
  });

  const lifecycle = createTurnLifecycle({
    turnAbort: ctx.turnAbort,
    tracker,
    settlement: ctx.turnSettlement,
    onOutcome: (outcome) => {
      ctx.turnOutcome = outcome;
    },
    billAborted: async ({ steps, inFlightOutputText, atStepBoundary }) => {
      // The model went silent: the user pays for finished steps only, as for
      // a stream error, not for the step that hung.
      if (ctx.turnAbort.stopReason === "stalled") {
        await billFinishedSteps(steps, "Chat completion (stalled)", "stalled");
        return;
      }
      const catalog = await getTokenlensCatalog();
      const merged = computeAbortedTurnUsage({
        steps,
        inFlightOutputText,
        promptText: extractPromptText(system, chatMessages),
        atStepBoundary,
        accumulator: ctx.imageUsageAccumulator,
        modelId: resolvedModelId,
        catalog,
      });
      const chargeUsd = await chargeSettledTurn(
        merged,
        "Chat completion (stopped)"
      );
      console.info("[chat-stop] aborted turn charged", {
        chatId: ctx.chatId,
        usd: chargeUsd,
        steps: steps.length,
      });
    },
    billErrored: async ({ steps }) => {
      await billFinishedSteps(steps, "Chat completion (error)", "errored");
    },
    watchdog,
  });
  ctx.silenceStats = watchdog;
  // The settlement is the end of the turn on every path.
  ctx.turnSettlement.promise.finally(() => watchdog.dispose());

  let isBalanceForced = false;
  const holdsPrivateText =
    Boolean(ctx.fileProjectId || ctx.integrations?.length || ctx.chatSearch) ||
    hasMemoryFacts(ctx.memory) ||
    hasPrivateToolData(ctx.uiMessages);

  watchdog.start();
  const result = streamText({
    model: myProvider.languageModel(model),
    instructions: system,
    messages: chatMessages,
    abortSignal: ctx.turnAbort.signal,
    maxRetries: CHAT_TURN_MAX_RETRIES,
    ...lifecycle.callbacks,
    onStepEnd: (step: AbortedTurnStep & ToolCallsNotRunStep) => {
      lifecycle.callbacks.onStepEnd(step);
      warnIfToolCallsNotRun(step, {
        chatId: ctx.chatId,
        modelId: resolvedModelId,
      });
    },
    onError: ({ error }) => {
      console.error(error);
      lifecycle.onStreamError();
    },
    stopWhen: [
      isStepCount(stepLimit),
      () => ctx.turnBudget?.hasForcedFinalStep() ?? false,
      // A question card ends the turn: the answers are the next user message.
      hasAskedUser,
    ],
    ...(isReasoningModelId(model) &&
      isThinkingEnabled &&
      thinkingSetting?.type === "effort" &&
      !isAutoReasoning(thinkingSetting) && {
        reasoningEffort: thinkingSetting.value,
      }),
    // Provider options and, for Claude's thought titles, their beta header.
    ...requestOptions,
    // The last step may not call tools and gets a reminder to answer. Anthropic
    // and OpenAI keep the tool definitions, which their prompt cache depends on.
    // A balance that is running out makes this step the last and may cap its
    // output.
    prepareStep: async ({ stepNumber, steps, messages }) => {
      const shouldKeepTools =
        chatTools !== undefined && keepsToolsOnFinalStep(model);
      const plan = await ctx.turnBudget?.planStep({
        stepNumber,
        steps,
        modelId: resolvedModelId,
        keepsTools: shouldKeepTools,
      });
      // At the step limit the step is the last one whatever the balance says.
      const isEndedByBalance =
        plan?.isFinalForced === true && stepNumber < stepLimit - 1;
      isBalanceForced ||= isEndedByBalance;
      const finalStep = prepareFinalStep({
        stepNumber,
        stepLimit: isEndedByBalance ? stepNumber + 1 : stepLimit,
        messages,
        shouldKeepTools,
        note: isEndedByBalance ? LOW_BALANCE_FINAL_NOTE : undefined,
      });
      return plan?.maxOutputTokens === undefined
        ? finalStep
        : { ...finalStep, maxOutputTokens: plan.maxOutputTokens };
    },
    tools: chatTools,
    telemetry: buildTextTurnTelemetry(undefined, {
      // Spans must not carry the text of project files, of connected services,
      // of past chats or of remembered facts: not the prompt, not what a tool returned, and
      // not an answer or a tool call, which can repeat them.
      shouldRecordInputs: !(
        hasInlineFileData(chatMessages) || holdsPrivateText
      ),
      shouldRecordOutputs: !holdsPrivateText,
    }),
    onEnd: async ({ finalStep, usage: turnUsage, steps }) => {
      // `turnUsage` is the sum over all steps and only decides whether the turn
      // used anything. The charge and the stored record must stay what they were
      // on SDK 6: gateway cost summed over `steps`, token counts of the last step
      // (`finalStep.usage`).
      // Stop path vs. normal charge is decided (and kept exclusive) by the
      // lifecycle.
      ctx.isAnswerCutByBalance = isCutByBalance(
        finalStep.finishReason,
        ctx.turnBudget?.wasLastStepBalanceCapped() ?? false
      );
      if (!lifecycle.beginFinish(turnUsage)) {
        return;
      }

      try {
        const catalog = await getTokenlensCatalog();
        const merged = mergeUsage({
          usage: finalStep.usage,
          accumulator: ctx.imageUsageAccumulator,
          modelId: resolvedModelId,
          catalog,
          gatewayCostUsd: sumGatewayCostUsd(steps),
        });
        // The cache fields of `merged` (data-usage, lastContext) are the last
        // step's; the [chat-cache] log and the Transaction metadata carry the
        // sum over all steps.
        ctx.lastUsage.value = merged;
        writer.write({ type: "data-usage", data: merged });

        const chargeUsd = usageChargeUsd(merged);
        console.info("------TOTAL USAGE", chargeUsd);

        // Cache accounting never decides the charge: on any failure the turn is
        // charged exactly as without it.
        const cacheUsage = summarizeCacheUsageSafely(steps);
        if (cacheUsage) {
          logCacheUsage({
            ctx,
            modelId: resolvedModelId,
            cacheUsage,
            stepCount: steps.length,
            steps,
            lastStepProviderMetadata: steps.at(-1)?.providerMetadata,
            isBalanceForced,
          });
        }

        // Charge whenever the turn was priced. The gateway cost alone is enough:
        // gating on the TokenLens catalog left every turn free on an instance
        // whose models.dev fetch failed. A $0 total is already logged by
        // mergeUsage / usageChargeUsd as [ALARM-USAGE].
        if (chargeUsd > 0) {
          await chargeUsageSafe({
            userId: ctx.userId,
            usdCost: chargeUsd,
            modelId: resolvedModelId,
            chatId: ctx.chatId,
            description: "Chat completion",
            ...(cacheUsage ? { tokenUsage: cacheUsage } : {}),
          });
        }
      } catch (err) {
        console.warn("TokenLens enrichment failed", err);
        const merged = mergeUsage({
          usage: finalStep.usage,
          accumulator: ctx.imageUsageAccumulator,
          modelId: undefined,
          catalog: undefined,
        });
        ctx.lastUsage.value = merged;
        writer.write({ type: "data-usage", data: merged });
      } finally {
        lifecycle.completed();
      }
    },
  });

  // Surface stream-level failures so they hit the logs (and Vercel error
  // tracking) instead of being silently swallowed — without this the function
  // can crash mid-generation with no trace.
  Promise.resolve(
    result.consumeStream({
      onError: (error) => {
        console.error("[chat-stream] consumeStream error", error);
        lifecycle.onStreamError();
      },
    })
  )
    .finally(() => lifecycle.streamEnded())
    .catch((error) => {
      console.warn("[chat-stream] stream settlement failed", error);
    });
  writer.merge(
    closeStreamOnForcedAbort(
      appendBalanceCutNotice(
        adaptUiChunksForClients(
          toUIMessageStream({
            stream: result.stream,
            tools: chatTools,
            ...TEXT_UI_STREAM_OPTIONS,
          })
        ),
        () => ctx.turnBudget?.wasLastStepBalanceCapped() ?? false,
        ctx.userId
      ),
      ctx.turnAbort,
      () => getLiveStopMark(ctx.turnOutcome, ctx.turnAbort.stopReason)
    )
  );
}
