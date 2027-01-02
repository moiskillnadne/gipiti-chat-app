import {
  LOW_BALANCE_THRESHOLD_MINOR,
  TOPUP_MIN_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { splitMoney } from "@/lib/billing/money";
import {
  formatRuDayMonth,
  pluralRu,
  type RuPluralForms,
} from "@/lib/utils/format-billing";
import type { EmailBlock } from "../layout/block";
import { button } from "../layout/button";
import { amount } from "../layout/figures";
import { type RenderedEmail, renderEmail } from "../layout/render-email";
import { type EmailRow, rowsCard } from "../layout/row-cards";
import { groupTitle, note, paragraph } from "../layout/text-blocks";
import { textCard } from "../layout/text-card";
import { buildSiteUrl } from "./links";
import { EMAIL_PRICES, formatRubles } from "./prices";
import { subscriberFooter } from "./subscriber-footer";
import type { SubscriberLetterContext } from "./types";

export type LowBalanceEmailProps = SubscriberLetterContext & {
  /** Both parts of the balance together, in kopecks. Rubles only. */
  balanceMinor: number;
  now: Date;
};

const KIND = "low_balance";
const MINOR_PER_RUBLE = 100;
/** The check before a clip keeps a reserve, so the row needs more than a clip. */
const CLIP_ROW_MIN_BALANCE_MINOR = 5000;

const ANSWER_FORMS: RuPluralForms = ["ответ", "ответа", "ответов"];
const CLIP_FORMS: RuPluralForms = ["ролик", "ролика", "роликов"];

type Affordable = {
  luna: number;
  sonnet: number;
  clips: number;
};

const countFor = (balanceMinor: number, priceRub: number): number =>
  Math.max(0, Math.floor(balanceMinor / (priceRub * MINOR_PER_RUBLE)));

const getAffordable = (balanceMinor: number): Affordable => ({
  luna: countFor(balanceMinor, EMAIL_PRICES.lunaAnswer),
  sonnet: countFor(balanceMinor, EMAIL_PRICES.sonnetAnswer),
  clips:
    balanceMinor < CLIP_ROW_MIN_BALANCE_MINOR
      ? 0
      : countFor(balanceMinor, EMAIL_PRICES.klingClip),
});

const counted = (count: number, forms: RuPluralForms): string =>
  `${count} ${pluralRu(count, forms)}`;

const getPreheader = ({ luna, sonnet }: Affordable): string => {
  if (luna === 0) {
    return "Чаты, проекты и файлы останутся на месте";
  }

  const start = `Хватит примерно на ${counted(luna, ANSWER_FORMS)} GPT-6 Luna`;

  return sonnet === 0
    ? start
    : `${start} или ${counted(sonnet, ANSWER_FORMS)} Sonnet 5.5`;
};

const getRows = ({ luna, sonnet, clips }: Affordable): EmailRow[] => {
  const rows = [
    {
      count: luna,
      title: `${counted(luna, ANSWER_FORMS)} GPT-6 Luna`,
      description: "вопросы, переводы, короткие письма",
    },
    {
      count: sonnet,
      title: `или ${counted(sonnet, ANSWER_FORMS)} Sonnet 5.5`,
      description: "документы и длинные тексты",
    },
    {
      count: clips,
      title: `или ${counted(clips, CLIP_FORMS)} Kling 4.5`,
      description: "5 секунд в 480p",
    },
  ];

  return rows
    .filter(({ count }) => count > 0)
    .map(({ title, description }) => ({ title, description }));
};

const getAmountBlock = (balanceMinor: number, now: Date): EmailBlock => {
  const { sign, whole, frac } = splitMoney(balanceMinor);

  return amount({
    label: "На балансе",
    whole: `${sign}${whole}`,
    rest: `,${frac}\u00a0₽`,
    caption: `на утро ${formatRuDayMonth(now)}`,
  });
};

/** Letter 4: what is left on the balance and what it is enough for. */
export const getLowBalanceEmail = (
  props: LowBalanceEmailProps
): RenderedEmail => {
  const { appUrl, balanceMinor, now } = props;
  const affordable = getAffordable(balanceMinor);
  const isAnswerAffordable = affordable.luna > 0;
  const accountButton = button(
    {
      label: "Открыть баланс",
      href: buildSiteUrl({ appUrl, path: "/account", kind: KIND }),
    },
    0
  );
  const topUpNote = note(
    `Пополнение от ${formatRubles(TOPUP_MIN_MAJOR_UNITS)}. Если GIPITI сейчас не нужен, делать ничего не надо.`
  );

  const body = isAnswerAffordable
    ? [
        groupTitle("Этого примерно хватит на"),
        rowsCard(getRows(affordable)),
        paragraph(
          "Когда деньги закончатся, чат перестанет отвечать. Чаты, проекты и файлы останутся на месте, открыть их можно в любой момент."
        ),
        accountButton,
        topUpNote,
        textCard({
          title: "Как растянуть остаток",
          description: "Новая тема в новом чате, простые вопросы в GPT-6 Luna",
        }),
      ]
    : [
        paragraph(
          "На следующий ответ может не хватить. Чаты, проекты и файлы останутся на месте, открыть их можно в любой момент."
        ),
        accountButton,
        topUpNote,
      ];

  return renderEmail({
    subject: `На балансе GIPITI меньше ${formatRubles(LOW_BALANCE_THRESHOLD_MINOR / MINOR_PER_RUBLE)}`,
    preheader: getPreheader(affordable),
    appUrl,
    blocks: [getAmountBlock(balanceMinor, now), ...body],
    footer: subscriberFooter(props, KIND),
  });
};
