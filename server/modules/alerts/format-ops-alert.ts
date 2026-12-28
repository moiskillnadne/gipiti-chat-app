import type { OpsAlert, OpsAlertDetails } from "./ops-alert";

const MAX_VALUE_LENGTH = 300;
const MAX_TEXT_LENGTH = 3500;
const EMAIL_PATTERN = /[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+/g;

/** A last line of defence: an e-mail address that slipped into a value is hidden. */
const redact = (text: string): string =>
  text.replace(EMAIL_PATTERN, "[скрыто]");

const toSafeValue = (value: string): string =>
  redact(value).slice(0, MAX_VALUE_LENGTH);

/** The details with empty values dropped and strings made safe to send. */
export const toSafeDetails = (details: OpsAlertDetails): OpsAlertDetails =>
  Object.fromEntries(
    Object.entries(details)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([name, value]) => [
        name,
        typeof value === "string" ? toSafeValue(value) : value,
      ])
  );

/** The plain text of an alert, the same for Telegram and e-mail. */
export const formatOpsAlert = (
  alert: OpsAlert,
  { isLastThisHour }: { isLastThisHour: boolean }
): { subject: string; text: string } => {
  const subject = `GIPITI: ${redact(alert.title)}`.slice(0, 200);
  const lines = Object.entries(toSafeDetails(alert.details)).map(
    ([name, value]) => `${name}: ${value}`
  );
  const blocks = [
    subject,
    alert.message ? redact(alert.message) : "",
    lines.join("\n"),
    isLastThisHour
      ? "Это последнее сообщение такого вида за этот час: следующие случаи не отправляются, поэтому список может быть неполным. Полный список в логах Vercel по [ops-alert]."
      : "",
  ];

  return {
    subject,
    text: blocks.filter(Boolean).join("\n\n").slice(0, MAX_TEXT_LENGTH),
  };
};
