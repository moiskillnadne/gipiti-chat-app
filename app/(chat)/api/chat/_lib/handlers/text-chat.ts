import type { SharedV2ProviderOptions } from "@ai-sdk/provider";
import {
  convertToModelMessages,
  isStepCount,
  type ModelMessage,
  streamText,
  toUIMessageStream,
} from "ai";
import { attachDocxContentForModel } from "@/lib/ai/docx-extract";
import {
  getProviderOptions,
  isAutoReasoning,
  isCertainlyNonReasoningModel,
  isGoogleModel,
  isReasoningModelId,
  supportsThinkingConfig,
  supportsToolCalling,
} from "@/lib/ai/models";
import { omitUnsupportedPdfs } from "@/lib/ai/pdf-attachments";
import { buildContextMessage, systemPrompt } from "@/lib/ai/prompts";
import { myProvider } from "@/lib/ai/providers";
import { resolveLatestImageUrl } from "@/lib/ai/resolve-latest-image";
import { CHAT_TURN_MAX_RETRIES } from "@/lib/ai/sdk-retries";
import { attachTextContentForModel } from "@/lib/ai/text-attachments";
import { calculator } from "@/lib/ai/tools/calculator";
import { extractUrl } from "@/lib/ai/tools/extract-url";
import { generateCsv } from "@/lib/ai/tools/generate-csv";
import { generateDocx } from "@/lib/ai/tools/generate-docx";
import { generateImage } from "@/lib/ai/tools/generate-image";
import { generateMarkdown } from "@/lib/ai/tools/generate-markdown";
import { generatePdf } from "@/lib/ai/tools/generate-pdf";
import { generateTxt } from "@/lib/ai/tools/generate-txt";
import { webSearch } from "@/lib/ai/tools/web-search";
import type { AppUsage } from "@/lib/usage";
import { isGeminiSignatureDebugEnabled } from "@/server/env";
import { sanitizeFilePartsForModel } from "@/server/modules/chat/drop-unparsable-file-parts";
import { chargeUsageSafe } from "../charge";
import type { ChatTurnContext, StreamWriter } from "../context";
import { adaptUiChunksForClients } from "../legacy-ui-chunks";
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
  computeAbortedTurnUsage,
  computeErroredTurnUsage,
  createInFlightStepTracker,
  getTokenlensCatalog,
  mergeUsage,
  sumGatewayCostUsd,
  usageChargeUsd,
} from "../usage";

/**
 * Options of the text turn's UI stream. `onError` makes the `error` chunk carry
 * a machine code, never the provider's text. With `redactToolErrors` the SDK
 * also uses it for the `errorText` of `tool-input-error` / `tool-output-error`
 * parts (set here so the app does not rely on the SDK default), so those carry
 * a code too: they are saved and replayed to the model on later turns as the
 * tool's error. Accepted: provider text no longer reaches the browser or the
 * database, and within the same turn the model still gets the real error.
 */
export const TEXT_UI_STREAM_OPTIONS = {
  sendReasoning: true,
  sendSources: true,
  onError: toStreamErrorCode,
  redactToolErrors: true,
} as const;

const FINAL_ANSWER_REMINDER =
  "Please provide your final answer now based on the information you've gathered. Do not call any more tools.";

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
 * `convertToModelMessages` can emit an assistant message with no content — e.g.
 * a multi-step turn whose leading parts are UI-data/step markers, or a prior
 * failed turn persisted as data-only. Gemini rejects empty content with a 400
 * "must include at least one parts field", so these are dropped before
 * streaming. (GIPITI-82)
 */
