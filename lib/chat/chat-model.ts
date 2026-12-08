import { getModelById, isVisibleInUI } from "@/lib/ai/models";

/** A message row reduced to what the model rule needs. */
export type ModelBearingRow = {
  role: string;
  modelId: string | null;
};

/**
 * What picking a model in the selector does:
 * - `none`: the model is already current;
 * - `select`: the chat is free, so the model just changes;
 * - `new_chat`: the chat is bound to its model, so the pick opens a new chat.
 */
export type ModelChoice = "none" | "select" | "new_chat";

/**
 * A model a chat may use: in the registry AND visible in the UI. The registry
 * is checked first because `isVisibleInUI` answers true for an unknown id.
 */
export const isSelectableChatModel = (modelId: string): boolean =>
  getModelById(modelId) !== undefined && isVisibleInUI(modelId);

/** The model of the last assistant message that recorded one, scanning from the end. */
export const findLastAssistantModelId = (
  rows: readonly ModelBearingRow[]
): string | null => {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (row.role === "assistant" && row.modelId !== null) {
      return row.modelId;
    }
  }
  return null;
};

/**
 * The model a stored chat is bound to, or null when it has none that is usable.
 * A pinned model wins over the derived one; if the pinned one is unusable the
 * chat is free, it does not fall back to the derived model (the pin is the
 * newer fact).
 */
export const resolveChatModelId = (input: {
  chatModelId: string | null;
  lastAssistantModelId: string | null;
}): string | null => {
  const { chatModelId, lastAssistantModelId } = input;
  const candidateModelId = chatModelId ?? lastAssistantModelId;
  if (candidateModelId === null) {
    return null;
  }
  return isSelectableChatModel(candidateModelId) ? candidateModelId : null;
};

export const decideModelChoice = (input: {
  chosenModelId: string;
  currentModelId: string;
  isModelLocked: boolean;
}): ModelChoice => {
  if (input.chosenModelId === input.currentModelId) {
    return "none";
  }
  return input.isModelLocked ? "new_chat" : "select";
};
