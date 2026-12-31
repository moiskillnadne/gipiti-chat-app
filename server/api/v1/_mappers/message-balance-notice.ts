/**
 * The balance notice is stored and shown on the website as text ("top up", with
 * a link). The app may not show such a text, so every v1 answer carries a
 * `data-balanceNotice` part in its place.
 *
 * - `empty` is a whole message with no model: it is recognised by its exact
 *   wording. A new wording goes into `WORDINGS` beside the old ones.
 * - `cut` ends an answer, so a model could quote it: the answer is stored with
 *   a `data-balanceNotice` part beside the text. Answers stored before that are
 *   recognised by the wording, up to `LEGACY_CUT_NOTICES_BEFORE`.
 */
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import { getTranslations } from "@/lib/i18n/translate";
import { toRecord } from "@/lib/messages/answer-steps/read-value";
import type { BalanceNotice } from "@/lib/types";

export const BALANCE_NOTICE_PART = "data-balanceNotice";

/** Every cut answer stored from the deploy of the marker on has one. */
export const LEGACY_CUT_NOTICES_BEFORE = new Date("2027-02-01T00:00:00Z");

export type BalanceNoticePart = {
  type: typeof BALANCE_NOTICE_PART;
  data: BalanceNotice;
};

export const toBalanceNoticePart = (
  data: BalanceNotice
): BalanceNoticePart => ({ type: BALANCE_NOTICE_PART, data });

type Wording = BalanceNotice & { text: string };

/** Every wording that was ever stored; `{amount}` is the bonus. */
const notPaid = (link: string): Wording => ({
  kind: "empty",
  isEmailBonusOffered: false,
  text: `К сожалению, я не могу ответить, так как на вашем балансе недостаточно средств. Пожалуйста, [пополните баланс](${link}), чтобы продолжить.`,
});

const overQuota = (link: string): Wording[] =>
  [
    `К сожалению, я не могу ответить, так как ваша квота токенов за этот расчётный период исчерпана. Пожалуйста, [обновите тариф](${link}) или дождитесь сброса квоты.`,
    `Sorry, I can't respond because your token quota has been exceeded for this billing period. Please [upgrade your plan](${link}) or wait for the quota to reset.`,
  ].map((text) => ({ kind: "empty", isEmailBonusOffered: false, text }));

const cutOff = (link: string): Wording => ({
  kind: "cut",
  isEmailBonusOffered: false,
  text: `Ответ обрезан: на балансе не хватает средств, чтобы дописать его. Пожалуйста, [пополните баланс](${link}), чтобы продолжить.`,
});

const WORDINGS: readonly Wording[] = [
  notPaid("/account"),
  notPaid("/subscription"),
  ...overQuota("/subscription"),
  ...overQuota("/subscribtion"),
  {
    kind: "empty",
    isEmailBonusOffered: true,
    text: "К сожалению, я не могу ответить: на вашем балансе недостаточно средств. [Подтвердите почту](/account), и мы добавим {amount} на баланс, или [пополните его](/account).",
  },
  cutOff("/account"),
  cutOff("/subscription"),
  {
    kind: "cut",
    isEmailBonusOffered: true,
    text: "Ответ обрезан: на балансе не хватает средств, чтобы дописать его. [Подтвердите почту](/account), и мы добавим {amount} на баланс, или [пополните его](/account).",
  },
];

const MAX_AMOUNT_LENGTH = 20;

const matchesWording = (text: string, wording: string): boolean => {
  const [head, tail] = wording.split("{amount}");
  if (tail === undefined) {
    return text === wording;
  }
  const amount = text.slice(head.length, text.length - tail.length);

  return (
    text.startsWith(head) &&
    text.endsWith(tail) &&
    amount.length > 0 &&
    amount.length <= MAX_AMOUNT_LENGTH &&
    !amount.includes("\n")
  );
};

/** The notice a cut answer gets today, or null when `text` is not one. */
export const readCurrentCutNotice = async (
  text: unknown
): Promise<BalanceNotice | null> => {
  const t = await getTranslations("chat");
  if (text === t("errors.answerCutByBalanceAssistant")) {
    return { kind: "cut", isEmailBonusOffered: false };
  }
  const offer = t("errors.answerCutByBalanceEmailBonusAssistant", {
    amount: formatEmailBonusAmount(),
  });

  return text === offer ? { kind: "cut", isEmailBonusOffered: true } : null;
};

export type NoticeContext = {
  role: string;
  modelId: string | null;
  createdAt: Date;
};

const findNoticeByWording = (
  parts: readonly unknown[],
  textIndex: number,
  { modelId, createdAt }: NoticeContext
): BalanceNotice | null => {
  const { text } = toRecord(parts[textIndex]);
  if (typeof text !== "string") {
    return null;
  }
  const wording = WORDINGS.find((candidate) =>
    matchesWording(text, candidate.text)
  );
  if (!wording) {
    return null;
  }
  const isWholeMessageOfNoModel = modelId === null && parts.length === 1;
  const isOldAnswerEnd = createdAt < LEGACY_CUT_NOTICES_BEFORE;
  if (!(wording.kind === "empty" ? isWholeMessageOfNoModel : isOldAnswerEnd)) {
    return null;
  }

  return {
    kind: wording.kind,
    isEmailBonusOffered: wording.isEmailBonusOffered,
  };
};

const isTextPart = (part: unknown): boolean => toRecord(part).type === "text";

/**
 * The stored parts of a message with the notice's text taken out and a
 * `data-balanceNotice` part for it. Only an answer can hold a notice.
 */
export const replaceBalanceNotice = (
  parts: readonly unknown[],
  context: NoticeContext
): readonly unknown[] => {
  if (context.role !== "assistant") {
    return parts;
  }
  const markerIndex = parts.findIndex(
    (part) => toRecord(part).type === BALANCE_NOTICE_PART
  );
  const textIndex = (
    markerIndex === -1 ? parts : parts.slice(0, markerIndex)
  ).findLastIndex(isTextPart);

  if (markerIndex !== -1) {
    return parts.filter((_, index) => index !== textIndex);
  }
  const notice =
    textIndex === -1 ? null : findNoticeByWording(parts, textIndex, context);

  return notice ? parts.with(textIndex, toBalanceNoticePart(notice)) : parts;
};
