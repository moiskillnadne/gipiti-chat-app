"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "@/lib/i18n/translate";
import { formatToolName } from "@/lib/messages/format-tool-name";
import type { RunGroupPart } from "@/lib/messages/group-tool-runs";
import {
  getLookupRefusalReason,
  type LookupRefusalReason,
} from "@/lib/messages/refused-lookup";
import { getRunTitleKey } from "@/lib/messages/run-title";
import { summarizeReasoning } from "@/lib/messages/summarize-reasoning";
import {
  isToolStateRunning,
  isToolStepActive,
} from "@/lib/messages/tool-step-activity";
import type { ChatMessage } from "@/lib/types";
import { extractDomain, faviconUrl } from "@/lib/url";
import { LazyResponse } from "./elements/lazy-response";
import {
  EarlierStepsToggle,
  RECENT_STEPS_COUNT,
  type SourceChipData,
  type StepKind,
  StepQuery,
  StepSources,
  ToolRun,
  ToolRunHeader,
  ToolRunMetaSeparator,
  ToolRunStep,
} from "./elements/tool-run";

type ChatMessagePart = ChatMessage["parts"][number];
type AnyPart = ChatMessagePart;

type ToolRunRendererProps = {
  group: RunGroupPart;
  isMessageLoading: boolean;
  isLastAssistantMessage: boolean;
  /**
   * Server-emitted stream start (ms). When provided, the elapsed timer anchors
   * to this value instead of component mount time — so a page reload mid-stream
   * resumes counting from the original start rather than jumping back to zero.
   */
  streamStartedAtMs?: number | null;
};

type StepDescriptor = {
  key: string;
  kind: StepKind;
  isActive: boolean;
  hasSources: number;
  verbKey:
    | "thought"
    | "searched"
    | "searching"
    | "searchFailed"
    | "extracted"
    | "extracting"
    | "extractFailed"
    | "readFile"
    | "readingFile"
    | "fileNotRead"
    | "lookedAtService"
    | "lookingAtService"
    | "serviceFailed"
    | "calculated"
    | "calculating"
    | "weather"
    | "createdDocument"
    | "updatedDocument"
    | "requestedSuggestions"
    | "searchedChats"
    | "searchingChats"
    | "chatsSearchFailed"
    | "readChat"
    | "readingChat"
    | "chatNotRead"
    | "skipped";
  body: React.ReactNode;
  /**
   * For `thought` steps, the full reasoning text (rendered as markdown when
   * the user expands the row). Other step kinds leave this undefined.
   */
  fullText?: string;
};

const TOOL_PART_PREFIX = "tool-";

/** Product names, the same in every language. */
const SERVICE_NAMES = {
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  linear: "Linear",
  yougile: "YouGile",
  kaiten: "Kaiten",
  planfix: "Планфикс",
  bitrix24: "Битрикс24",
  mpstats: "MPStats",
  yandex_disk: "Яндекс Диск",
} as const;

const isToolPart = (part: AnyPart): boolean =>
  part.type.startsWith(TOOL_PART_PREFIX);

const sourcesFromWebSearch = (
  // biome-ignore lint/suspicious/noExplicitAny: tool output type is per-tool
  output: any
): SourceChipData[] => {
  if (!output || !Array.isArray(output.results)) {
    return [];
  }
  const seen = new Map<string, SourceChipData>();
  for (const result of output.results) {
    if (typeof result?.url !== "string") {
      continue;
    }
    const domain = extractDomain(result.url);
    if (!seen.has(domain)) {
      seen.set(domain, {
        url: result.url,
        domain,
        faviconUrl: faviconUrl(domain),
      });
    }
  }
  return [...seen.values()];
};

const sourcesFromExtractUrl = (
  // biome-ignore lint/suspicious/noExplicitAny: tool output type is per-tool
  output: any
): SourceChipData[] => {
  if (!output || !Array.isArray(output.results)) {
    return [];
  }
  const seen = new Map<string, SourceChipData>();
  for (const result of output.results) {
    if (typeof result?.url !== "string") {
      continue;
    }
    const domain = extractDomain(result.url);
    if (!seen.has(domain)) {
      seen.set(domain, {
        url: result.url,
        domain,
        faviconUrl: faviconUrl(domain),
      });
    }
  }
  return [...seen.values()];
};

