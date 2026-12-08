import { cookies } from "next/headers";
import {
  type ModelSettings,
  readDefaultChatModelId,
  readInitialModelSettings,
} from "@/lib/chat/initial-model-settings";

export type ModelProviderProps = {
  initialModelId: string;
  initialSettings: ModelSettings;
  boundModelId: string | null;
};

/**
 * What a chat's `ModelProvider` starts with. A chat bound to a model starts on
 * it; any other chat starts on the last model the user picked (the
 * `chat-model` cookie). Settings are the saved ones of the chosen model.
 */
export const loadModelProviderProps = async (
  boundModelId: string | null
): Promise<ModelProviderProps> => {
  const cookieStore = await cookies();
  const readCookie = (name: string): string | undefined =>
    cookieStore.get(name)?.value;
  const initialModelId = boundModelId ?? readDefaultChatModelId(readCookie);

  return {
    initialModelId,
    initialSettings: readInitialModelSettings(readCookie, initialModelId),
    boundModelId,
  };
};
