/**
 * A stored tool call as the app gets it: only what the website's screen shows
 * (`lib/messages/answer-steps/build-tool-step.ts`, `components/message.tsx`).
 * Every field is picked by name, so a new field of a tool's input or output
 * stays on the server until it is added here.
 */

import { INTEGRATION_BALANCE_ERROR } from "@/lib/ai/tools/integration-balance-error";
import { askUserInputSchema } from "@/lib/chat/ask-user";
import {
  readList,
  readText,
  toRecord,
} from "@/lib/messages/answer-steps/read-value";
import {
  compact,
  readBoolean,
  readName,
  readString,
  readWebAddress,
} from "@/server/api/v1/_mappers/message-values";
import {
  KNOWN_TOOL_STATES,
  type MessagePartDto,
  type ToolInputDto,
  type ToolOutputDto,
} from "@/server/api/v1/_schemas/message";
import type { ActionState } from "@/server/modules/integrations/action-view";

const FAILED = "failed";

type Fields = Record<string, unknown>;

/** The state of each action of a connected service, by its id. */
export type ActionStates = ReadonlyMap<string, ActionState>;

type ToolPartResult = MessagePartDto | "hidden" | "unknown";

type ToolView = {
  input: (input: Fields) => ToolInputDto;
  /** Called only for a finished call that neither failed nor was refused. */
  output: (output: Fields, actionStates: ActionStates) => ToolOutputDto;
};

const readRefusal = (value: unknown): string | undefined =>
  value === "balance" || value === "disabled" || value === "limit"
    ? value
    : undefined;

const readResults = (value: unknown): ToolOutputDto["results"] =>
  readList(value).flatMap((item) => {
    const { url, title, success } = toRecord(item);
    const address = readWebAddress(url);

    return address
      ? [
          compact({
            url: address,
            title: readName(title),
            success: readBoolean(success),
          }),
        ]
      : [];
  });

/** The card of a made file: its address, and `failed` when there is none. */
const fileView = (urlKey: "imageUrl" | `${string}Url`): ToolView => ({
  input: ({ title, prompt }) =>
    compact({ title: readName(title), prompt: readName(prompt) }),
  output: (output) => {
    const url = readWebAddress(output[urlKey]);

    return url
      ? compact({ [urlKey]: url, title: readName(output.title) })
      : { error: FAILED };
  },
});

const searchView: ToolView = {
  input: ({ query }) => compact({ query: readName(query) }),
  output: ({ results }) => ({ results: readResults(results) }),
};

const readScope = (value: unknown): string | undefined =>
  value === "account" || value === "project" ? value : undefined;

// Of past chats the app gets ids, titles and dates: never a snippet or a text.
const chatSearchView: ToolView = {
  input: ({ query }) => compact({ query: readName(query) }),
  output: ({ chats }) => ({
    chats: readList(chats).flatMap((item) => {
      const { id, title, lastMessageAt } = toRecord(item);
      const chatId = readText(id);

      return chatId
        ? [
            compact({
              id: chatId,
              title: readName(title),
              lastMessageAt: readString(lastMessageAt),
            }),
          ]
        : [];
    }),
  }),
};

const chatReadView: ToolView = {
  // A refused input is stored as the model sent it; the schema takes integers.
  input: ({ page }) =>
    compact({
      page: Number.isSafeInteger(page) ? (page as number) : undefined,
    }),
  output: ({ chatId, title, lastMessageAt, isDeleted }) =>
    compact({
      chatId: readString(chatId),
      title: readName(title),
      lastMessageAt: readString(lastMessageAt),
      isDeleted: readBoolean(isDeleted),
    }),
};

const serviceView: ToolView = {
  input: ({ service, tool }) =>
    compact({ service: readName(service), tool: readName(tool) }),
  // What a service returned is never shown; a proposed change only as what
  // became of it, with its id while the app can still answer it.
  output: ({ actionId }, actionStates) => {
    if (typeof actionId !== "string") {
      return {};
    }
    const status = actionStates.get(actionId) ?? "gone";

    return status === "pending" ? { status, actionId } : { status };
  },
};