const TICK_MS = 1000;

/**
 * Elapsed seconds since the tool run started. SSR-safe: the wall clock is only
 * read after mount (inside effects), so the server and the first client render
 * both produce `null` and hydration stays deterministic.
 *
 * Null until the run is seen working: how long a stored one took is not kept
 * anywhere, and the time since mount would say «0 с».
 *
 * Anchors to `startedAtMs` when provided (server-emitted, survives reload) and
 * otherwise falls back to mount-time wall clock.
 */
const useElapsedSeconds = (
  isStreaming: boolean,
  startedAtMs?: number | null
): number | null => {
  const [elapsed, setElapsed] = useState<number | null>(null);
  const hasBeenSeenWorkingRef = useRef(false);
  const startedAtRef = useRef<number | null>(null);
  const endedAtRef = useRef<number | null>(null);

  useEffect(() => {
    // Prefer the server-supplied timestamp; fall back to mount-time wall clock
    // and keep the established ref value once set so the timer never jumps
    // backward after a transient prop change.
    if (startedAtMs != null) {
      startedAtRef.current = startedAtMs;
    } else if (startedAtRef.current === null) {
      startedAtRef.current = Date.now();
    }
    const startedAt = startedAtRef.current;

    if (isStreaming) {
      hasBeenSeenWorkingRef.current = true;
      endedAtRef.current = null;
      const update = () => {
        setElapsed(Math.max(0, Math.round((Date.now() - startedAt) / 1000)));
      };
      update();
      const interval = window.setInterval(update, TICK_MS);
      return () => {
        window.clearInterval(interval);
      };
    }

    if (!hasBeenSeenWorkingRef.current) {
      return;
    }

    if (endedAtRef.current === null) {
      endedAtRef.current = Date.now();
    }
    setElapsed(
      Math.max(0, Math.round((endedAtRef.current - startedAt) / 1000))
    );
  }, [isStreaming, startedAtMs]);

  return elapsed;
};

type BuildStepArgs = {
  part: AnyPart;
  index: number;
  isLastInGroup: boolean;
  isMessageStreaming: boolean;
  /** Shown instead of the error of a lookup the server did not run. */
  refusedTexts: Record<LookupRefusalReason, string>;
};

