import { formatRuDayMonth } from "@/lib/utils/format-billing";
import { button } from "../layout/button";
import { type RenderedEmail, renderEmail } from "../layout/render-email";
import { type EmailRow, rowsCard } from "../layout/row-cards";
import { heading, note, paragraph, signature } from "../layout/text-blocks";
import { buildChatUrl, buildSiteUrl, CHAT_REQUESTS } from "./links";
import { subscriberFooter } from "./subscriber-footer";
import type { SubscriberLetterContext } from "./types";

export type WinBackEmailProps = SubscriberLetterContext & {
  lastMessageAt: Date;
  /** The Android app's page is open to everyone, so it may be named. */
  isAppPageShown: boolean;
};

const KIND = "win_back";

const getRows = (appUrl: string, isAppPageShown: boolean): EmailRow[] => {
  const rows: EmailRow[] = [
    {
      title: "Не повторять одно и то же",
      description:
        "Чат запоминает, кто вы и чем заняты. Всё видно в «Памяти», лишнее стирается",
      href: buildSiteUrl({ appUrl, path: "/account/memory", kind: KIND }),
    },
    {
      title: "Собрать презентацию",
      description:
        "Готовый файл .pptx. Можно приложить свой шаблон, слайды соберутся на нём",
      href: buildChatUrl(appUrl, CHAT_REQUESTS.presentation, KIND),
    },
    {
      title: "Соединить несколько фото",
      description:
        "До четырёх снимков сразу. Например, примерить диван к комнате",
      href: buildChatUrl(appUrl, CHAT_REQUESTS.sofa, KIND),
    },
  ];
  const appRow: EmailRow = {
    title: "Продолжить с телефона",
    description:
      "Приложение для Android: чаты, проекты и баланс те же, что на сайте",
    href: buildSiteUrl({ appUrl, path: "/app", kind: KIND }),
  };

  return isAppPageShown ? [...rows, appRow] : rows;
};

/** Letter 5: a reason to come back after a break. */
export const getWinBackEmail = (props: WinBackEmailProps): RenderedEmail => {
  const { appUrl, lastMessageAt, isAppPageShown } = props;
  const count = isAppPageShown ? "Четыре" : "Три";

  return renderEmail({
    subject: `${count} дела для GIPITI`,
    preheader: "Память, презентации и несколько фото сразу. Ваши чаты на месте",
    appUrl,
    blocks: [
      heading(`${count} дела, которые можно поручить GIPITI`),
      paragraph(
        `Последний раз вы писали в чат ${formatRuDayMonth(lastMessageAt)}. Вот что здесь можно сделать сегодня, в том числе то, что появилось недавно.`
      ),
      rowsCard(getRows(appUrl, isAppPageShown), 0),
      note("Строка откроет нужное место или чат с готовым текстом."),
      paragraph(
        "Ваши чаты и проекты на месте, можно продолжить с того же сообщения."
      ),
      button({
        label: "Вернуться в чат",
        href: buildSiteUrl({ appUrl, path: "/chat", kind: KIND }),
      }),
      signature(
        "Если чего-то не хватило, ответьте на это письмо и напишите чего."
      ),
    ],
    footer: subscriberFooter(props, KIND),
  });
};
