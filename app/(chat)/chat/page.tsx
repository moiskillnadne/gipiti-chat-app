import { redirect } from "next/navigation";
import { Chat } from "@/components/chat";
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
  const [modelProviderProps, hasVoiceInput] = await Promise.all([
    loadModelProviderProps(null),
    isVoiceInputEnabled(),
  ]);

  return (
    <ModelProvider key={id} {...modelProviderProps}>
      <Chat
        autoResume={false}
        id={id}
        initialMessages={[]}
        isReadonly={false}
        isVoiceInputEnabled={hasVoiceInput}
      />
    </ModelProvider>
  );
}
