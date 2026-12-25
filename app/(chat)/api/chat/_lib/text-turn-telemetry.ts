import { LegacyOpenTelemetry } from "@ai-sdk/otel";
import type { TelemetryOptions } from "ai";

import { isProductionEnvironment } from "@/server/env";

/** `@opentelemetry/api` is not a direct dependency, so the type comes from the class. */
export type TextTurnTracer = NonNullable<
  NonNullable<ConstructorParameters<typeof LegacyOpenTelemetry>[0]>["tracer"]
>;

/**
 * One shared instance for every turn. `LegacyOpenTelemetry` keeps its state per
 * call id (`callStates`), so concurrent turns do not mix, and its default tracer
 * is the global proxy tracer, which resolves to the provider that
 * `registerOTel` (instrumentation.ts) installs at startup, so it is safe to
 * create before that happens.
 */
const sharedIntegration = new LegacyOpenTelemetry();

/**
 * Telemetry of a text turn. AI SDK 7 no longer emits spans without an
 * integration; `LegacyOpenTelemetry` keeps the SDK 6 span names (`ai.streamText`,
 * `ai.streamText.doStream`, `ai.toolCall`). It is passed per call, never through
 * `registerTelemetry`, so no other `ai` call in the process starts tracing.
 * `tracer` is for tests. Inputs are not recorded when `shouldRecordInputs` is
 * false (a turn with inline image bytes: the integration would base64-encode
 * them into every step's span) nor, with project files, outputs.
 */
export const buildTextTurnTelemetry = (
  tracer?: TextTurnTracer,
  {
    shouldRecordInputs = true,
    shouldRecordOutputs = true,
  }: { shouldRecordInputs?: boolean; shouldRecordOutputs?: boolean } = {}
): TelemetryOptions => ({
  isEnabled: isProductionEnvironment,
  functionId: "stream-text",
  ...(shouldRecordInputs ? {} : { recordInputs: false }),
  ...(shouldRecordOutputs ? {} : { recordOutputs: false }),
  integrations: tracer
    ? new LegacyOpenTelemetry({ tracer })
    : sharedIntegration,
});
