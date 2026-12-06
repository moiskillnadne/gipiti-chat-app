import { notFound, redirect } from "next/navigation";
import { Chat } from "@/components/chat";
import { ModelProvider } from "@/contexts/model-context";
import {
  findLastAssistantModelId,
  resolveChatModelId,
} from "@/lib/chat/chat-model";
import { isValidUUID } from "@/lib/utils";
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
        <Chat
          autoResume={false}
          id={id}
          initialMessages={[]}
          isReadonly={false}
        />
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

  // A chat is bound to the model of its last answer, when that model is still
  // usable. A later change can pin it on the chat row instead.
  const boundModelId = resolveChatModelId({
    chatModelId: null,
    lastAssistantModelId: findLastAssistantModelId(messagesFromDb),
  });

  return (
    <ModelProvider
      key={chat.id}
      {...(await loadModelProviderProps(boundModelId))}
    >
      <Chat
        autoResume={true}
        id={chat.id}
        initialLastContext={chat.lastContext ?? undefined}
        initialMessages={uiMessages}
        isReadonly={session?.user?.id !== chat.userId}
      />
    </ModelProvider>
  );
}
