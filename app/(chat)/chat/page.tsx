import { redirect } from "next/navigation";
import { Chat } from "@/components/chat";
import { ChatProjectProvider } from "@/contexts/chat-project-context";
import { ModelProvider } from "@/contexts/model-context";
import { generateUUID } from "@/lib/utils";
import { isVoiceInputEnabled } from "@/server/flags";
import { auth } from "@/server/modules/auth/next-auth";
import { loadModelProviderProps } from "./_lib/load-model-provider-props";

export default async function Page() {
  const session = await auth();

  if (!session) {
    redirect("/login");
  }

  const id = generateUUID();
  // Sequential on purpose: in dev, reading cookies() alongside a flag
  // evaluation once failed with "cookies() inside after()".
  const modelProviderProps = await loadModelProviderProps(null);
  const hasVoiceInput = await isVoiceInputEnabled();

  return (
    <ModelProvider key={id} {...modelProviderProps}>
      <ChatProjectProvider chatId={id} initialProjectId={null} isStored={false}>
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
