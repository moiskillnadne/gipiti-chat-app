import { useRouter } from "next/navigation";
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  extractAttachments,
  extractMessageText,
  type OutgoingMessage,
} from "@/components/chat-send-recovery";
import { buildChatPath } from "@/components/projects/chat/address";
import { useModel } from "@/contexts/model-context";
import { useWebSearch } from "@/contexts/web-search-context";
import { writeWebSearchCookie } from "@/lib/chat/composer-cookies";
import {
  writeChatModelCookie,
  writeImageGenSettingCookies,
  writeThinkingSettingCookie,
  writeVideoGenSettingCookies,
} from "@/lib/chat/model-cookies";
import { handOverToNewChat } from "@/lib/chat/project-handover";
import type { Attachment } from "@/lib/types";
import { generateUUID } from "@/lib/utils";

/** A second send within this time belongs to the same press. */
const REPEAT_GUARD_MS = 8000;

type UseProjectSendOptions = {
  projectId: string;
  /** What the composer keeps its unsent text under; not the new chat's id. */
  draftChatId: string;
  setInput: Dispatch<SetStateAction<string>>;
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
};

type UseProjectSend = {
  /** The chat is being opened. */
  isOpening: boolean;
  /** Stays the same function: the composer is memoised without it. */
  send: (message: OutgoingMessage) => Promise<void>;
};

/**
 * Sending from a project page: the message is handed over to the new chat,
 * which is opened by a navigation. The composer keeps its content, so that a
 * navigation that does not happen loses nothing.
 */
export const useProjectSend = ({
  projectId,
  draftChatId,
  setInput,
  setAttachments,
}: UseProjectSendOptions): UseProjectSend => {
  const router = useRouter();
  const model = useModel();
  const { isWebSearchEnabled } = useWebSearch();
  const [isOpening, setIsOpening] = useState(false);
  const isOpeningRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestRef = useRef({ model, isWebSearchEnabled });
  latestRef.current = { model, isWebSearchEnabled };

  useEffect(() => () => clearTimeout(timerRef.current), []);

  /** The chat page reads cookies: they must say what this page shows. */
  const saveChoices = useCallback((): void => {
    const {
      model: {
        currentModelId,
        currentThinkingSetting,
        currentImageGenSetting,
        currentVideoGenSetting,
      },
      isWebSearchEnabled: isSearchOn,
    } = latestRef.current;
    writeChatModelCookie(currentModelId);
    if (currentThinkingSetting) {
      writeThinkingSettingCookie(currentModelId, currentThinkingSetting);
    }
    if (currentImageGenSetting) {
      writeImageGenSettingCookies(currentModelId, currentImageGenSetting);
    }
    if (currentVideoGenSetting) {
      writeVideoGenSettingCookies(currentModelId, currentVideoGenSetting);
    }
    writeWebSearchCookie(isSearchOn);
  }, []);

  const send = useCallback(
    (message: OutgoingMessage): Promise<void> => {
      const text = extractMessageText(message.parts);
      // The composer empties itself right after this call.
      queueMicrotask(() => {
        setInput(text);
        setAttachments(extractAttachments(message.parts));
      });
      if (!isOpeningRef.current) {
        isOpeningRef.current = true;
        setIsOpening(true);
        timerRef.current = setTimeout(() => {
          isOpeningRef.current = false;
          setIsOpening(false);
        }, REPEAT_GUARD_MS);
        saveChoices();
        const chatId = handOverToNewChat(
          { projectId, draftChatId, parts: message.parts, text },
          generateUUID
        );
        router.push(buildChatPath(chatId, projectId));
      }

      return Promise.resolve();
    },
    [draftChatId, projectId, router, saveChoices, setAttachments, setInput]
  );

  return { isOpening, send };
};
