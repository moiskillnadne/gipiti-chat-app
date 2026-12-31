import { z } from "zod";
import {
  type PostRequestBody,
  postRequestBodySchema,
} from "@/app/(chat)/api/chat/schema";
import { apiError } from "./responses";

const { shape } = postRequestBodySchema;

/**
 * The body of `POST /api/v1/chats/{chatId}/turns`. Parts, settings and model
 * ids are the website's; a field it does not know is ignored.
 */
const turnBodySchema = z.object({
  turnId: z.string().uuid(),
  trigger: z.enum(["submit", "regenerate"]),
  message: shape.message,
  modelId: shape.selectedChatModel,
  settings: z
    .object({
      thinking: shape.thinkingSetting,
      image: shape.imageGenSetting,
      video: shape.videoGenSetting,
    })
    .optional(),
  webSearch: shape.webSearchEnabled,
  projectId: shape.projectId,
  previousGenerationId: shape.previousGenerationId,
});

export type TurnCommand = {
  trigger: "submit" | "regenerate";
  turnId: string;
  /** The body the turn code reads. */
  body: PostRequestBody;
};

const invalidRequest = (reason: "invalid_request" | "message_too_long") =>
  apiError("BAD_REQUEST", 400, "The request is not valid.", { reason });

const isTooLongText = (error: z.ZodError): boolean =>
  error.errors.some(
    (issue) => issue.path.includes("text") && issue.code === "too_big"
  );

/** Reads and validates a turn request. Throws the v1 400. */
export const parseTurnRequest = async (
  request: Request,
  chatId: string
): Promise<TurnCommand> => {
  const parsedChatId = z.string().uuid().safeParse(chatId);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    throw invalidRequest("invalid_request");
  }

  const parsed = turnBodySchema.safeParse(json);
  if (!parsed.success) {
    throw invalidRequest(
      isTooLongText(parsed.error) ? "message_too_long" : "invalid_request"
    );
  }
  if (!parsedChatId.success) {
    throw invalidRequest("invalid_request");
  }

  const { trigger, turnId, modelId, settings, webSearch, ...rest } =
    parsed.data;

  return {
    trigger,
    turnId,
    body: {
      ...rest,
      id: parsedChatId.data,
      turnId,
      selectedChatModel: modelId,
      thinkingSetting: settings?.thinking,
      imageGenSetting: settings?.image,
      videoGenSetting: settings?.video,
      webSearchEnabled: webSearch,
    },
  };
};
