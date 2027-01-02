import { button } from "../layout/button";
import { modelCard } from "../layout/model-card";
import { type RenderedEmail, renderEmail } from "../layout/render-email";
import { heading, note, paragraph } from "../layout/text-blocks";
import { textCard } from "../layout/text-card";
import {
  buildChatUrl,
  buildSiteUrl,
  CHAT_REQUESTS,
  type ChatRequest,
} from "./links";
import { EMAIL_PRICES, formatRubles } from "./prices";
import { subscriberFooter } from "./subscriber-footer";
import type { SubscriberLetterContext } from "./types";

const KIND = "models";

/** Letter 2: four models and a task for each. */
export const getModelsEmail = (
  props: SubscriberLetterContext
): RenderedEmail => {
  const { appUrl } = props;
  const openWith = (request: ChatRequest): { label: string; href: string } => ({
    label: "Открыть с этой моделью",
    href: buildChatUrl(appUrl, request, KIND),
  });
  const picture = (
    file: string,
    alt: string
  ): { src: string; alt: string } => ({
    src: `${appUrl}/images/email/${file}`,
    alt,
  });

  return renderEmail({
    subject: "Какую модель взять: 4 задачи для примера",
    preheader: "Договор, перевод, постер и ролик из фото",
    appUrl,
    blocks: [
      heading("Четыре модели и по задаче к каждой"),
      paragraph(
        "Модель выбирается в поле ввода, её название стоит рядом с плюсом. У каждой своё сильное место."
      ),
      modelCard({
        name: "Sonnet 5.5",
        price: `около ${formatRubles(EMAIL_PRICES.sonnetAnswer)} за ответ`,
        role: "Договоры, отчёты, длинные тексты. Понимает PDF и фото. Стоит по умолчанию.",
        request: CHAT_REQUESTS.contract.prefill,
        link: openWith(CHAT_REQUESTS.contract),
      }),
      modelCard({
        name: "GPT-6 Luna",
        price: `около ${formatRubles(EMAIL_PRICES.lunaAnswer)} за ответ`,
        role: "Переводы, короткие письма, быстрые вопросы. Отвечает быстрее и стоит меньше.",
        request: `${CHAT_REQUESTS.translation.prefill}…`,
        link: openWith(CHAT_REQUESTS.translation),
      }),
      modelCard({
        name: "Nano Banana 3",
        price: `около ${formatRubles(EMAIL_PRICES.nanoBananaPicture)} за картинку`,
        role: "Рисует и правит ваши фото. В списке: «Картинки», Gemini Nano banana 3.",
        request: CHAT_REQUESTS.poster.prefill,
        link: openWith(CHAT_REQUESTS.poster),
        image: picture(
          "poster.jpg",
          "Постер лимонада с заголовком «Свежее лето». Сделано в Nano Banana 3"
        ),
      }),
      modelCard({
        name: "Kling 4.5",
        price: `около ${formatRubles(EMAIL_PRICES.klingClip)} за 5 секунд`,
        role: "Оживляет фото: прикрепите снимок и опишите движение. Ролик со звуком.",
        request: CHAT_REQUESTS.clip.prefill,
        link: openWith(CHAT_REQUESTS.clip),
        image: picture(
          "clip.jpg",
          "Кадр из ролика: камера объезжает флакон духов. Снято в Kling 4.5"
        ),
      }),
      note(
        "Ссылка откроет новый чат с этой моделью и готовым текстом. Отправите сами. Цены примерные: длинный чат и большие файлы стоят дороже."
      ),
      textCard({
        title: "Когда задача по-настоящему сложная",
        description: `Opus 5.6: большой код, долгий анализ. Около ${formatRubles(EMAIL_PRICES.opusAnswer)} за ответ`,
      }),
      button({
        label: "Открыть чат",
        href: buildSiteUrl({ appUrl, path: "/chat", kind: KIND }),
      }),
    ],
    footer: subscriberFooter(props, KIND),
  });
};