const TOOL_VIEWS: Record<string, ToolView> = {
  "tool-webSearch": searchView,
  "tool-extractUrl": {
    input: ({ urls }) => ({
      urls: readList(urls).flatMap((url) => readWebAddress(url) ?? []),
    }),
    output: ({ results }) => ({ results: readResults(results) }),
  },
  "tool-readProjectFile": {
    input: ({ file }) =>
      compact({
        file: typeof file === "number" ? String(file) : readName(file),
      }),
    output: ({ fileName }) => compact({ fileName: readName(fileName) }),
  },
  "tool-calculator": {
    input: ({ expression }) => compact({ expression: readName(expression) }),
    output: ({ result, formatted }) =>
      compact({
        result:
          typeof result === "number" ? String(result) : readString(result),
        formatted: readString(formatted),
      }),
  },
  "tool-searchChats": chatSearchView,
  "tool-readChat": chatReadView,
  "tool-findIntegrationTools": serviceView,
  "tool-callIntegrationTool": serviceView,
  "tool-generateImage": fileView("imageUrl"),
  "tool-generatePdf": fileView("pdfUrl"),
  "tool-generateDocx": fileView("docxUrl"),
  "tool-generateMarkdown": fileView("markdownUrl"),
  "tool-generateTxt": fileView("txtUrl"),
  "tool-generateCsv": fileView("csvUrl"),
  "tool-generatePptx": fileView("pptxUrl"),
};

const buildResult = (
  view: ToolView,
  output: Fields,
  actionStates: ActionStates
): ToolOutputDto => {
  const refusalReason = readRefusal(output.refusalReason);
  if (refusalReason) {
    return output.isEmailBonusOffered === true
      ? { refusalReason, isEmailBonusOffered: true }
      : { refusalReason };
  }
  if (output.error === INTEGRATION_BALANCE_ERROR) {
    return { error: FAILED, refusalReason: "balance" };
  }
  return output.error ? { error: FAILED } : view.output(output, actionStates);
};

/** A search or a read of past chats says its scope, also when it did not run. */
const buildOutput = (
  view: ToolView,
  output: Fields,
  actionStates: ActionStates
): ToolOutputDto => {
  const result = buildResult(view, output, actionStates);
  const scope =
    view === chatSearchView || view === chatReadView
      ? readScope(output.scope)
      : undefined;

  return scope ? { scope, ...result } : result;
};

/**
 * The questions and options in full. As on the website, a call that never
 * showed them is left out; `unknown` is for questions that cannot be read.
 */
const toQuestionPart = (part: Fields): ToolPartResult => {
  const toolCallId = readText(part.toolCallId);
  const state = KNOWN_TOOL_STATES.find((known) => known === part.state);
  if (!(toolCallId && state)) {
    return "unknown";
  }
  if (state !== "output-available") {
    return "hidden";
  }
  const asked = askUserInputSchema.safeParse(part.input);

  return asked.success
    ? {
        type: "tool-askUser",
        toolCallId,
        state,
        input: asked.data,
        output: { status: "shown" },
      }
    : "unknown";
};

/**
 * `hidden` for a call the website shows nothing of, `unknown` for a tool or a
 * state this API cannot describe.
 */
export const toToolPart = (
  part: Fields,
  actionStates: ActionStates
): ToolPartResult => {
  const type = readString(part.type) ?? "";
  if (type === "tool-askUser") {
    return toQuestionPart(part);
  }

  const view = Object.hasOwn(TOOL_VIEWS, type) ? TOOL_VIEWS[type] : undefined;
  const toolCallId = readText(part.toolCallId);
  const state = KNOWN_TOOL_STATES.find((known) => known === part.state);
  if (!(view && toolCallId && state)) {
    return "unknown";
  }

  const output = toRecord(part.output);
  // The model is about to call again: no card.
  if (state === "output-available" && output.needsFix === true) {
    return "hidden";
  }

  return {
    type,
    toolCallId,
    state,
    input: state === "input-streaming" ? {} : view.input(toRecord(part.input)),
    ...(state === "output-available"
      ? { output: buildOutput(view, output, actionStates) }
      : {}),
    ...(state === "output-error" ? { errorText: FAILED } : {}),
  };
};
