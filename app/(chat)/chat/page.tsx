import { redirect } from "next/navigation";
import { Chat } from "@/components/chat";
import { ChatProjectProvider } from "@/contexts/chat-project-context";
import { ModelProvider } from "@/contexts/model-context";
import { generateUUID } from "@/lib/utils";
import { auth } from "@/server/modules/auth/next-auth";
import { loadModelProviderProps } from "./_lib/load-model-provider-props";

export default async function Page() {
  const session = await auth();

  if (!session) {
    redirect("/login");
  }

  const id = generateUUID();
  const modelProviderProps = await loadModelProviderProps(null);

  return (
    <ModelProvider key={id} {...modelProviderProps}>
      <ChatProjectProvider chatId={id} initialProjectId={null} isStored={false}>
        <Chat
          autoResume={false}
          id={id}
          initialMessages={[]}
          isReadonly={false}
        />
      </ChatProjectProvider>
    </ModelProvider>
  );
}
