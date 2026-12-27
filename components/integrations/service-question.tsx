import { useTranslations } from "@/lib/i18n/translate";

type ServiceQuestionProps = {
  serviceName: string;
  message: string;
  title: string | null;
};

/**
 * The service's own question, in its own words. Plain text: no markup, so a
 * link or a picture in it is never followed or loaded.
 */
export const ServiceQuestion = ({
  serviceName,
  message,
  title,
}: ServiceQuestionProps) => {
  const t = useTranslations("integrations.action");

  return (
    <div className="border-rule border-t px-4 py-3 text-[13px]">
      <p className="text-ink-3">{t("asks", { service: serviceName })}</p>
      <p className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
        {message}
      </p>
      {title ? (
        <p className="mt-2 font-medium text-ink [overflow-wrap:anywhere]">
          {title}
        </p>
      ) : null}
    </div>
  );
};
