import { TriangleAlertIcon } from "lucide-react";
import { useTranslations } from "@/lib/i18n/translate";
import { Button } from "./ui/button";

export type InlineChatError = {
  text: string;
  /** Whether the «Повторить» button is offered. */
  isRetryable: boolean;
};

type ChatErrorRowProps = {
  error: InlineChatError;
  isRetrying: boolean;
  onRetry: () => void;
};

/** A failed turn, shown under the last message of the transcript. */
export function ChatErrorRow({
  error,
  isRetrying,
  onRetry,
}: ChatErrorRowProps) {
  const t = useTranslations("chat.messages");

  return (
    <div
      className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm"
      data-testid="chat-error-row"
      role="alert"
    >
      <TriangleAlertIcon
        aria-hidden="true"
        className="size-4 shrink-0 text-destructive"
      />
      <p className="min-w-0 flex-1">{error.text}</p>
      {error.isRetryable && (
        <Button
          data-testid="chat-error-retry"
          disabled={isRetrying}
          onClick={onRetry}
          size="sm"
          type="button"
          variant="outline"
        >
          {t("retry")}
        </Button>
      )}
    </div>
  );
}
