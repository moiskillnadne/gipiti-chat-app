import { useTranslations } from "@/lib/i18n/translate";
import { toPlainText } from "./to-plain-text";

type ServiceQuestionProps = {
  serviceName: string;
  message: string;
  title: string | null;
  description: string | null;
};

/**
 * The service's own question, in its own words. Plain text: no markup is drawn, so a
 * link or a picture in it is never followed or loaded.
 */
export const ServiceQuestion = ({
  serviceName,
  message,
  title,
  description,
}: ServiceQuestionProps) => {
  const t = useTranslations("integrations.action");

  return (
    <div className="border-rule border-t px-4 py-3 text-[13px]">
      <p className="text-ink-3">{t("asks", { service: serviceName })}</p>
      {/* No inner scroll: the end of a question must not be out of sight. */}
      <p className="mt-1 whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
        {toPlainText(message)}
      </p>
      {title ? (
        <p className="mt-2 font-medium text-ink [overflow-wrap:anywhere]">
          {toPlainText(title)}
        </p>
      ) : null}
      {description ? (
        <p className="mt-1 whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">
          {toPlainText(description)}
        </p>
      ) : null}
    </div>
  );
};
