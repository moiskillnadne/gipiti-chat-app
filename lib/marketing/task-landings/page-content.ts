/** Headings and labels of the template, the same on every landing by task. */

import {
  MIN_VIDEO_TURN_BALANCE_MINOR,
  WELCOME_GRANT_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { BONUS_SENTENCE } from "./shared";
import type { TaskPriceId } from "./types";

const MINOR_PER_MAJOR = 100;

export const taskPageContent = {
  stepsTitle: "Три шага",
  sourceCaption: "Исходная картинка",
  resultCaption: "Результат",
  faqTitle: "Частые вопросы",
  priceTitle: "Сколько это стоит",
  priceNote: "Цены примерные, по обычным запросам.",
  balanceNote: `Чтобы запустить ролик, на балансе должна быть сумма не меньше его ожидаемой цены, а для части видеомоделей — не меньше ${MIN_VIDEO_TURN_BALANCE_MINOR / MINOR_PER_MAJOR}\u00a0₽.`,
  welcomeClipNote: `Приветственных ${WELCOME_GRANT_MAJOR_UNITS}\u00a0₽ хватает на такой ролик.`,
  catalogLink: "Все модели этого раздела",
  otherTitle: "Другие задачи",
  finalLead: BONUS_SENTENCE,
  finalNote: "Без VPN · Оплата в рублях",
  priceLabels: {
    "nano-banana": "Картинка на Nano Banana 3",
    "gpt-image": "Картинка на GPT Image 2.6",
    "kling-clip": "Ролик на Kling 4.5, 5 секунд в 480p",
  } satisfies Record<TaskPriceId, string>,
};
