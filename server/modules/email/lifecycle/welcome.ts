import { button } from "../layout/button";
import { CARD_SPACE } from "../layout/card";
import { footer } from "../layout/footer";
import { type RenderedEmail, renderEmail } from "../layout/render-email";
import { rowsCard } from "../layout/row-cards";
import {
  groupTitle,
  heading,
  note,
  paragraph,
  signature,
} from "../layout/text-blocks";
import { textCard } from "../layout/text-card";
import { buildChatUrl, buildSiteUrl, CHAT_REQUESTS } from "./links";
import type { LetterContext } from "./types";

export type WelcomeEmailProps = LetterContext & {
  /** The page that asks about the letters, with the reader's token. */
  subscribeUrl: string;
  /** A reader who has switched the letters on is not invited again. */
  isSubscribed: boolean;
};

const KIND = "welcome";

/**
 * Letter 1. It goes out without consent, so it must never get prices, top-up
 * or a promotion.
 */
export const getWelcomeEmail = ({
  appUrl,
  subscribeUrl,
  isSubscribed,
}: WelcomeEmailProps): RenderedEmail => {
  const chatUrl = buildSiteUrl({ appUrl, path: "/chat", kind: KIND });
  const page = (path: string): string =>
    buildSiteUrl({ appUrl, path, kind: KIND });

  const invitation = textCard({
    title: "Присылать советы на почту?",
    description:
      "Какую модель взять под задачу и как тратить меньше. Два письма за две недели, дальше только по делу.",
    link: { label: "Присылать советы", href: subscribeUrl },
    spaceAfter: CARD_SPACE,
  });

  return renderEmail({
    subject: "Что умеет GIPITI: пять задач для начала",
    preheader: "Документ, картинка, поиск, презентация и диктовка",
    appUrl,
    blocks: [
      heading("Пять задач, с которых удобно начать"),
      paragraph(
        "Почта подтверждена. В GIPITI один чат, а внутри модели OpenAI, Anthropic, Google и других разработчиков. Пишите обычными словами."
      ),
      groupTitle("Попробуйте"),
      rowsCard(
        [
          {
            title: "Разобрать документ",
            description:
              "Прикрепите PDF или DOCX и спросите, где можно потерять деньги",
            href: buildChatUrl(appUrl, CHAT_REQUESTS.contract, KIND),
          },
          {
            title: "Нарисовать картинку",
            description:
              "Опишите, что в кадре. Русский текст на картинке тоже получится",
            href: buildChatUrl(appUrl, CHAT_REQUESTS.poster, KIND),
          },
          {
            title: "Найти свежее в интернете",
            description: "Чат откроет сайты и покажет, откуда взял ответ",
            href: buildChatUrl(appUrl, CHAT_REQUESTS.passport, KIND),
          },
          {
            title: "Собрать презентацию",
            description: "Отдаст готовый файл .pptx, его можно править дальше",
            href: buildChatUrl(appUrl, CHAT_REQUESTS.presentation, KIND),
          },
          {
            title: "Надиктовать вместо набора",
            description: "Нажмите на микрофон в поле ввода и говорите",
            href: chatUrl,
          },
        ],
        0
      ),
      note("Строка откроет чат с готовым текстом. Отправите сами."),
      groupTitle("Легко не заметить"),
      rowsCard([
        {
          title: "Проекты",
          description: "Чаты, файлы и указания по одной теме лежат вместе",
          href: page("/projects"),
        },
        {
          title: "Память",
          description: "Что GIPITI запомнил о вас. Можно посмотреть и стереть",
          href: page("/account/memory"),
        },
      ]),
      button({ label: "Открыть чат", href: chatUrl }),
      ...(isSubscribed ? [] : [invitation]),
      signature("Если что-то не получилось, ответьте на это письмо."),
    ],
    footer: footer([
      "Вы получили это письмо, потому что подтвердили почту в GIPITI. Оно приходит один раз.",
    ]),
  });
};