const buildStep = ({
  part,
  index,
  isLastInGroup,
  isMessageStreaming,
  refusedTexts,
}: BuildStepArgs): StepDescriptor | null => {
  const key = `${part.type}-${index}`;

  if (part.type === "reasoning") {
    const text = part.text?.trim() ?? "";
    if (!text) {
      return null;
    }
    const isActive = isLastInGroup && isMessageStreaming;
    return {
      key,
      kind: "thought",
      isActive,
      hasSources: 0,
      verbKey: "thought",
      body: <span className="text-ink">{summarizeReasoning(text)}</span>,
      fullText: text,
    };
  }

  if (!isToolPart(part)) {
    return null;
  }

  // biome-ignore lint/suspicious/noExplicitAny: discriminated union narrowed at runtime
  const toolPart = part as any;
  const state: string = toolPart.state;
  const isActive = isToolStepActive({
    isLastInGroup,
    toolState: state,
    isMessageStreaming,
  });

  const refusalReason = getLookupRefusalReason(part);
  const isRefused = refusalReason !== null;
  const refusedNote = refusalReason && (
    <span className="ml-2 text-ink-3">{refusedTexts[refusalReason]}</span>
  );
  // A failed call's error is written for the model, so it is not shown.
  const hasFailed =
    state === "output-error" ||
    (state === "output-available" && Boolean(toolPart.output?.error));

  switch (part.type) {
    case "tool-webSearch": {
      const query: string = toolPart.input?.query ?? "";
      const sources =
        state === "output-available" && !toolPart.output?.error
          ? sourcesFromWebSearch(toolPart.output)
          : [];
      const ranVerbKey = isActive ? "searching" : "searched";
      const failedVerbKey = hasFailed ? "searchFailed" : ranVerbKey;
      const verbKey = isRefused ? "skipped" : failedVerbKey;
      return {
        key,
        kind: "searched",
        isActive,
        hasSources: sources.length,
        verbKey,
        body: (
          <>
            {query && <StepQuery>{query}</StepQuery>}
            {refusedNote}
            <StepSources chips={sources} />
          </>
        ),
      };
    }
    case "tool-extractUrl": {
      const urls: string[] = Array.isArray(toolPart.input?.urls)
        ? toolPart.input.urls
        : [];
      const sources =
        state === "output-available" && !toolPart.output?.error
          ? sourcesFromExtractUrl(toolPart.output)
          : urls.map((url) => {
              const domain = extractDomain(url);
              return {
                url,
                domain,
                faviconUrl: isRefused ? undefined : faviconUrl(domain),
              };
            });
      const ranVerbKey = isActive ? "extracting" : "extracted";
      const failedVerbKey = hasFailed ? "extractFailed" : ranVerbKey;
      return {
        key,
        kind: "extracted",
        isActive,
        hasSources: sources.length,
        verbKey: isRefused ? "skipped" : failedVerbKey,
        body: (
          <>
            {refusedNote}
            <StepSources chips={sources} />
          </>
        ),
      };
    }
    case "tool-readProjectFile": {
      // The call may name the file by its number; the result has the name.
      const fileName: string =
        toolPart.output?.fileName ?? String(toolPart.input?.file ?? "");
      const ranVerbKey = isActive ? "readingFile" : "readFile";
      return {
        key,
        kind: "readFile",
        isActive,
        hasSources: 0,
        verbKey: hasFailed ? "fileNotRead" : ranVerbKey,
        body: (
          <>
            {fileName && <StepQuery>{fileName}</StepQuery>}
            {refusedNote}
          </>
        ),
      };
    }
    case "tool-searchChats": {
      const query: string = toolPart.input?.query ?? "";
      const ranVerbKey = isActive ? "searchingChats" : "searchedChats";
      const failedVerbKey = hasFailed ? "chatsSearchFailed" : ranVerbKey;
      return {
        key,
        kind: "searched",
        isActive,
        hasSources: 0,
        verbKey: isRefused ? "skipped" : failedVerbKey,
        body: (
          <>
            {query && <StepQuery>{query}</StepQuery>}
            {refusedNote}
          </>
        ),
      };
    }
    case "tool-readChat": {
      const title: string = toolPart.output?.title ?? "";
      const ranVerbKey = isActive ? "readingChat" : "readChat";
      return {
        key,
        kind: "readFile",
        isActive,
        hasSources: 0,
        verbKey: hasFailed ? "chatNotRead" : ranVerbKey,
        body: (
          <>
            {title && <StepQuery>{title}</StepQuery>}
            {refusedNote}
          </>
        ),
      };
    }
    case "tool-findIntegrationTools":
    case "tool-callIntegrationTool": {
      const service = String(toolPart.input?.service ?? "");
      const serviceName = Object.hasOwn(SERVICE_NAMES, service)
        ? SERVICE_NAMES[service as keyof typeof SERVICE_NAMES]
        : service;
      const toolName = toolPart.input?.tool
        ? formatToolName(String(toolPart.input.tool))
        : "";
      const ranVerbKey = isActive ? "lookingAtService" : "lookedAtService";
      return {
        key,
        kind: "readFile",
        isActive,
        hasSources: 0,
        verbKey: hasFailed ? "serviceFailed" : ranVerbKey,
        body: (
          <StepQuery>
            {[serviceName, toolName].filter(Boolean).join(" · ")}
          </StepQuery>
        ),
      };
    }
    case "tool-calculator": {
      const expression: string = toolPart.input?.expression ?? "";
      const formatted: string | undefined =
        state === "output-available" ? toolPart.output?.formatted : undefined;
      const error: string | undefined =
        state === "output-available" ? toolPart.output?.error : undefined;
      return {
        key,
        kind: "calculated",
        isActive,
        hasSources: 0,
        verbKey: isActive ? "calculating" : "calculated",
        body: (
          <>
            <code className="rounded bg-paper-2 px-1 py-px font-mono text-[12px] text-ink">
              {formatted ?? expression}
            </code>
            {error && (
              <span className="ml-2 text-danger-ink">{String(error)}</span>
            )}
          </>
        ),
      };
    }
    default:
      // Unknown tool — render generic step with the type as its body so we
      // never silently drop a step. Not localized because this branch should
      // only fire in development if a new tool is added without UI.
      return {
        key,
        kind: "calculated",
        isActive,
        hasSources: 0,
        verbKey: "calculated",
        body: <span className="text-ink-3">{part.type}</span>,
      };
  }
};