function isEmptyAssistantMessage(message: ModelMessage): boolean {
  return (
    message.role === "assistant" &&
    Array.isArray(message.content) &&
    message.content.length === 0
  );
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

/**
 * Run a standard text-chat turn via streamText: build the system prompt, expose
 * the tool set (gated by model capability + web-search toggle), stream the
 * reply, and on finish enrich usage via TokenLens and charge the cost. The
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

  const providerOptions = getProviderOptions(model, thinkingSetting);

  const isThinkingEnabled =
    supportsThinkingConfig(model) &&
    thinkingSetting &&
    !(thinkingSetting.type === "effort" && thinkingSetting.value === "none") &&
    !(thinkingSetting.type === "budget" && thinkingSetting.value === 0);

  // Static system prompt + dynamic context as a leading message keeps the
  // system block byte-identical across users so the Gateway cache prefix is
  // shared. Per-user data (geolocation, project) lives below the cache line.
  // Replace uploaded .docx and text (.md/.txt/code) attachments with their
  // extracted text so the model can read them (providers only accept images and
  // PDFs as file parts). The stored user message keeps its file part, so the UI
  // still shows the attachment chip.
  // A model that rejects PDFs gets a text note in place of every PDF part.
  const messagesForModel = await attachTextContentForModel(
    await attachDocxContentForModel(omitUnsupportedPdfs(ctx.uiMessages, model))
  );
  // A message the user stopped mid tool call must not replay the dangling call.
  const baseMessages = (
    await convertToModelMessages(
      sanitizeFilePartsForModel(messagesForModel, ctx.chatId),
      {
        ignoreIncompleteToolCalls: true,
      }
    )
  ).filter((message) => !isEmptyAssistantMessage(message));
  const contextMessage = buildContextMessage({
    requestHints: ctx.requestHints,
    projectContext: ctx.projectContext,
  });
  const chatMessages = contextMessage
    ? [contextMessage, ...baseMessages]
    : baseMessages;

  // Resolve the most recent image in the conversation so the generateImage tool
  // can use it as an edit base when the model chooses to edit rather than create.
  const latestImageUrl = resolveLatestImageUrl(ctx.uiMessages);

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
  const chatTools = supportsToolCalling(model)
    ? {
        calculator,
        webSearch: webSearch({ session: ctx.session, chatId: ctx.chatId }),
        extractUrl: extractUrl({ session: ctx.session, chatId: ctx.chatId }),
        generateImage: generateImage({
          userId: ctx.userId,
          chatId: ctx.chatId,
          usageAccumulator: ctx.imageUsageAccumulator,
          latestImageUrl,
        }),
        generatePdf: generatePdf({
          userId: ctx.userId,
          chatId: ctx.chatId,
        }),
        generateDocx: generateDocx({
          userId: ctx.userId,
          chatId: ctx.chatId,
        }),
        generateMarkdown: generateMarkdown({
          userId: ctx.userId,
          chatId: ctx.chatId,
        }),
        generateTxt: generateTxt({
          userId: ctx.userId,
          chatId: ctx.chatId,
        }),
        generateCsv: generateCsv({
          userId: ctx.userId,
          chatId: ctx.chatId,
        }),
      }
    : undefined;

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
    stopWhen: isStepCount(stepLimit),
    ...(isReasoningModelId(model) &&
      isThinkingEnabled &&
      thinkingSetting?.type === "effort" &&
      !isAutoReasoning(thinkingSetting) && {
        reasoningEffort: thinkingSetting.value,
      }),
    providerOptions,
    prepareStep: ({ steps, stepNumber, messages }) => {
      // On the second-to-last step with no text yet, disable tools and nudge
      // the model toward a final answer.
      if (stepNumber >= stepLimit - 1) {
        const lastStep = steps.at(-1);
        const hasTextInLastStep =
          lastStep?.text && lastStep.text.trim().length > 0;

        if (!hasTextInLastStep) {
          messages.push({
            role: "assistant" as const,
            content: FINAL_ANSWER_REMINDER,
          });
          return { activeTools: [], messages };
        }
      }

      return {};
    },
    tools: chatTools,
    telemetry: buildTextTurnTelemetry(),
    onEnd: async ({ finalStep, usage: turnUsage, steps }) => {
      // `turnUsage` is the sum over all steps and only decides whether the turn
      // used anything. The charge and the stored record must stay what they were
      // on SDK 6: gateway cost summed over `steps`, token counts of the last step
      // (`finalStep.usage`).
      // Stop path vs. normal charge is decided (and kept exclusive) by the
      // lifecycle.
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
        ctx.lastUsage.value = merged;
        writer.write({ type: "data-usage", data: merged });

        const chargeUsd = usageChargeUsd(merged);
        console.info("------TOTAL USAGE", chargeUsd);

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
      adaptUiChunksForClients(
        toUIMessageStream({
          stream: result.stream,
          tools: chatTools,
          ...TEXT_UI_STREAM_OPTIONS,
        })
      ),
      ctx.turnAbort,
      () => getLiveStopMark(ctx.turnOutcome, ctx.turnAbort.stopReason)
    )
  );
}
