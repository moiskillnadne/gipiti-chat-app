import { button } from "../layout/button";
import { type PriceRow, priceTable } from "../layout/price-table";
import { type RenderedEmail, renderEmail } from "../layout/render-email";
import { tipsCard } from "../layout/row-cards";
import { groupTitle, heading, note, paragraph } from "../layout/text-blocks";
import { buildSiteUrl } from "./links";
import { EMAIL_PRICES, formatRubles } from "./prices";
import { subscriberFooter } from "./subscriber-footer";
import type { SubscriberLetterContext } from "./types";

const KIND = "saving";

/** The sum that the last column of the table counts for. */
const SAMPLE_BUDGET_RUB = 100;

const priceRow = (name: string, detail: string, price: number): PriceRow => ({
  name,
  detail,
  price: formatRubles(price),
  count: String(Math.floor(SAMPLE_BUDGET_RUB / price)),
});

/** Letter 3: what one request costs and five habits. */
export const getSavingEmail = (
  props: SubscriberLetterContext
): RenderedEmail => {
  const { appUrl } = props;

  return renderEmail({
    subject: "Как не потратить баланс за пару дней",
    preheader: "Цены за один ответ и пять привычек",
    appUrl,
    blocks: [
      heading("Как не потратить баланс за пару дней"),
      paragraph(
        "Цена зависит от модели и от длины чата. Вот сколько стоит одна просьба."
      ),
      priceTable(
        ["Модель", "За раз", `На ${formatRubles(SAMPLE_BUDGET_RUB)}`],
        [
          priceRow(
            "GPT-6 Luna",
            "короткие вопросы, перевод",
            EMAIL_PRICES.lunaAnswer
          ),
          priceRow(
            "Sonnet 5.5",
            "тексты и документы",
            EMAIL_PRICES.sonnetAnswer
          ),
          priceRow("Opus 5.6", "самые сложные задачи", EMAIL_PRICES.opusAnswer),
          priceRow(
            "Nano Banana 3",
            "одна картинка",
            EMAIL_PRICES.nanoBananaPicture
          ),
          priceRow("Kling 4.5", "ролик 5 секунд, 480p", EMAIL_PRICES.klingClip),
        ]
      ),
      note(
        `Ответы: среднее списание у новых пользователей в ${EMAIL_PRICES.answersPeriod}. Картинка и ролик: обычная цена. Длинный чат и большие файлы стоят дороже.`
      ),
      groupTitle("Пять привычек"),
      tipsCard([
        {
          title: "Простое отдавайте GPT-6 Luna",
          description:
            "Перевод, короткое письмо, быстрый вопрос. В списке моделей: «Все модели», потом «Цена», и дешёвые встанут первыми.",
        },
        {
          title: "Новая тема, новый чат",
          description:
            "Перед каждым ответом модель заново читает всю переписку и файлы в ней. Чем длиннее чат, тем дороже ответ.",
        },
        {
          title: "Вопросы к документу задавайте разом",
          description:
            "Пять вопросов в одном сообщении дешевле, чем пять сообщений подряд.",
        },
        {
          title: "Ролик сначала пробуйте коротким",
          description:
            "5 секунд в 480p. Десять секунд стоят вдвое дороже, 1080p почти вчетверо.",
        },
        {
          title: "Заглядывайте в «Расходы»",
          description: "Там видно, на какой чат и в какой день ушли деньги.",
        },
      ]),
      button({
        label: "Посмотреть расходы",
        href: buildSiteUrl({ appUrl, path: "/account/spending", kind: KIND }),
      }),
    ],
    footer: subscriberFooter(props, KIND),
  });
};
