import {
  type ChatModel,
  getMaxSourceImages,
  supportsAttachments,
  supportsPdfInput,
  supportsToolCalling,
} from "@/lib/ai/models";
import { buildHomeList } from "@/lib/model-picker/home-list";
import {
  buildMainList,
  buildOldList,
  getModelKind,
  type ModelKind,
  type PickerModelRow,
} from "@/lib/model-picker/picker-rows";
import {
  type ModelTexts,
  toMediaSettingsDto,
  toThinkingDto,
} from "@/server/api/v1/_mappers/model-settings";
import type { Model, ModelList } from "@/server/api/v1/_schemas/model";

const PICKER_KINDS: readonly ModelKind[] = ["text", "image", "video"];

/** The order of the picker's full list: per tab, current models, then old. */
const toPickerOrder = (models: ChatModel[]): PickerModelRow[] =>
  PICKER_KINDS.flatMap((kind) => [
    ...buildMainList({ models, kind, sort: "popular" }),
    ...buildOldList({ models, kind, sort: "popular" }),
  ]);

/** Model id to its place among the popular ones of a new chat. */
const toPopularRanks = (
  models: ChatModel[],
  defaultModelId: string
): ReadonlyMap<string, number> =>
  new Map(
    PICKER_KINDS.flatMap((kind) =>
      buildHomeList({ models, kind, selectedId: defaultModelId }).map(
        ({ model }, rank): [string, number] => [model.id, rank]
      )
    )
  );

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
const toModelDto = (
  row: PickerModelRow,
  popularRank: number | null,
  texts: ModelTexts
): Model => {
  const { model, successor, speedLevel, priceLevel } = row;

  return {
    id: model.id,
    name: texts.model(model.name),
    description: texts.model(model.description),
    provider: model.provider ?? null,
    kind: getModelKind(model.id),
    popularRank,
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
}): ModelList => {
  const popularRanks = toPopularRanks(models, defaultModelId);

  return {
    defaultModelId,
    items: toPickerOrder(models).map((row) =>
      toModelDto(row, popularRanks.get(row.model.id) ?? null, texts)
    ),
  };
};
