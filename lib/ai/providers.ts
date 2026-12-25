import { gateway } from "@ai-sdk/gateway";
import {
  customProvider,
  extractReasoningMiddleware,
  wrapLanguageModel,
} from "ai";

import {
  GATEWAY_MODEL_IDS,
  type GatewayModelShortId,
} from "@/lib/ai/gateway-model-ids";

/** A gateway language model, by the app's short id. */
const gatewayModel = (shortId: GatewayModelShortId) =>
  gateway.languageModel(GATEWAY_MODEL_IDS[shortId]);

export const myProvider = customProvider({
  languageModels: {
    // xAI grok-4.x streams reasoning natively (not <think> tags), so no
    // extractReasoningMiddleware wrapper here.
    // All Grok text models use the gateway's canonical "spacexai/" id rather
    // than the "xai/" alias (kept by the gateway only as a redirect): TokenLens
    // prices the alias from models.dev's xai entry ($2/$6 per 1M), while the
    // gateway bills grok-4.7 at $1.2/$3.6 — only the "spacexai/" id resolves to
    // the gateway's real price.
    "grok-4.7": gatewayModel("grok-4.7"),
    "grok-4.6": gatewayModel("grok-4.6"),
    "grok-4.5": gatewayModel("grok-4.5"),
    "grok-4.3": gatewayModel("grok-4.3"),
    "title-model": gatewayModel("title-model"),
    "memory-model": gatewayModel("memory-model"),
    "gpt-6.1-terra": wrapLanguageModel({
      model: gatewayModel("gpt-6.1-terra"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-6.2-sol": wrapLanguageModel({
      model: gatewayModel("gpt-6.2-sol"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-6.3-astra": wrapLanguageModel({
      model: gatewayModel("gpt-6.3-astra"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-6.2-astra": wrapLanguageModel({
      model: gatewayModel("gpt-6.2-astra"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-6.1-sol": wrapLanguageModel({
      model: gatewayModel("gpt-6.1-sol"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-6-astra": wrapLanguageModel({
      model: gatewayModel("gpt-6-astra"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-6-sol": wrapLanguageModel({
      model: gatewayModel("gpt-6-sol"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-6-luna": wrapLanguageModel({
      model: gatewayModel("gpt-6-luna"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-5.6-sol": wrapLanguageModel({
      model: gatewayModel("gpt-5.6-sol"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-5.6-terra": wrapLanguageModel({
      model: gatewayModel("gpt-5.6-terra"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-5.6-luna": wrapLanguageModel({
      model: gatewayModel("gpt-5.6-luna"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-5.5": wrapLanguageModel({
      model: gatewayModel("gpt-5.5"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-5.4-mini": wrapLanguageModel({
      model: gatewayModel("gpt-5.4-mini"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-5.4-nano": wrapLanguageModel({
      model: gatewayModel("gpt-5.4-nano"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    "gpt-codex-5.3": wrapLanguageModel({
      model: gatewayModel("gpt-codex-5.3"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    // Gemini 3 streams reasoning natively (with thought signatures), not
    // <think> tags, so no extractReasoningMiddleware wrapper — same as grok-4.3
    // above. Wrapping it mangles the thoughtSignature on persisted assistant
    // turns and breaks multi-turn tool-call continuations (400 "Corrupted
    // thought signature").
    "gemini-4-neon": gatewayModel("gemini-4-neon"),
    "gemini-helium": gatewayModel("gemini-helium"),
    "gemini-4-hydrogen": gatewayModel("gemini-4-hydrogen"),
    "gemini-4-carbon": gatewayModel("gemini-4-carbon"),
    "gemini-4-argon": gatewayModel("gemini-4-argon"),
    "gemini-3.1-pro": gatewayModel("gemini-3.1-pro"),
    "gemini-3.8-flash": gatewayModel("gemini-3.8-flash"),
    "gemini-3.7-flash": gatewayModel("gemini-3.7-flash"),
    "gemini-3.6-flash": gatewayModel("gemini-3.6-flash"),
    "gemini-3.5-flash": gatewayModel("gemini-3.5-flash"),
    "gemini-3.5-flash-lite": gatewayModel("gemini-3.5-flash-lite"),
    "nano-banana-3": gatewayModel("nano-banana-3"),
    "nano-banana-2.1": gatewayModel("nano-banana-2.1"),
    "gemini-3-pro-image": gatewayModel("gemini-3-pro-image"),
    "gemini-3.1-flash-image": gatewayModel("gemini-3.1-flash-image"),
    "gemini-3.1-flash-lite-image": gatewayModel("gemini-3.1-flash-lite-image"),
    "fable-5.2": gatewayModel("fable-5.2"),
    "fable-5.1": gatewayModel("fable-5.1"),
    "opus-5.6": gatewayModel("opus-5.6"),
    "opus-5.5": gatewayModel("opus-5.5"),
    "opus-5": gatewayModel("opus-5"),
    "opus-4.8": gatewayModel("opus-4.8"),
    "sonnet-5.6": gatewayModel("sonnet-5.6"),
    "sonnet-5.5": gatewayModel("sonnet-5.5"),
    "sonnet-5": gatewayModel("sonnet-5"),
    "sonnet-4.6": gatewayModel("sonnet-4.6"),
    "haiku-5.5": gatewayModel("haiku-5.5"),
    "haiku-4.5": gatewayModel("haiku-4.5"),
    // DeepSeek streams reasoning natively (reasoning_content, normalized by
    // the Gateway to reasoning parts) — no extractReasoningMiddleware wrapper,
    // same as grok-4.3 above.
    "deepseek-v4.1-flash-1214": gatewayModel("deepseek-v4.1-flash-1214"),
    "deepseek-v4.1-flash-1017": gatewayModel("deepseek-v4.1-flash-1017"),
    "deepseek-v4.1-flash": gatewayModel("deepseek-v4.1-flash"),
    "deepseek-v4-pro": gatewayModel("deepseek-v4-pro"),
    "deepseek-v4-flash": gatewayModel("deepseek-v4-flash"),
    // Moonshot and Alibaba stream reasoning natively too (reasoning_content,
    // normalized by the Gateway) — verified against the live gateway, no
    // <think> tags in the text stream, so no middleware wrapper.
    "kimi-k3.1-pro": gatewayModel("kimi-k3.1-pro"),
    "kimi-k3-fast": gatewayModel("kimi-k3-fast"),
    "qwen4-max": gatewayModel("qwen4-max"),
    "qwen4-35b-a3b": gatewayModel("qwen4-35b-a3b"),
    "qwen3.8-max-prime": gatewayModel("qwen3.8-max-prime"),
    "qwen3.8-max": gatewayModel("qwen3.8-max"),
    "qwen3.8-flash": gatewayModel("qwen3.8-flash"),
    "qwen3.7-flash": gatewayModel("qwen3.7-flash"),
    // Mistral, Z.ai and Xiaomi stream reasoning natively through the gateway
    // (reasoning parts, no <think> tags in the text); Meta Muse keeps its
    // reasoning hidden (reasoning tokens billed, no reasoning text), except
    // muse-glimmer-1.5, whose reasoning is visible. Probed 2026-10-29, so no
    // extractReasoningMiddleware wrapper.
    "muse-ember-1.1": gatewayModel("muse-ember-1.1"),
    "muse-ember": gatewayModel("muse-ember"),
    "muse-glimmer-1.5": gatewayModel("muse-glimmer-1.5"),
    "muse-wonder-1.0": gatewayModel("muse-wonder-1.0"),
    "muse-spark-1.3": gatewayModel("muse-spark-1.3"),
    "mistral-5-flash": gatewayModel("mistral-5-flash"),
    "mistral-5-nano": gatewayModel("mistral-5-nano"),
    "mistral-large-4": gatewayModel("mistral-large-4"),
    "glm-5.4": gatewayModel("glm-5.4"),
    "glm-5.3": gatewayModel("glm-5.3"),
    // MiniMax M3.1 Flash streamed native reasoning parts with no <think> tags
    // in the text (probed 2026-10-29, unwrapped). The wrapper is kept as a
    // no-op guard in case a MiniMax route starts emitting literal tags; the
    // model is never told to emit them — usesReasoningTagMiddleware in
    // models.ts stays false for it.
    "minimax-m3.1-flash": wrapLanguageModel({
      model: gatewayModel("minimax-m3.1-flash"),
      middleware: extractReasoningMiddleware({ tagName: "think" }),
    }),
    // MiniMax M4 streams native reasoning parts (and `custom` parts that the
    // chat stream drops) with no <think> tags: probed 2026-12-11, unwrapped.
    "minimax-m4": gatewayModel("minimax-m4"),
    "mimo-v2.6-pro": gatewayModel("mimo-v2.6-pro"),
    sonar: gatewayModel("sonar"),
    // sonar-pro and sonar-reasoning-pro are hidden from the picker but stay
    // registered so old chats and saved model cookies still resolve. Both ids
    // were removed from the gateway catalog; the gateway still accepts them but
    // routes them to perplexity/sonar (routing.canonicalSlug, probed
    // 2026-10-29). Alias them to perplexity/sonar here so they keep working if
    // the gateway drops the redirect, and so TokenLens prices these turns at
    // Sonar's rate instead of the retired Pro rates ($3/$15 and $2/$8 per 1M).
    // Plain Sonar emitted no <think> tags in the same probe, so no
    // extractReasoningMiddleware wrapper.
    "sonar-pro": gatewayModel("sonar-pro"),
    "sonar-reasoning-pro": gatewayModel("sonar-reasoning-pro"),
  },
});
