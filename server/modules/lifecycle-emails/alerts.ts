import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { EMAIL_PRICES } from "@/server/modules/email/lifecycle/prices";
import { QUOTA_ERROR_CODES } from "@/server/modules/lifecycle-emails/queries/sends";

const DAY_SECONDS = 24 * 60 * 60;
const PRICES_QUIET_SECONDS = 7 * DAY_SECONDS;

export const alertAccountRefused = (errorName: string): void => {
  if (QUOTA_ERROR_CODES.includes(errorName)) {
    scheduleOpsAlert({
      key: "lifecycle-emails-quota",
      dedupeId: errorName,
      dedupeSeconds: DAY_SECONDS,
      title: "Resend: квота писем исчерпана",
      message:
        "Письма GIPITI не отправляются до следующих суток по UTC. Коды входа и служебные письма тоже могут не уходить: проверьте тариф Resend.",
      details: { errorName },
    });

    return;
  }
  scheduleOpsAlert({
    key: "lifecycle-emails-account",
    dedupeId: errorName,
    title: "Resend отказывает в отправке писем",
    message:
      "Ключ, домен или аккаунт Resend: письма GIPITI не уходят, коды входа могут не уходить тоже. Деньги не затронуты.",
    details: { errorName },
  });
};

export const alertRepeatedRefusals = (errorName: string): void => {
  scheduleOpsAlert({
    key: "lifecycle-emails-refused",
    dedupeId: errorName,
    title: "Resend отклоняет письма подряд",
    message:
      "Запуск остановлен. Проверьте ключ Resend (в том числе его формат) и логи lifecycle-emails. Письма не потеряны.",
    details: { errorName },
  });
};

export const alertOutdatedPrices = (): void => {
  scheduleOpsAlert({
    key: "lifecycle-emails-prices",
    dedupeId: EMAIL_PRICES.takenOn,
    dedupeSeconds: PRICES_QUIET_SECONDS,
    title: "Цены в письмах GIPITI старше 90 дней",
    message:
      "Письма продолжают уходить. Сверьте цены в server/modules/email/lifecycle/prices.ts.",
    details: { takenOn: EMAIL_PRICES.takenOn },
  });
};
