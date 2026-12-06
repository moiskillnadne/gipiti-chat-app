import type { ReactElement } from "react";
import type { ReconnectSource } from "@/components/chat-reconnect";
import { useTranslations } from "@/lib/i18n/translate";

type ChatReconnectNoticeProps = {
  source: ReconnectSource;
};

/**
 * Shown while a turn is being recovered, in place of the error row: it is an
 * update, not a failure, so it is a polite status and not an alert.
 */
export function ChatReconnectNotice({
  source,
}: ChatReconnectNoticeProps): ReactElement {
  const t = useTranslations("errors");

  return (
    <output
      className="block rounded-xl border border-rule bg-card px-4 py-3 text-muted-foreground text-sm"
      data-testid="chat-reconnect-notice"
    >
      {t(source === "mount" ? "chat.preparing" : "chat.reconnecting")}
    </output>
  );
}
