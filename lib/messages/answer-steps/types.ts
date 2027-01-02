import type {
  ChatSearchScope,
  PastChat,
} from "@/lib/messages/past-chat-output";
import type { LookupRefusalReason } from "@/lib/messages/refused-lookup";

/**
 * - `active`: the model is at it now.
 * - `done`: it has a result.
 * - `failed`: it ran and did not work. The error text is written for the model
 *   and is not kept.
 * - `refused`: the server did not run it; see `refusalReason`.
 * - `unfinished`: it never got a result and the message no longer streams.
 */
export type AnswerStepStatus =
  | "active"
  | "done"
  | "failed"
  | "refused"
  | "unfinished";

/** A web page a search found or the model read. Always an http(s) address. */
export type AnswerSite = {
  url: string;
  /** ASCII, for comparing and for the favicon. */
  domain: string;
  /** As a person reads it: a Cyrillic domain is not Punycode. */
  displayDomain: string;
  faviconUrl: string;
};

type StepBase = {
  /** Does not change while the message streams. */
  key: string;
  status: AnswerStepStatus;
  /** Set only when `status` is `refused`. */
  refusalReason: LookupRefusalReason | null;
};

export type ThoughtStep = StepBase & {
  kind: "thought";
  /** One title line, or the whole reasoning part. */
  text: string;
  isTitle: boolean;
  /**
   * The title line will not grow: a line break follows it, or the reasoning is
   * finished. An incomplete title is never shown in the live line.
   */
  isTitleComplete: boolean;
};

export type SearchStep = StepBase & {
  kind: "search";
  /** Null until the call's input has arrived. */
  query: string | null;
  /** The first search of the message. */
  isFirstSearch: boolean;
  /** Every result, in order; `assignSites` removes the repeats. */
  sites: AnswerSite[];
};

export type PageStep = StepBase & {
  kind: "page";
  /**
   * For display. A `done` step: of the first page read; else of the first
   * address asked for, null until it has arrived.
   */
  domain: string | null;
  /** The pages that were read. Empty unless `status` is `done`. */
  sites: AnswerSite[];
  /** The first address came from an earlier search of the same message. */
  isFromSearch: boolean;
};

export type FileStep = StepBase & { kind: "file"; fileName: string | null };

export type CalculationStep = StepBase & {
  kind: "calculation";
  /** Ready for display, as is `result`. */
  expression: string | null;
  result: string | null;
};

export type ServiceStep = StepBase & {
  kind: "service";
  serviceName: string | null;
  /** What was asked of the service, such as "list issues". */
  action: string | null;
};

/** A look into past chats, as far as both tools share it. */
type ChatLookup = {
  /** The call's input is still arriving: what it is about is not known. */
  isInputPending: boolean;
  /** Not run: the answer had used up its calls. */
  isOverLimit: boolean;
};

export type ChatSearchStep = StepBase &
  ChatLookup & {
    kind: "chatSearch";
    query: string | null;
    scope: ChatSearchScope;
    /** Empty unless `status` is `done`. */
    chats: PastChat[];
  };

export type ChatReadStep = StepBase &
  ChatLookup & {
    kind: "chatRead";
    scope: ChatSearchScope;
    chatId: string | null;
    /** From the result, else from an earlier search of the same message. */
    title: string | null;
    lastMessageAt: string | null;
    /** The chat was deleted after it was read. */
    isDeleted: boolean;
    /** It asked for a page the chat does not have. */
    isWrongPage: boolean;
  };

/** A tool without a view of its own. It is never dropped silently. */
export type UnknownToolStep = StepBase & { kind: "tool"; toolName: string };

export type AnswerStep =
  | ThoughtStep
  | SearchStep
  | PageStep
  | FileStep
  | CalculationStep
  | ServiceStep
  | ChatSearchStep
  | ChatReadStep
  | UnknownToolStep;

export type AnswerStepKind = AnswerStep["kind"];
