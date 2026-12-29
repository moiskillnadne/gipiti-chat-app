import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/translate";

type QuestionCardFooterProps = {
  isLast: boolean;
  canAdvance: boolean;
  onSkip: () => void;
  onAdvance: () => void;
};

export const QuestionCardFooter = ({
  isLast,
  canAdvance,
  onSkip,
  onAdvance,
}: QuestionCardFooterProps) => {
  const t = useTranslations("chat.questions");

  return (
    <div className="flex shrink-0 justify-end gap-2 px-3.5 pt-3 pb-3.5">
      <Button
        className="max-md:h-11"
        onClick={onSkip}
        type="button"
        variant="ghost"
      >
        {t("skip")}
      </Button>
      <Button
        className={
          isLast
            ? "hover:bg-citrus hover:text-ink hover:brightness-95 max-md:h-11"
            : "max-md:h-11"
        }
        disabled={!canAdvance}
        onClick={onAdvance}
        type="button"
        variant={isLast ? "citrus" : "default"}
      >
        {/* Own elements: page translators replace bare text nodes. */}
        {isLast ? (
          <span key="send">{t("send")}</span>
        ) : (
          <span key="forward">{t("forward")}</span>
        )}
      </Button>
    </div>
  );
};
