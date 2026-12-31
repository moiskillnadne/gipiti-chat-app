import {
  type ChatModel,
  getMaxSourceImages,
  supportsAttachments,
  supportsPdfInput,
  supportsToolCalling,
} from "@/lib/ai/models";
import {
  buildPickerRows,
  type PickerModelRow,
} from "@/lib/model-picker/picker-rows";
import {
  type ModelTexts,
  toMediaSettingsDto,
  toThinkingDto,
} from "@/server/api/v1/_mappers/model-settings";
import type { Model, ModelList } from "@/server/api/v1/_schemas/model";

/**
 * A video is made from one picture at most. A chat model edits pictures
 * through a tool, so without tool calling it works from none.
 */
const toMaxSourceImages = (model: ChatModel): number => {
  const videoImageInput = model.videoGenConfig?.imageInput;
  if (!videoImageInput) {
    const isEditImpossible = !(
      model.capabilities?.imageGeneration || supportsToolCalling(model.id)
    );

    return isEditImpossible ? 0 : getMaxSourceImages(model.id);
  }

  return videoImageInput === "unsupported" ? 0 : 1;
};

/**
 * A registry entry as a client sees it. Only the listed fields are copied:
 * the registry also holds provider options, gateway ids and raw prices that
 * are server business.
 *
 * In the registry `name` and `description` are translation keys
 * (`grok47.name`); the web resolves them in the browser. An API client has no
 * dictionary, so they are resolved here.
 */
const toModelDto = (row: PickerModelRow, texts: ModelTexts): Model => {
  const { model, successor, speedLevel, priceLevel } = row;

  return {
    id: model.id,
    name: texts.model(model.name),
    description: texts.model(model.description),
    provider: model.provider ?? null,
    capabilities: {
      reasoning: model.capabilities?.reasoning ?? false,
      attachments: model.capabilities?.attachments ?? false,
      imageGeneration: model.capabilities?.imageGeneration ?? false,
      videoGeneration: model.capabilities?.videoGeneration ?? false,
      // In the registry an unset `toolCalling` means "supported".
      toolCalling: model.capabilities?.toolCalling ?? true,
      // As the website's attach menu: no PDF without attachments.
      pdfInput: supportsAttachments(model.id) && supportsPdfInput(model.id),
    },
    thinking: toThinkingDto(model.id, texts),
    mediaSettings: toMediaSettingsDto(model.id, texts),
    maxSourceImages: toMaxSourceImages(model),
    videoImageInput: model.videoGenConfig?.imageInput ?? null,
    speedLevel,
    priceLevel,
    successorId: successor?.id ?? null,
  };
};

export const toModelListDto = ({
  models,
  defaultModelId,
  texts,
}: {
  models: ChatModel[];
  defaultModelId: string;
  texts: ModelTexts;
}): ModelList => ({
  defaultModelId,
  items: buildPickerRows(models).map((row) => toModelDto(row, texts)),
});
