import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import { getTranslations } from "@/lib/i18n/translate";
import { toModelListDto } from "@/server/api/v1/_mappers/model";
import { v1 } from "@/server/api/v1/implementer";

export const modelsRouter = {
  list: v1.models.list.handler(async () => {
    const [model, input, setting] = await Promise.all([
      getTranslations("modelList"),
      getTranslations("chat.input"),
      getTranslations("imageGenSetting"),
    ]);

    return toModelListDto({
      models: pickableChatModels,
      defaultModelId: DEFAULT_CHAT_MODEL,
      texts: { model, input, setting },
    });
  }),
};
