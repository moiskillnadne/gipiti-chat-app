import { notFound, redirect } from "next/navigation";
import { Chat } from "@/components/chat";
import { ChatProjectProvider } from "@/contexts/chat-project-context";
import { ModelProvider } from "@/contexts/model-context";
import {
  findLastAssistantModelId,
  resolveChatModelId,
} from "@/lib/chat/chat-model";
import { isValidUUID } from "@/lib/utils";
import { isVoiceInputEnabled } from "@/server/flags";
import { auth } from "@/server/modules/auth/next-auth";
import { getChatById } from "@/server/modules/chat/queries/get-chat-by-id";
import { getMessagesByChatId } from "@/server/modules/chat/queries/get-messages-by-chat-id";
import { convertToUIMessages } from "@/server/modules/chat/to-ui-messages";
import { loadModelProviderProps } from "../_lib/load-model-provider-props";

export default async function Page(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { id } = params;

  if (!isValidUUID(id)) {
    return notFound();
  }

  const session = await auth();

  if (!session) {
    redirect("/login");
  }

  if (!session.user) {
    return notFound();
  }

  // One read per render, shared by both ways of rendering the chat below.
  const hasVoiceInput = await isVoiceInputEnabled();
  const chat = await getChatById({ id });

  // The chat row is created by the first `POST /api/chat`. A send that never
  // reached the server leaves the URL on a chat that does not exist yet: show
  // it as an empty new chat instead of a 404.
  if (!chat) {
    return (
      // Another key than the stored chat's, so a refresh that finds the chat
      // remounts it with its messages (see `useRefreshStaleEmptyChat`).
      <ModelProvider
        key={`${id}:empty`}
        {...(await loadModelProviderProps(null))}
      >
        <ChatProjectProvider
          chatId={id}
          initialProjectId={null}
          isStored={false}
        >
          <Chat
            autoResume={false}
            id={id}
            initialMessages={[]}
            isReadonly={false}
            isVoiceInputEnabled={hasVoiceInput}
          />
        </ChatProjectProvider>
      </ModelProvider>
    );
  }

  if (session.user.id !== chat.userId) {
    return notFound();
  }

  const messagesFromDb = await getMessagesByChatId({
    id,
  });

  const uiMessages = convertToUIMessages(messagesFromDb);

  // The same rule as the server's (`decideTurnModel`): a chat is bound to its
  // pinned model when that is usable, else, only for a chat with no pinned
  // model, to the model of its last answer. A pinned model that is hidden or
  // retired frees the chat; the last answer is then not a fallback.
  const boundModelId = resolveChatModelId({
    chatModelId: chat.modelId,
    lastAssistantModelId:
      chat.modelId === null ? findLastAssistantModelId(messagesFromDb) : null,
  });

  return (
    <ModelProvider
      key={chat.id}
      {...(await loadModelProviderProps(boundModelId))}
    >
      <ChatProjectProvider
        chatId={chat.id}
        initialProjectId={chat.projectId}
        isStored
      >
        <Chat
          autoResume={true}
          id={chat.id}
          initialLastContext={chat.lastContext ?? undefined}
          initialMessages={uiMessages}
          isReadonly={session?.user?.id !== chat.userId}
          isVoiceInputEnabled={hasVoiceInput}
        />
      </ChatProjectProvider>
    </ModelProvider>
  );
}