export const ToolRunRenderer = ({
  group,
  isMessageLoading,
  isLastAssistantMessage,
  streamStartedAtMs,
}: ToolRunRendererProps) => {
  const tVerb = useTranslations("chat.tools.run.verb");
  const tRun = useTranslations("chat.tools.run");
  const [isExpanded, setIsExpanded] = useState(false);
  const [expandedThoughts, setExpandedThoughts] = useState<Set<string>>(
    () => new Set()
  );

  const toggleThought = (stepKey: string) => {
    setExpandedThoughts((previous) => {
      const next = new Set(previous);
      if (next.has(stepKey)) {
        next.delete(stepKey);
      } else {
        next.add(stepKey);
      }
      return next;
    });
  };

  const lastPart = group.parts.at(-1);
  // biome-ignore lint/suspicious/noExplicitAny: discriminated runtime check
  const lastState: string | undefined = (lastPart as any)?.state;
  const lastIsToolStreaming = lastState ? isToolStateRunning(lastState) : false;
  const isMessageStreaming =
    isMessageLoading &&
    isLastAssistantMessage &&
    (lastIsToolStreaming || lastPart?.type === "reasoning");

  const elapsed = useElapsedSeconds(isMessageStreaming, streamStartedAtMs);

  const balanceRefusedText = tRun("notEnoughBalance");
  const disabledRefusedText = tRun("searchDisabled");

  const steps = useMemo(() => {
    const result: StepDescriptor[] = [];
    for (let i = 0; i < group.parts.length; i++) {
      const step = buildStep({
        part: group.parts[i],
        index: i,
        isLastInGroup: i === group.parts.length - 1,
        isMessageStreaming,
        refusedTexts: {
          balance: balanceRefusedText,
          disabled: disabledRefusedText,
        },
      });
      if (step) {
        result.push(step);
      }
    }
    return result;
  }, [
    group.parts,
    isMessageStreaming,
    balanceRefusedText,
    disabledRefusedText,
  ]);

  const totalSources = useMemo(() => {
    const seen = new Set<string>();
    for (const part of group.parts) {
      if (part.type === "tool-webSearch" || part.type === "tool-extractUrl") {
        // biome-ignore lint/suspicious/noExplicitAny: union narrowing at runtime
        const output = (part as any).output;
        if (!output || output.error || !Array.isArray(output.results)) {
          continue;
        }
        for (const result of output.results) {
          if (typeof result?.url === "string") {
            seen.add(extractDomain(result.url));
          }
        }
      }
    }
    return seen.size;
  }, [group.parts]);

  const searchCount = useMemo(
    () =>
      group.parts.filter(
        (part) =>
          (part.type === "tool-webSearch" || part.type === "tool-extractUrl") &&
          getLookupRefusalReason(part) === null
      ).length,
    [group.parts]
  );

  if (steps.length === 0) {
    return null;
  }

  const hasTime = isMessageStreaming || elapsed !== null;
  const titleKey = getRunTitleKey(group.parts);
  const thoughtTitle =
    elapsed === null
      ? tRun("thought")
      : tRun("thoughtFor", { duration: elapsed });
  const finishedTitle =
    titleKey === "thoughtFor" ? thoughtTitle : tRun(titleKey);

  // Each title variant is its own keyed element so the streaming → finished
  // swap replaces a whole element instead of removing bare text nodes, which
  // page translators (Chrome/Yandex Translate) swap for <font> wrappers and
  // React then fails to remove (GIPITI-101).
  const title = isMessageStreaming ? (
    <span key="streaming">
      {tRun("researching")}
      <em className="font-normal text-ink-2 italic">…</em>
    </span>
  ) : (
    <span key="finished">{finishedTitle}</span>
  );

  const meta = (
    <>
      {searchCount > 0 && (
        <>
          <span>{tRun("searches", { count: searchCount })}</span>
          {(totalSources > 0 || hasTime) && <ToolRunMetaSeparator />}
        </>
      )}
      {totalSources > 0 && (
        <>
          <span>{tRun("sources", { count: totalSources })}</span>
          {hasTime && <ToolRunMetaSeparator />}
        </>
      )}
      {isMessageStreaming && (
        <span>{tRun("elapsed", { seconds: elapsed ?? 0 })}</span>
      )}
      {!isMessageStreaming && elapsed !== null && (
        <span>{tRun("totalSeconds", { seconds: elapsed })}</span>
      )}
    </>
  );

  const earlierCount = Math.max(0, steps.length - RECENT_STEPS_COUNT);
  const earlierSteps = earlierCount > 0 ? steps.slice(0, earlierCount) : [];
  const recentSteps = earlierCount > 0 ? steps.slice(earlierCount) : steps;

  return (
    <ToolRun>
      <ToolRunHeader
        isStreaming={isMessageStreaming}
        meta={meta}
        title={title}
      />

      <EarlierStepsToggle
        count={earlierCount}
        hint={
          earlierCount > 0 && !isExpanded ? (
            <>— {tRun("earlierStepsHint", { count: earlierCount })}</>
          ) : null
        }
        isOpen={isExpanded}
        label={tRun("earlierSteps", { count: earlierCount })}
        onToggle={() => setIsExpanded((prev) => !prev)}
      />

      {earlierCount > 0 && isExpanded && (
        <div className="border-rule border-b bg-paper">
          {earlierSteps.map((step, index) => {
            const isThoughtExpanded =
              step.kind === "thought" && expandedThoughts.has(step.key);
            return (
              <ToolRunStep
                body={step.body}
                expandedContent={
                  step.fullText ? (
                    <LazyResponse className="grid gap-2">
                      {step.fullText}
                    </LazyResponse>
                  ) : undefined
                }
                isActive={step.isActive}
                isExpanded={isThoughtExpanded}
                isFirst={index === 0}
                isLast={index === earlierSteps.length - 1}
                key={step.key}
                kind={step.kind}
                onToggle={
                  step.kind === "thought" && step.fullText
                    ? () => toggleThought(step.key)
                    : undefined
                }
                verb={tVerb(step.verbKey)}
              />
            );
          })}
        </div>
      )}

      <div>
        {recentSteps.map((step, index) => {
          const isThoughtExpanded =
            step.kind === "thought" && expandedThoughts.has(step.key);
          return (
            <ToolRunStep
              body={step.body}
              expandedContent={
                step.fullText ? (
                  <LazyResponse className="grid gap-2">
                    {step.fullText}
                  </LazyResponse>
                ) : undefined
              }
              isActive={step.isActive}
              isExpanded={isThoughtExpanded}
              isFirst={index === 0 && (earlierCount === 0 || !isExpanded)}
              isLast={index === recentSteps.length - 1}
              key={step.key}
              kind={step.kind}
              onToggle={
                step.kind === "thought" && step.fullText
                  ? () => toggleThought(step.key)
                  : undefined
              }
              verb={tVerb(step.verbKey)}
            />
          );
        })}
      </div>
    </ToolRun>
  );
};
